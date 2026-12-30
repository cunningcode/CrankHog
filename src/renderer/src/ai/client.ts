// Renderer-side AI helpers. All calls go through main (keys never live here).
import { coachVoice } from '@core/coach'
import { athleteContext, CONTEXT_BUDGET, type ContextHogbucks, type ContextPlanned, type ContextProgression, type ContextRecovery, type ContextWorkout } from '@core/ai/athlete-context'
import { isLineItem, itemName } from '@core/hogbucks/dares'
import { boarLabel, isChaseItem } from '@core/hogbucks/boars'
import { communityStore } from '../community/runtime'
import type { AiMessage, AiToolCall } from '@core/ai/types'
import type { FitnessFacts } from '@core/metrics'
import { dailyLoad } from '@core/sport/daily-load'
import { activityLoad } from '@core/sport/load'
import { distanceUnit, weightUnit } from '@core/units'
import { toIntervalsText } from '@core/workout/io/intervals-text'
import { addDays, dateKey, isBikeWorkout, type ScheduledWorkout } from '@core/workout/schedule'
import { isoDay, otherActivities, pmcSeries, powerCurve, realRides, weeklyLoad } from '../db/fitness'
import { currentFtp, currentProfile, DEFAULT_FTP_W, ftpHistory } from '../db/athlete-repo'
import { allFuel } from '../db/fuel-repo'
import { doneByHand, handCopies } from '../db/hand-copies'
import { gymSessions, gymWeekOf, plannedLegClashes } from '../db/gym-repo'
import { db } from '../db/db'
import { hrZonesFor } from '../db/hr-zones'
import { calendarRooms } from '../plan/calendar-busy'
import { bridge } from '../platform/bridge'
import { coachPack, customCoach } from '../coach/custom'
import { settingsStore } from '../stores/settings'
import { describeWorkout, getWorkout, loadLibrary, plannedStatsOf } from '../workouts/library'
import { listSessionWorkouts, plannedFrom, sessionSteps, sessionThresholds } from '../workouts/sessions-repo'
import { garminHealthDays, withoutGarminHeartRate } from '../health/garmin-health'
import { currentLoadWarnings } from '../db/load-watch'
import { healthMissing } from '../health/coach-health'
import { whoopHealthDays } from '../health/whoop-health'
import { WHOOP_COACH_KEY, whoopConsent } from '../health/whoop-consent'
import { hogbucksCloud } from '../hogbucks/client'
import { daresShown } from '../hogbucks/dares-shown'
import { hogbucksStore } from '../hogbucks/store'
import { readiness } from '@core/health/readiness'
import { riderType, tierName, type Skill } from '@core/progression/power-skills'
import { powerSkillsData, progressionData } from '../db/progression'

/** The [Coach settings] block for the rider's coach as set right now (persona, spice, language), with the coach's master prompt and the rider's notes for any coach. */
export function coachVoiceNow(): string {
  const c = settingsStore.getState().coach
  return coachVoice(coachPack(c.personaId), { spice: c.spice, profanity: c.profanity }, { instructions: customCoach(c.personaId)?.instructions, notes: c.notes })
}

/**
 * The coach's voice for something friends will read (the shout-out on a shared ride): persona, spice, language and
 * a custom coach's master prompt, never the rider's notes for every coach, which are private.
 */
export function coachVoiceForFriends(): string {
  const c = settingsStore.getState().coach
  return coachVoice(coachPack(c.personaId), { spice: c.spice, profanity: c.profanity }, { instructions: customCoach(c.personaId)?.instructions })
}

/** Settings that change what the coach would write, for telling when a cached text is stale. */
export function coachVoiceKey(): string {
  const c = settingsStore.getState().coach
  // a custom coach with a new name, description or master prompt is a different coach (a new photo isn't)
  const custom = customCoach(c.personaId)
  const notes = c.notes.trim() ? `#${hash(c.notes.trim())}` : ''
  return `${c.personaId}${custom ? `@${hash(`${custom.name}\n${custom.persona}\n${custom.instructions}`)}` : ''}/${c.spice}/${c.profanity}${notes}`
}

/** A short, stable fingerprint (FNV-1a), for cache keys. */
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

export interface StreamEnd {
  text: string | null
  error: string | null
  code: string | null
  model: string | null
  /** The coach chat's proposals, unchecked. */
  toolCalls?: AiToolCall[]
  /** The reply stopped at the model's output limit, so it ends part way. */
  cutOff?: boolean
}

export interface StreamHandle {
  done: Promise<StreamEnd>
  cancel(): void
}

/**
 * `context`: what the model should know that changes only with the rider's data (the coach chat's voice and training
 * data). It goes apart from the messages and is cached, so the next turn doesn't pay for it again.
 */
