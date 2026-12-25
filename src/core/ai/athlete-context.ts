// Everything CrankHog knows about the rider, as the JSON the coach chat reads
// with each message: profile and thresholds, FTP, fitness, recent rides and
// other sports, training plans, the calendar (planned, done and missed, with
// each session's steps), events and days off, and the rider's own workouts.
// Numbers are worked out here so the model never has to. Nothing comes from
// Strava: intervals.icu doesn't pass Strava activities on. The rider's name
// stays out (it never goes to an AI provider). Cut to a budget by dropping detail
// (laps, steps, far days) before anything else.
import { refOf } from '../coach-actions/refs'
import { fuelFacts, type FuelLog } from '../metrics/fuel'
import { gymFacts, type GymLog } from '../gym/model'
import type { GymWeek } from '../gym/muscles'
import { computePmc, projectPmc, type PmcDay } from '../metrics/pmc'
import { CATEGORIES, type Levels } from '../progression/bands'
import { intensityMinutes, type HealthDay, type HealthSource, type Readiness } from '../health/readiness'
import type { HrZones } from '../metrics/hr-zones5'
import { storedHrZones } from '../ride/hr-zones'
import type { RideSummary } from '../ride/types'
import { activityGroup, type SportGroup } from '../sport/group'
import { activityLoad, type Effort } from '../sport/load'
import { formatPace } from '../sport/session-input'
import { isCrewRaceMark, weekdayOf, type DayMark, type TrainingPlan } from '../workout/plan'
import { addDays, completions, handStandIns, dateKey, dateKeyToMs, entrySport, scheduleStatus, type DateKey, type ScheduledWorkout } from '../workout/schedule'
import type { DayRoom } from '../calendar-busy/busy'

/** The rider's profile as of today. */
export interface ContextProfile {
  /** Unset until the rider enters one. */
  weightKg?: number
  /** Which power standards the rider chose; the coach may see it (Ray's decision, December 2026). */
  sex?: 'female' | 'male'
  heightCm?: number
  birthYear?: number
  lthr?: number
  maxHr?: number
  restHr?: number
  cpW?: number
  wPrimeJ?: number
  runThresholdPaceSPerKm?: number
  swimCssSPer100m?: number
}

/** A run, swim or other session, or an outdoor ride synced from intervals.icu. */
export interface ContextActivity {
  id: string
  startedAt: number
  sport: string
  subSport: string | null
  group?: SportGroup
  name: string
  label?: string
  movingS: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  hrLoad: number | null
  icuLoad?: number | null
  manualLoad?: number | null
  trainingEffect: { aerobic: number; anaerobic: number | null } | null
  effort?: Effort
  notes?: string
  /** Garmin Connect's rows reach the coach only with Settings → Coach → Let my coach see Garmin data on (renderer ai/client.ts). */
  source?: 'fit' | 'intervals' | 'manual' | 'garmin'
  /** From intervals.icu: metres climbed, average and normalized watts, its eFTP as of a ride, and a trainer ride. */
  climbM?: number | null
  avgW?: number | null
  npW?: number | null
  eftpW?: number | null
  indoor?: boolean
}

/** What a calendar entry is, as the renderer looked it up: its length and load at today's FTP, and its steps. */
export interface ContextPlanned {
  durationS: number | null
  /** TSS for a bike workout, the planned load for any other session. */
  load: number | null
  distanceM: number | null
  /** A bike workout's intervals.icu text, or a session's steps. */
  steps?: string
  /** The workout's description, or the session's notes. */
  notes?: string
}

/** A workout in the rider's library: one of their own, or a favourite. */
export interface ContextWorkout {
  name: string
  sport: SportGroup
  durationS: number | null
  load: number | null
  distanceM?: number | null
  tags: readonly string[]
  favorite: boolean
}