export function streamAi(purpose: 'debrief' | 'chat' | 'fitness-summary', messages: AiMessage[], onDelta: (text: string) => void, opts: { context?: string; id?: string } = {}): StreamHandle {
  const streamId = opts.id ?? newStreamId()
  return follow(streamId, onDelta, () => bridge().invoke('ai.stream.start', { streamId, purpose, messages, ...(opts.context ? { context: opts.context } : {}) }))
}

/** Names a stream, so it can be come back for (`resumeAi`). */
export const newStreamId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** A coach reply asked for before this page loaded, by its stream's id: it ends as the stream would have, or with the code `lost`. */
export function resumeAi(streamId: string, onDelta: (text: string) => void): StreamHandle {
  return follow(streamId, onDelta, () => bridge().invoke('ai.stream.resume', { streamId }))
}

function follow(streamId: string, onDelta: (text: string) => void, start: () => Promise<unknown>): StreamHandle {
  let offDelta = () => {}
  let offEnd = () => {}
  const done = new Promise<StreamEnd>((resolve) => {
    offDelta = bridge().on('ai.stream.delta', (d) => {
      if (d.streamId === streamId) onDelta(d.text)
    })
    offEnd = bridge().on('ai.stream.end', (e) => {
      if (e.streamId !== streamId) return
      offDelta()
      offEnd()
      resolve(e)
    })
    void start().catch((e: unknown) => {
      offDelta()
      offEnd()
      resolve({ text: null, error: e instanceof Error ? e.message : String(e), code: 'provider', model: null })
    })
  })
  return {
    done,
    cancel: () => void bridge().invoke('ai.stream.cancel', { streamId }),
  }
}

const r1 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10) / 10)

/**
 * Everything the coach chat is given about the rider, read fresh for each
 * message: see src/core/ai/athlete-context.ts for what it holds. Every
 * stored ride, other sport, plan and calendar entry; never Strava data, and
 * Garmin Connect's activities only when the rider allows it.
 */
export async function coachContext(now = Date.now(), draft?: unknown, budget = CONTEXT_BUDGET, opts: { garmin?: boolean; whoop?: boolean; calendar?: boolean; hogbucks?: boolean; gym?: boolean; health?: boolean } = {}): Promise<string> {
  const settings = settingsStore.getState()
  // Garmin Connect's data only where a caller says so: the coach chat and its plans, with the rider's say-so (Settings →
  // Coach, plan/garmin-consent.ts); never Claude over MCP, a crew race note friends read, or anything else
  // (WHOOP's sleep and recovery likewise, with `whoop`: Claude too, if the rider lets their coach see it)
  const garmin = opts.garmin === true
  const [ftps, whole, curve, weeks, rides, activities, plans, schedule, marks, sessions, thresholds] = await Promise.all([
    ftpHistory(),
    currentProfile(now),
    powerCurve(),
    weeklyLoad(6, { garmin, copies: !garmin }),
    realRides(0),
    // without Garmin's, the rider's own copies of them from intervals.icu (db/icu-copies.ts)
    otherActivities(0, { garmin, copies: !garmin }),
    db().plans.toArray(),
    db().schedule.toArray(),
    db().dayMarks.toArray(),
    listSessionWorkouts(),
    sessionThresholds(),
  ])
  // a resting or max HR that came from Garmin Connect is Garmin data too
  const profile = garmin ? whole : await withoutGarminHeartRate(whole, now)
  const ftpW = [...ftps].reverse().find((f) => f.date <= now)?.ftpW ?? DEFAULT_FTP_W
  const from = addDays(dateKey(now), -28)
  const planned = new Map<string, ContextPlanned>()
  for (const e of schedule) if (e.date >= from) planned.set(e.id, await plannedFacts(e, ftpW))
  const library = await loadLibrary(ftpW)
  const workouts: ContextWorkout[] = [
    ...library
      .filter((e) => e.favorite || (!e.builtin && e.folder === 'custom'))
      .map((e) => {
        const stats = plannedStatsOf(e.workout, e.stats)
        return { name: e.workout.name, sport: 'ride' as const, durationS: stats.durationS, load: stats.tss, tags: e.workout.tags, favorite: e.favorite }
      }),
    ...sessions.map((w) => {
      const p = plannedFrom(w, thresholds)
      return { name: w.name, sport: w.sport, durationS: p.durationS ?? null, load: p.load ?? null, distanceM: p.distanceM ?? null, tags: w.tags, favorite: false }
    }),
  ]
  const recovery = await recoveryContext(now, { garmin, whoop: opts.whoop === true })
  // what they lifted, everywhere but a note friends read: only from the activities given above
  const given = new Set(activities.map((a) => a.id))
  const gym = opts.gym === false ? [] : (await gymSessions({ own: !garmin })).filter((s) => given.has(s.activity.id))
  const clashes = opts.gym === false ? [] : await plannedLegClashes((id) => Promise.resolve(planned.get(id) ?? null), now).catch(() => [])
  // a session typed in before Garmin's recording of it: its fuel is kept under the recording
  const fuel = await allFuel()
  if (!garmin) for (const c of await handCopies()) if (fuel.has(c.recordedId)) fuel.set(c.entry.id, fuel.get(c.recordedId)!)
  return athleteContext({
    now,
    units: { distance: distanceUnit(settings.units), weight: weightUnit(settings.weightUnit) },
    profile,
    ftpHistory: ftps,
    eftpW: curve.eftp.ftpW ? Math.round(curve.eftp.ftpW) : null,
    bestPower: { last90: curve.last90, last365: curve.last365 },
    weeks,
    rides,
    activities,
    fuel,
    gym: new Map(gym.map((s) => [s.activity.id, s.log])),
    gymWeek: opts.gym === false ? null : { week: gymWeekOf(gym, now), clashes: clashes.map((c) => c.text) },
    loadHistory: dailyLoad({ rides, activities: activities.map((a) => ({ startedAt: a.startedAt, load: activityLoad(a) })) }),
    plans,
    schedule: garmin ? schedule : await doneByHand(schedule, [...rides, ...activities]),
    planned,
    marks,
    // never a crew race note friends read: only where a caller says so
    rooms: opts.calendar ? await calendarRooms(now) : null,
    workouts,
    ...(draft !== undefined ? { draft } : {}),
    progression: await progressionContext(now),
    // sleep and recovery from the rider's WHOOP or Garmin, each with their say-so only
    recovery,
    // with none, why, so the coach can say how to get it: the coach chat only
    recoveryMissing: opts.health && !recovery ? await healthMissing(now) : null,
    // from what's given above and nothing more: Garmin's runs and either's recovery only with the same say-so
    loadWarnings: (await currentLoadWarnings(now, { garmin, health: recovery?.days ?? [] }).catch(() => [])).map((w) => w.text),
    // the piggy bank and today's dares: the coach chat only (the balance is private)
    hogbucks: opts.hogbucks ? await hogbucksContext(now) : null,
    // the rider's heart-rate zones, Garmin's five (core/metrics/hr-zones5.ts)
    // zones from their WHOOP's max, or from Garmin Connect, only with the same say-so as the rest of its numbers
    hrZones: await hrZonesFor(profile, now, { garminConnect: garmin, whoop: opts.whoop === true && (await whoopConsent(WHOOP_COACH_KEY)) }).catch(() => null),
  }, budget)
}