export interface AthleteContextInput {
  now: number
  /** What the rider reads distances and weights in (the data itself is metric). */
  units: { distance: 'km' | 'mi'; weight: 'kg' | 'lb' }
  profile: ContextProfile | null
  /** Oldest first. */
  ftpHistory: readonly { date: number; ftpW: number; source: string }[]
  eftpW: number | null
  bestPower: { last90: readonly MmpPoint[]; last365: readonly MmpPoint[] }
  /** Load by week, oldest first, every sport. */
  weeks: readonly { weekStart: number; tss: number; hours: number; rides: number; others: number }[]
  /** Real (not simulated) rides, oldest first: recent ones, and far enough back to tell which planned workouts were done. */
  rides: readonly RideSummary[]
  /** Other sports over the same span, oldest first. */
  activities: readonly ContextActivity[]
  /** What the rider logged eating and drinking, by ride or activity id (core/metrics/fuel.ts). */
  fuel?: ReadonlyMap<string, FuelLog>
  /** The sets of the gym sessions that were logged set by set, by activity id (core/gym). */
  gym?: ReadonlyMap<string, GymLog>
  /** The last seven days in the gym by muscle, the last leg day, and planned leg days in a bad place, in words. */
  gymWeek?: { week: GymWeek; clashes: readonly string[] } | null
  /** Each day's load from every sport, all time: for fitness now and on race day. */
  loadHistory: readonly PmcDay[]
  plans: readonly TrainingPlan[]
  /** Every calendar entry. */
  schedule: readonly ScheduledWorkout[]
  /** What each entry is, by entry id, for entries from four weeks ago on. */
  planned: ReadonlyMap<string, ContextPlanned>
  marks: readonly DayMark[]
  workouts: readonly ContextWorkout[]
  /** A plan the coach has drafted in the chat and the rider hasn't accepted yet (draftFacts in @core/coach-plan/draft). */
  draft?: unknown
  /** Training levels (1-10 per category, relative to FTP) and power skills tiers, when any ride counts. */
  progression?: ContextProgression | null
  /**
   * Sleep and recovery from the rider's Garmin (core/health/readiness.ts): last night's readiness and the last two
   * weeks' nights, only with Settings → Coach → Let my coach see Garmin data on, never for Claude over MCP.
   */
  recovery?: ContextRecovery | null
  /** With no recovery: why, and where the rider can put it right, in words (renderer health/coach-health.ts). The coach chat only. */
  recoveryMissing?: string | null
  /** What Home warns about in the rider's training load now (core/metrics/load-watch.ts), from the same data as the rest. */
  loadWarnings?: readonly string[]
  /**
   * The rider's Hogbucks (core/hogbucks): the piggy bank, the lifetime meter, what's staked on dares, and today's dares
   * (the bolts beaten, the walls lost), so the coach can roast or cheer. Only the coach chat gives it (the balance is
   * private: never a crew race note friends read, never Claude for now). Never a friend's name.
   */
  hogbucks?: ContextHogbucks | null
  /** How much room the rider's own calendar leaves each day ahead (core/calendar-busy/busy.ts), when they plan around it. */
  rooms?: readonly DayRoom[] | null
  /** The rider's heart-rate zones now: Garmin's five, from the best source there is (core/metrics/hr-zones5.ts). */
  hrZones?: HrZones | null
}

export interface ContextHogbucks {
  balance: number
  earned: number
  held: number
  dares: readonly { at: number; as: 'rider' | 'sender'; dare: string; double: boolean; outcome: string; won: number }[]
  /** Boars escaped and the chases a boar caught them in, all time (the database's count, hogbucks_boar_counts). */
  boars?: { escaped: number; caught: number }
}

export interface ContextRecovery {
  /** Whose numbers they are (Garmin's unless said): the coach is told, as Garmin's brand rules ask. */
  source?: HealthSource
  readiness: Readiness | null
  /** Oldest first. */
  days: readonly HealthDay[]
}