/** The rider's Hogbucks and today's dares for the coach, or null signed out (or with no cloud). */
async function hogbucksContext(now: number): Promise<ContextHogbucks | null> {
  try {
    const me = hogbucksStore.getState().me ?? (await hogbucksCloud.me(false))
    if (!me) return null
    // the iPhone build has no dares, and its consent says none go to the coach
    if (!daresShown()) return { balance: me.balance, earned: me.earned, held: 0, dares: [] }
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    const [dares, chases, counts] = await Promise.all([
      hogbucksCloud.daresMine(start.getTime()).catch(() => []),
      // the day's boar chases by name ("Gary the razorback", escaped or caught), and the trophies so far
      hogbucksCloud.boarsMine(start.getTime()).catch(() => []),
      (() => {
        const self = communityStore.getState().profile?.userId
        return self ? hogbucksCloud.boarCounts(self).catch(() => null) : Promise.resolve(null)
      })(),
    ])
    const boarOf = new Map(chases.map((c) => [c.id, c]))
    return {
      balance: me.balance,
      earned: me.earned,
      held: me.held ?? 0,
      dares: dares.map((d) => {
        const c = boarOf.get(d.id)
        if (c && isChaseItem(d.item)) {
          const tag = c.boar ?? c.herd[0] ?? null
          const dare = d.item === 'boar-stampede' ? 'a stampede of boars' : tag ? `${boarLabel(tag)} (a boar chase)` : 'a boar chase'
          return { at: d.at, as: d.role, dare, double: d.double, outcome: d.status === 'passed' ? 'escaped' : d.status === 'failed' ? 'caught' : d.status, won: d.won }
        }
        return { at: d.at, as: d.role, dare: isLineItem(d.item) ? itemName(d.item) : d.item, double: d.double, outcome: d.status, won: d.won }
      }),
      ...(counts ? { boars: { escaped: counts.escaped, caught: counts.caught } } : {}),
    }
  } catch {
    return null
  }
}

/**
 * The rider's sleep and recovery for the coach: today's readiness and the nights behind it, or null. From WHOOP when
 * it's connected and they let their coach see it, else from Garmin on the same terms; never the two mixed.
 */