export interface ContextProgression {
  levels: Levels
  /** Days until each level starts to slip; 0 or less is slipping. */
  graceDays: Levels
  /** Tier names on the Allen and Coggan standards, recent bests (all time when none), and which table they come from. */
  powerSkills?: { standards: string; sprint: string | null; attack: string | null; climb: string | null; riderType: string | null } | null
}

interface MmpPoint {
  durationS: number
  watts: number
}

/**
 * How much the context holds, most first: the first one that fits the budget
 * is sent. `laps` is how many of the latest rides keep their laps; `stepsDays`
 * how many days ahead planned sessions carry their steps and notes; `nights` how
 * many of the latest days from Garmin go in (with the rider's say-so).
 */
interface Detail {
  rides: number
  laps: number
  activities: number
  pastDays: number
  aheadDays: number
  stepsDays: number
  entries: number
  plans: number
  events: number
  workouts: number
  nights: number
}

const DETAIL: readonly Detail[] = [
  { rides: 20, laps: 10, activities: 30, pastDays: 28, aheadDays: 84, stepsDays: 14, entries: 160, plans: 10, events: 20, workouts: 60, nights: 14 },
  { rides: 20, laps: 5, activities: 30, pastDays: 28, aheadDays: 56, stepsDays: 7, entries: 110, plans: 10, events: 20, workouts: 40, nights: 14 },
  { rides: 15, laps: 2, activities: 20, pastDays: 14, aheadDays: 42, stepsDays: 3, entries: 70, plans: 8, events: 15, workouts: 20, nights: 7 },
  { rides: 10, laps: 0, activities: 10, pastDays: 7, aheadDays: 21, stepsDays: 1, entries: 40, plans: 5, events: 10, workouts: 0, nights: 3 },
  { rides: 5, laps: 0, activities: 5, pastDays: 3, aheadDays: 14, stepsDays: 0, entries: 20, plans: 3, events: 5, workouts: 0, nights: 1 },
]

/** Characters of JSON the coach gets: with the voice block and the question, well inside the 60 000 a chat message may hold. */
export const CONTEXT_BUDGET = 40_000

/** How far back rides and other sports are listed. */
const RECENT_DAYS = 42
const BEST_DURATIONS = [5, 60, 300, 1200, 3600]
const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
const DAY_MS = 86_400_000

/** A measurement, or nothing: zero and below never stand for one. */
const pos = (v: number | null | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)
const r1 = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 10) / 10)
/** Seconds from Garmin as hours or minutes, to a tenth or whole; missing (or 0, a night not measured) left out. */
const hours = (s: number | null | undefined) => (pos(s) ? Math.round((s! / 3600) * 10) / 10 : undefined)
const mins = (s: number | null | undefined) => (pos(s) ? Math.round(s! / 60) : undefined)
/** The day's Health Snapshot (a two-minute reading on the watch), when the rider took one. */
function snapshotFacts(h: HealthDay) {
  const o = { hr: pos(h.snapHr), hrv: pos(h.snapHrv), stress: pos(h.snapStress), spo2: pos(h.snapSpo2), breaths: pos(h.snapBreaths) }
  return Object.values(o).some((v) => v !== undefined) ? o : undefined
}
const r2 = (v: number) => Math.round(v * 100) / 100
/** "2026-11-18 Wed": models get weekdays wrong when left to work them out. */
const day = (key: DateKey) => `${key} ${WEEKDAY[weekdayOf(key)]}`
const daysBetween = (a: DateKey, b: DateKey) => Math.round((dateKeyToMs(b) - dateKeyToMs(a)) / DAY_MS)

/** Text cut to `max` characters, with "…" when it goes on; undefined when empty. */
function clip(text: string | undefined, max: number): string | undefined {
  const t = text?.trim()
  if (!t) return undefined
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

const best = (points: readonly MmpPoint[]) => Object.fromEntries(points.filter((p) => BEST_DURATIONS.includes(p.durationS)).map((p) => [`${p.durationS}s`, Math.round(p.watts)]))

/** Compact, model-friendly summary of one ride (all numbers computed by CrankHog), with up to `laps` laps. */
export function rideFacts(r: RideSummary, laps = 30) {
  return {
    date: day(dateKey(r.startedAt)),
    name: clip(r.name, 80),
    kind: r.kind,
    movingMin: Math.round(r.movingS / 60),
    km: r2(r.distanceM / 1000),
    np: r.np,
    avgPower: r.avgPower,
    if: r.intensityFactor,
    tss: r1(r.tss),
    kj: Math.round(r.kj),
    avgHr: r.avgHr,
    maxHr: r.maxHr,
    avgCadence: r.avgCadence,
    decouplingPct: r1(r.decouplingPct),
    ef: r.ef,
    vi: r.vi,
    ftpAtRide: r.athlete.ftpW,
    zonesMin: r.powerZonesS.map((s) => Math.round(s / 60)),
    // Garmin's five heart-rate zones (a ride from before them counted in them where it can be: core/ride/hr-zones.ts)
    hrZonesMin: storedHrZones(r)?.seconds.map((s) => Math.round(s / 60)),
    best: best(r.mmp),
    ...(laps > 0 ? { laps: r.laps.slice(0, laps).map((l) => ({ label: clip(l.label, 40), s: l.durationS, avgW: l.avgPower, targetW: l.targetW, hr: l.avgHr, rpm: l.avgCadence })) } : {}),
    rpe: r.rpe,
    notes: clip(r.notes, 300),
  }
}

/** Pace for a run (per km) or a swim (per 100 m). */
function paceOf(sport: SportGroup, movingS: number, distanceM: number | null): string | undefined {
  if (!distanceM || distanceM <= 0 || movingS <= 0) return undefined
  if (sport === 'run') return `${formatPace(movingS / (distanceM / 1000))}/km`
  if (sport === 'swim') return `${formatPace(movingS / (distanceM / 100))}/100m`
  return undefined
}

/** Distance in km, or metres for a swim. */
function distanceOf(sport: SportGroup, m: number | null | undefined): { km?: number; m?: number } {
  if (!m || m <= 0) return {}
  return sport === 'swim' ? { m: Math.round(m) } : { km: r2(m / 1000) }
}

function activityFacts(a: ContextActivity) {
  const sport = activityGroup(a)
  return {
    date: day(dateKey(a.startedAt)),
    sport,
    type: a.sport,
    name: clip(a.label ?? a.name, 80),
    min: Math.round(a.movingS / 60),
    ...distanceOf(sport, a.distanceM),
    pace: paceOf(sport, a.movingS, a.distanceM),
    avgHr: a.avgHr ?? undefined,
    maxHr: a.maxHr ?? undefined,
    load: r1(activityLoad(a)) ?? undefined,
    effort: a.effort,
    trainingEffect: a.trainingEffect ?? undefined,
    climbM: a.climbM ?? undefined,
    avgW: a.avgW ?? undefined,
    np: a.npW ?? undefined,
    eftp: a.eftpW ?? undefined,
    indoor: a.indoor || undefined,
    notes: clip(a.notes, 200),
    from: a.source ?? 'fit',
  }
}

function athleteFacts(input: AthleteContextInput, today: DateKey) {
  const p = input.profile
  const ftp = [...input.ftpHistory].reverse().find((f) => f.date <= input.now)
  return {
    ftpW: ftp?.ftpW,
    eftpW: input.eftpW ?? undefined,
    weightKg: p?.weightKg,
    wPerKg: ftp && p?.weightKg ? r2(ftp.ftpW / p.weightKg) : undefined,
    sex: p?.sex,
    age: p?.birthYear ? Number(today.slice(0, 4)) - p.birthYear : undefined,
    heightCm: p?.heightCm,
    lthr: p?.lthr,
    // the max the zones go by (a Garmin's, a WHOOP's, or the one typed), so it agrees with hrZones
    maxHr: input.hrZones?.maxHr ?? p?.maxHr,
    restHr: p?.restHr,
    // where each of the five heart-rate zones starts, and where they came from (garmin, whoop, set, learned, intervals, age, guess)
    hrZones: input.hrZones ? { maxHr: input.hrZones.maxHr, startBpm: input.hrZones.bottoms, from: input.hrZones.source } : undefined,
    cpW: p?.cpW,
    wPrimeKj: p?.wPrimeJ ? r1(p.wPrimeJ / 1000) : undefined,
    runThresholdPace: p?.runThresholdPaceSPerKm ? `${formatPace(p.runThresholdPaceSPerKm)}/km` : undefined,
    swimCss: p?.swimCssSPer100m ? `${formatPace(p.swimCssSPer100m)}/100m` : undefined,
  }
}

const pmcFacts = (row: { ctl: number; atl: number; tsb: number } | undefined) => (row ? { ctl: r1(row.ctl), atl: r1(row.atl), tsb: r1(row.tsb) } : null)

/** What is worked out once, whatever the detail: which entries were done, fitness now and on each event day. */
function prepare(input: AthleteContextInput) {
  const today = dateKey(input.now)
  const done = completions(
    input.schedule,
    input.rides.map((r) => ({ id: r.id, startedAt: r.startedAt, workoutId: r.workoutId, simulated: r.simulated })),
    [...input.activities.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a) })), ...handStandIns(input.schedule, [...input.rides, ...input.activities])],
  )
  const fitness = computePmc(input.loadHistory, { from: addDays(today, -RECENT_DAYS), to: today })
  const events = input.marks.filter((m) => m.kind === 'event').sort((a, b) => a.date.localeCompare(b.date))
  const lastEvent = events.at(-1)?.date
  const ahead = input.schedule.filter((e) => e.date > today && !done.has(e.id)).map((e) => ({ date: e.date, tss: input.planned.get(e.id)?.load ?? 0 }))
  const projected = lastEvent && lastEvent > today ? projectPmc(input.loadHistory, ahead, { today, from: addDays(today, 1), to: lastEvent }) : []
  return { today, done, fitness, events, projected: new Map(projected.map((r) => [r.date, r])) }
}