async function recoveryContext(now: number, may: { garmin: boolean; whoop: boolean }): Promise<ContextRecovery | null> {
  if (may.whoop && (await whoopConsent(WHOOP_COACH_KEY))) {
    const days = await whoopHealthDays(now)
    if (days.length > 0) return { source: 'whoop', readiness: readiness(days, dateKey(now)), days }
  }
  if (!may.garmin) return null
  const days = await garminHealthDays(now)
  if (days.length === 0) return null
  return { readiness: readiness(days, dateKey(now)), days }
}

const STANDARDS_FOR_COACH = { female: "women's", male: "men's" } as const

/**
 * Training levels and power skills for the coach (and Claude over MCP), or
 * null when no ride counts yet. The coach sees what the rider sees, the
 * standards they chose included; the profile's sex goes with the athlete
 * facts too (Ray's decision, December 2026).
 */
async function progressionContext(now: number): Promise<ContextProgression | null> {
  const [p, skills] = await Promise.all([progressionData(now), powerSkillsData(now)])
  if (p.scored === 0) return null
  const tier = (s: Skill) => {
    const v = skills.skills.skills[s].recent ?? skills.skills.skills[s].allTime
    return v === null ? null : tierName(v, skills.skills.sex)
  }
  // until the rider chooses, the card ranks on the men's table, and the coach is told so
  const standards = skills.sex ? STANDARDS_FOR_COACH[skills.sex] : `${STANDARDS_FOR_COACH.male} (the rider hasn't chosen)`
  return {
    levels: p.state.levels,
    graceDays: p.state.graceDays,
    powerSkills: skills.skills.durations.some((d) => d.allTime) ? { standards, sprint: tier('sprint'), attack: tier('attack'), climb: tier('climb'), riderType: riderType(skills.skills) } : null,
  }
}

/** A calendar entry's length and load at `ftpW`, and its steps: a bike workout's as intervals.icu text, a session's as planned. */
export async function plannedFacts(e: ScheduledWorkout, ftpW: number): Promise<ContextPlanned> {
  if (isBikeWorkout(e)) {
    const w = e.workout ?? (e.workoutId ? await getWorkout(e.workoutId) : null)
    if (!w) return { durationS: null, load: null, distanceM: null }
    const stats = plannedStatsOf(w, describeWorkout(w, ftpW).stats)
    return { durationS: stats.durationS, load: stats.tss, distanceM: null, steps: toIntervalsText(w), notes: w.description }
  }
  const s = e.session
  if (!s) return { durationS: null, load: null, distanceM: null }
  return { durationS: s.durationS ?? null, load: s.load ?? null, distanceM: s.distanceM ?? null, steps: (await sessionSteps(e.name, s)) ?? undefined, notes: s.notes }
}

/** The numbers behind the Fitness page's overview (locally recorded, non-simulated rides only). */
export async function fitnessFacts(): Promise<FitnessFacts> {
  const [pmc, weeks, recent, curve, ftp] = await Promise.all([pmcSeries(42, { sports: 'rides' }), weeklyLoad(5, { sports: 'rides' }), realRides(Date.now() - 28 * 86_400_000), powerCurve(), currentFtp()])
  const now = pmc.at(-1)
  // six weeks ago, but only if the rider was already riding then (otherwise it's the model's empty start, not a fitness of 0)
  const firstRide = (await realRides(0))[0]
  const before = pmc.length > 42 && firstRide && isoDay(firstRide.startedAt) <= pmc[0]!.date ? pmc[0] : undefined
  return {
    ctl: now ? now.ctl : null,
    atl: now ? now.atl : null,
    tsb: now ? now.tsb : null,
    ctl42dAgo: before ? before.ctl : null,
    weeklyTss: weeks.map((w) => Math.round(w.tss)),
    rides28d: recent.length,
    ftpW: ftp?.ftpW ?? null,
    eftpW: curve.eftp.ftpW ? Math.round(curve.eftp.ftpW) : null,
  }
}

/** What the AI fitness overview is written from: the facts, plus FTP history and best efforts. */
export async function fitnessContext(facts: FitnessFacts): Promise<string> {
  const [curve, ftp] = await Promise.all([powerCurve(), ftpHistory()])
  return JSON.stringify({
    today: new Date().toISOString().slice(0, 10),
    ...facts,
    ctl: r1(facts.ctl),
    atl: r1(facts.atl),
    tsb: r1(facts.tsb),
    ctl42dAgo: r1(facts.ctl42dAgo),
    ftpHistory: ftp.slice(-8).map((f) => ({ date: new Date(f.date).toISOString().slice(0, 10), ftpW: f.ftpW, source: f.source })),
    best90d: Object.fromEntries(curve.last90.filter((p) => [5, 60, 300, 1200, 3600].includes(p.durationS)).map((p) => [`${p.durationS}s`, Math.round(p.watts)])),
  })
}