type Prepared = ReturnType<typeof prepare>

function planFacts(p: TrainingPlan, input: AthleteContextInput, prep: Prepared) {
  const { today, done } = prep
  const race = p.eventId ? input.marks.find((m) => m.id === p.eventId) : undefined
  const base = {
    ref: refOf('p', p.id),
    name: clip(p.name, 80),
    description: clip(p.description, 300),
    madeFrom: p.source,
    onCalendar: p.onCalendar,
    sessions: p.items.filter((i) => !i.removed).length,
    trainingDays: p.rideDays.map((d) => WEEKDAY[d]),
    survey: p.survey ? { goal: p.survey.goal, focus: p.survey.focus, hoursPerWeek: p.survey.hoursPerWeek } : undefined,
    race: race ? { name: clip(race.name, 80), date: day(race.date), priority: race.priority } : undefined,
    datedFromRace: p.anchor === 'race' ? true : undefined,
  }
  const entries = input.schedule.filter((e) => e.planId === p.id).sort((a, b) => a.date.localeCompare(b.date))
  if (!p.onCalendar || entries.length === 0) return base
  const first = entries[0]!.date
  const last = entries.at(-1)!.date
  // weeks run Monday to Sunday from the week of the plan's first session
  const monday = addDays(first, -weekdayOf(first))
  const weeks = Math.floor(daysBetween(monday, last) / 7) + 1
  const week = today < first ? `starts in ${daysBetween(today, first)} days` : today > last ? 'finished' : `${Math.floor(daysBetween(monday, today) / 7) + 1} of ${weeks}`
  const count = { done: 0, missed: 0, today: 0, planned: 0 }
  for (const e of entries) count[scheduleStatus(e, done.has(e.id), today)]++
  return { ...base, firstDay: day(first), lastDay: day(last), week, ...count }
}

function calendarFacts(input: AthleteContextInput, prep: Prepared, d: Detail) {
  const { today, done } = prep
  const from = addDays(today, -d.pastDays)
  const to = addDays(today, d.aheadDays)
  const stepsTo = addDays(today, d.stepsDays)
  const planNames = new Map(input.plans.map((p) => [p.id, clip(p.name, 80)]))
  const near = (e: ScheduledWorkout) => Math.abs(daysBetween(today, e.date))
  const entries = input.schedule
    .filter((e) => e.date >= from && e.date <= to)
    .sort((a, b) => near(a) - near(b) || b.date.localeCompare(a.date))
    .slice(0, d.entries)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  return entries.map((e) => {
    const sport = entrySport(e)
    const status = scheduleStatus(e, done.has(e.id), today)
    const what = input.planned.get(e.id)
    const detailed = e.date >= today && e.date < stepsTo && status !== 'done'
    return {
      ref: refOf('c', e.id),
      date: day(e.date),
      name: clip(e.name, 80),
      sport,
      label: e.session?.label && e.session.label !== e.name ? clip(e.session.label, 80) : undefined,
      plan: e.planId ? planNames.get(e.planId) : undefined,
      from: e.source === 'intervals' ? 'intervals.icu' : undefined,
      status,
      min: what?.durationS ? Math.round(what.durationS / 60) : undefined,
      load: r1(what?.load) ?? undefined,
      ...distanceOf(sport, what?.distanceM),
      effort: e.session?.effort,
      ...(detailed ? { steps: clip(what?.steps, 1500), notes: clip(what?.notes, 300) } : {}),
    }
  })
}

function eventFacts(prep: Prepared, d: Detail) {
  const { today } = prep
  return prep.events
    .filter((m) => m.date >= addDays(today, -90))
    .slice(0, d.events)
    .map((m) => {
      const form = prep.projected.get(m.date)
      return {
        ref: refOf('m', m.id),
        date: day(m.date),
        name: clip(m.name, 80),
        priority: m.priority,
        // the race the rider's crew is doing together (Community), which the refs alone never tell apart from their own copy of it
        ...(isCrewRaceMark(m) ? { crewRace: true } : {}),
        daysAway: daysBetween(today, m.date),
        note: clip(m.note, 200),
        projectedForm: form ? pmcFacts(form) : undefined,
      }
    })
}

function progressionFacts(p: ContextProgression) {
  return {
    scale: '1 to 10 per category, measured against current FTP; rides above a level raise it',
    levels: Object.fromEntries(CATEGORIES.map((c) => [c, r1(p.levels[c])])),
    slipping: CATEGORIES.filter((c) => p.levels[c] > 1.05 && p.graceDays[c] <= 0),
    powerSkills: p.powerSkills ?? undefined,
  }
}

function shape(input: AthleteContextInput, prep: Prepared, d: Detail) {
  const { today, fitness } = prep
  const recent = dateKeyToMs(addDays(today, -RECENT_DAYS))
  const rides = input.rides.filter((r) => r.startedAt >= recent).slice(-d.rides)
  const plans = [...input.plans].sort((a, b) => Number(b.onCalendar) - Number(a.onCalendar) || b.updatedAt - a.updatedAt).slice(0, d.plans)
  const from = addDays(today, -d.pastDays)
  const to = addDays(today, d.aheadDays)
  const fuelOf = (s: { id: string; movingS: number }) => {
    const log = input.fuel?.get(s.id)
    return log ? fuelFacts(log, s.movingS) : undefined
  }
  const gymOf = (id: string) => {
    const log = input.gym?.get(id)
    return log ? gymFacts(log) : undefined
  }
  return {
    today: day(today),
    riderUnits: input.units,
    athlete: athleteFacts(input, today),
    ftpHistory: input.ftpHistory.slice(-8).map((f) => ({ date: dateKey(f.date), ftpW: f.ftpW, source: f.source })),
    fitness: { now: pmcFacts(fitness.at(-1)), sixWeeksAgo: pmcFacts(fitness[0]) },
    weeks: input.weeks.map((w) => ({ from: dateKey(w.weekStart), load: Math.round(w.tss), hours: r1(w.hours), rides: w.rides, otherSessions: w.others })),
    loadWarnings: input.loadWarnings?.length ? input.loadWarnings : undefined,
    bestPower: { last90d: best(input.bestPower.last90), last365d: best(input.bestPower.last365) },
    plans: plans.map((p) => planFacts(p, input, prep)),
    events: eventFacts(prep, d),
    daysOff: input.marks
      .filter((m) => m.kind !== 'event' && m.date >= from && m.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 30)
      .map((m) => ({ ref: refOf('m', m.id), date: day(m.date), kind: m.kind, note: clip(m.note, 120) })),
    // the longest stretch free in one go each day, from the rider's own calendar: a session needs about 20 minutes more
    roomToTrain: input.rooms?.length ? input.rooms.map((r) => ({ date: day(r.date), longestGapMin: r.longestFreeMin, from: r.freeFrom ?? undefined })) : undefined,
    calendar: calendarFacts(input, prep, d),
    rides: rides.map((r, i) => ({ ...rideFacts(r, i >= rides.length - d.laps ? 30 : 0), fuel: fuelOf(r) })),
    otherActivities: input.activities
      .filter((a) => a.startedAt >= recent)
      .slice(-d.activities)
      .map((a) => ({ ...activityFacts(a), fuel: fuelOf(a), sets: gymOf(a.id) })),
    gym:
      input.gymWeek && (input.gymWeek.week.sets.length > 0 || input.gymWeek.week.lastLegDay || input.gymWeek.clashes.length > 0)
        ? {
            hardSetsLast7Days: Object.fromEntries(input.gymWeek.week.sets.map((s) => [s.muscle, s.sets])),
            lastLegDay: input.gymWeek.week.lastLegDay ? { date: day(input.gymWeek.week.lastLegDay.day), legSets: input.gymWeek.week.lastLegDay.sets, name: clip(input.gymWeek.week.lastLegDay.name, 80) } : undefined,
            legDaysToMove: input.gymWeek.clashes.length > 0 ? input.gymWeek.clashes.slice(0, 5) : undefined,
          }
        : undefined,
    trainingLevels: input.progression ? progressionFacts(input.progression) : undefined,
    hogbucks: input.hogbucks
      ? {
          piggyBank: input.hogbucks.balance,
          lifetimeEarnedTraining: input.hogbucks.earned,
          heldOnDares: input.hogbucks.held || undefined,
          // friends' dares today: what the rider rode (as rider) and sent (as sender), and what each won or lost them
          todaysDares: input.hogbucks.dares.slice(0, 20).map((x) => ({ time: new Date(x.at).toISOString().slice(11, 16), as: x.as, dare: x.dare, double: x.double || undefined, outcome: x.outcome, hogbucks: x.won })),
          // the tusk trophies: boars escaped, and the chases a boar caught them in (a coach may roast or cheer)
          boarsEscaped: input.hogbucks.boars?.escaped,
          boarsCaughtThem: input.hogbucks.boars?.caught,
        }
      : undefined,
    // from the rider's Garmin, credited as Garmin's brand rules ask for anything an AI is given, or their WHOOP
    recovery: input.recovery
      ? {
          source: input.recovery.source === 'whoop' ? 'WHOOP' : 'Garmin',
          today: input.recovery.readiness ? { level: input.recovery.readiness.level, reasons: input.recovery.readiness.reasons, baseline: input.recovery.readiness.baseline } : undefined,
          // missing is not zero: a 0 Garmin sent for a night it didn't measure is left out, as readiness() leaves it
          nights: input.recovery.days.slice(-d.nights).map((h) => ({
            date: h.day,
            // WHOOP's own: recovery 0 to 100 (red under 34, green from 67), strain 0 to 21. Strain isn't training load
            whoopRecovery: h.recovery ?? undefined,
            whoopStrain: h.strain ?? undefined,
            sleepH: hours(h.sleepS),
            sleepScore: pos(h.sleepScore),
            deepH: hours(h.deepS),
            lightH: hours(h.lightS),
            remH: hours(h.remS),
            awakeMin: mins(h.awakeS),
            bedtime: h.bedtime ?? undefined,
            wakeTime: h.wakeTime ?? undefined,
            napMin: mins(h.napS),
            sleepSpo2: pos(h.sleepSpo2Avg),
            sleepBreaths: pos(h.sleepBreathsAvg),
            breathingVariations: h.breathingVar ?? undefined,
            hrv: pos(h.hrv),
            restingHr: pos(h.restingHr),
            minHr: pos(h.minHr),
            maxHr: pos(h.maxHr),
            bodyBatteryOnWaking: pos(h.bbWake),
            bodyBatteryHigh: pos(h.bbHigh),
            bodyBatteryLow: pos(h.bbLow),
            bodyBatteryFromSleep: typeof h.bbSleep === 'number' && Number.isFinite(h.bbSleep) ? h.bbSleep : undefined,
            bodyBatteryCharged: pos(h.bbCharged),
            bodyBatteryDrained: pos(h.bbDrained),
            vo2Max: pos(h.vo2MaxCycling) ?? pos(h.vo2Max),
            fitnessAge: pos(h.fitnessAge),
            stress: pos(h.stressAvg),
            stressMax: pos(h.stressMax),
            stressWord: h.stressWord ?? undefined,
            restfulH: hours(h.stressRestS),
            lowStressH: hours(h.stressLowS),
            mediumStressH: hours(h.stressMedS),
            highStressH: hours(h.stressHighS),
            steps: pos(h.steps),
            stepsGoal: pos(h.stepsGoal),
            km: pos(h.distanceM) ? r1(h.distanceM! / 1000) : undefined,
            floors: pos(h.floors),
            intensityMin: intensityMinutes(h) || undefined,
            activeMin: mins(h.activeS),
            activeKcal: pos(h.activeKcal),
            bmrKcal: pos(h.bmrKcal),
            snapshot: snapshotFacts(h),
            spo2: pos(h.spo2Avg),
            breaths: pos(h.breathsAvg),
            skinTempDev: h.skinTempDev ?? undefined,
            weightKg: pos(h.weightKg),
            bodyFatPct: pos(h.bodyFatPct),
            bp: pos(h.bpSys) && pos(h.bpDia) ? `${h.bpSys}/${h.bpDia}` : undefined,
            kcalIn: pos(h.kcalIn),
            carbsG: pos(h.carbsG),
            fluidMl: pos(h.fluidMl),
          })),
        }
      : undefined,
    recoveryMissing: input.recovery ? undefined : (input.recoveryMissing ?? undefined),
    workouts: input.workouts.slice(0, d.workouts).map((w) => ({
      name: clip(w.name, 80),
      sport: w.sport,
      min: w.durationS ? Math.round(w.durationS / 60) : undefined,
      load: r1(w.load) ?? undefined,
      ...distanceOf(w.sport, w.distanceM),
      tags: w.tags.length > 0 ? w.tags.slice(0, 4).map((t) => clip(t, 30)) : undefined,
      favorite: w.favorite || undefined,
    })),
    planDraft: input.draft,
  }
}

/** What the coach's JSON holds (fields left undefined are left out). */
export type AthleteContextJson = ReturnType<typeof shape>

/** The coach's JSON: the most detail that fits in `budget` characters. */
export function athleteContext(input: AthleteContextInput, budget = CONTEXT_BUDGET): string {
  const prep = prepare(input)
  let json = ''
  for (const d of DETAIL) {
    json = JSON.stringify(shape(input, prep, d))
    if (json.length <= budget) break
  }
  return json
}
