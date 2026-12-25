// Gym sessions set by set (core/gym): one kv row a session (`gym.log.<activity
// id>`), so each syncs and backs up by itself and a set log never makes the
// activity's own row bigger. The activity it belongs to is an ordinary one
// entered by hand (or sent by another app: supabase/functions/workouts), so
// the calendar, weekly load and fitness count it as they do any other.
//
// The session under way is kept on this device only (localStorage), so a
// reload or a locked phone loses nothing and no half-done session syncs.
import { readGymLog, type GymLog, type GymSet } from '@core/gym/model'
import { gymWeek, legClashes, plannedLegSets, type GymWeek, type LegClash, type PlannedDay } from '@core/gym/muscles'
import { logOf, routineText, setsToDo, type LiveExercise } from '@core/gym/session'
import { sessionFromFile } from '@core/multisport/build'
import type { SessionWorkout } from '@core/multisport/model'
import { parseSession } from '@core/multisport/parse'
import { activityGroup } from '@core/sport/group'
import { activityLoad, type Effort } from '@core/sport/load'
import type { SessionKind } from '@core/workout/exercises'
import { addDays, dateKey, dateKeyToMs, entrySport, type DateKey } from '@core/workout/schedule'
import { profileKey } from '../platform/web-profiles'
import { addManualActivity } from '../plan/activities-repo'
import { getSessionWorkout, plannedFrom, saveSessionWorkout, sessionThresholds } from '../workouts/sessions-repo'
import { db, type OtherActivity } from './db'
import { handCopies } from './hand-copies'

const PREFIX = 'gym.log.'
export const gymKey = (activityId: string) => `${PREFIX}${activityId}`

export async function gymLogOf(activityId: string): Promise<GymLog | null> {
  return readGymLog((await db().kv.get(gymKey(activityId)))?.value)
}

/** Keeps the sets, or with none left takes the log away. */
export async function saveGymLog(activityId: string, log: GymLog | null): Promise<void> {
  const clean = readGymLog(log)
  if (clean) await db().kv.put({ key: gymKey(activityId), value: clean })
  else await db().kv.delete(gymKey(activityId))
}

/** Every log, by its activity's id. */
export async function allGymLogs(): Promise<Map<string, GymLog>> {
  const out = new Map<string, GymLog>()
  for (const row of await db().kv.where('key').startsWith(PREFIX).toArray()) {
    const log = readGymLog(row.value)
    if (log) out.set(row.key.slice(PREFIX.length), log)
  }
  return out
}

export interface DoneGym {
  activity: OtherActivity
  log: GymLog
}

/** Every logged gym session, newest first. With `own`, for a reader who can't see Garmin's: as the rider typed it in, where Garmin's recording took its place. */
export async function gymSessions(opts: { own?: boolean } = {}): Promise<DoneGym[]> {
  const logs = await allGymLogs()
  const rows = await db().activities.bulkGet([...logs.keys()])
  const typed = new Map(opts.own ? (await handCopies()).map((c) => [c.recordedId, c.entry]) : [])
  return [...logs]
    .flatMap(([id, log], i) => {
      const a = rows[i]
      const activity = !a || a.source === 'garmin' ? (typed.get(id) ?? a) : a
      return activity ? [{ activity, log }] : []
    })
    .sort((a, b) => b.activity.startedAt - a.activity.startedAt)
}

/** The last time each exercise was done, by its name in lower case: when, and its sets. */
export function lastTimes(sessions: readonly DoneGym[], before = Infinity): Map<string, { at: number; sets: GymSet[] }> {
  const out = new Map<string, { at: number; sets: GymSet[] }>()
  for (const { activity, log } of sessions) {
    if (activity.startedAt >= before) continue
    for (const e of log.exercises) {
      const sets = e.sets.filter((s) => !s.skipped)
      if (sets.length > 0 && !out.has(e.name.toLowerCase())) out.set(e.name.toLowerCase(), { at: activity.startedAt, sets })
    }
  }
  return out
}

/**
 * The same session from a watch: an other sport that ran over the same time (a strength session sent to the rider's
 * Garmin and logged here too). Both count toward the week until the rider says to count it once.
 */
export async function watchTwin(activityId: string): Promise<OtherActivity | null> {
  const a = await db().activities.get(activityId)
  if (!a || a.source !== 'manual' || activityLoad(a) === null) return null
  const near = await db().activities.where('startedAt').between(a.startedAt - 4 * 3_600_000, a.startedAt + a.movingS * 1000).toArray()
  const shared = (b: OtherActivity) => Math.min(a.startedAt + a.movingS * 1000, b.startedAt + b.movingS * 1000) - Math.max(a.startedAt, b.startedAt)
  return near.find((b) => b.id !== a.id && b.source !== 'manual' && activityGroup(b) === 'other' && activityLoad(b) !== null && shared(b) > 500 * Math.min(a.movingS, b.movingS)) ?? null
}

/** Leaves the load to the watch's row: this one keeps its sets, and its time shows with no load of its own. */
export async function countOnce(activityId: string): Promise<void> {
  await db().activities.update(activityId, { manualLoad: null, effort: undefined })
}

// ---- under way ------------------------------------------------------------------

export interface GymNow {
  name: string
  kind?: SessionKind
  /** The library session it follows. */
  routineId?: string
  startedAt: number
  exercises: LiveExercise[]
  /** What the session set out as, to say what changed. */
  planned: LiveExercise[]
}

const NOW_KEY = () => profileKey('gym.now')

export function gymNow(): GymNow | null {
  try {
    const v = JSON.parse(localStorage.getItem(NOW_KEY()) ?? 'null') as GymNow | null
    return v && Array.isArray(v.exercises) && typeof v.startedAt === 'number' ? v : null
  } catch {
    return null
  }
}

export function keepGymNow(v: GymNow | null): void {
  try {
    if (v) localStorage.setItem(NOW_KEY(), JSON.stringify(v))
    else localStorage.removeItem(NOW_KEY())
  } catch {
    // storage full or off: the session goes on in memory
  }
}

/** A library session opened to do now, or an empty one. */
export async function openGym(routineId: string | undefined, now = Date.now()): Promise<GymNow> {
  const w = routineId ? await getSessionWorkout(routineId) : undefined
  if (!w) return { name: 'Gym', startedAt: now, exercises: [], planned: [] }
  const exercises = setsToDo(parseSession(`${w.name}.txt`, w.text).sections)
  return { name: w.name, ...(w.kind ? { kind: w.kind } : {}), routineId: w.id, startedAt: now, exercises, planned: structuredClone(exercises) }
}

/** Saves a finished session as an activity with its sets. Null when nothing was done. */
export async function finishGym(g: GymNow, o: { durationS: number; effort: Effort; notes?: string }): Promise<OtherActivity | null> {
  const log = logOf(g.exercises, g.routineId ? { id: g.routineId, name: g.name } : undefined)
  if (!log) return null
  return db().transaction('rw', db().activities, db().kv, async () => {
    const a = await addManualActivity({ date: dateKey(g.startedAt), startedAt: g.startedAt, group: 'other', label: g.name, durationS: o.durationS, effort: o.effort, notes: o.notes })
    await saveGymLog(a.id, log)
    return a
  })
}

// ---- the routine ------------------------------------------------------------------

export type SaveRoutine = { ok: true; workout: SessionWorkout; days: number } | { ok: false; error: string }

/**
 * Saves the exercises as a session in the library: over the one they came
 * from (`id`), or as a new one. Saved over, the days it's planned on from
 * tomorrow follow, since each carries its steps; today's is the one just done.
 */
export async function saveRoutine(o: { id?: string; name: string; kind?: SessionKind; exercises: readonly LiveExercise[]; unit: 'kg' | 'lb' }, now = Date.now()): Promise<SaveRoutine> {
  const old = o.id ? await getSessionWorkout(o.id) : undefined
  const text = routineText({ name: o.name, kind: o.kind ?? old?.kind, notes: old?.notes, exercises: o.exercises, unit: o.unit })
  const thresholds = await sessionThresholds()
  const r = sessionFromFile(`${o.name}.txt`, text, thresholds, now)
  if (!r.workout) return { ok: false, error: r.errors[0]?.text ?? 'There’s nothing to save yet.' }
  const w = await saveSessionWorkout({ ...r.workout, id: old?.id ?? `gym-${now.toString(36)}${crypto.randomUUID().slice(0, 6)}`, tags: old?.tags ?? [], source: 'user', createdAt: old?.createdAt ?? now, updatedAt: now })
  if (!old) return { ok: true, workout: w, days: 0 }
  const ahead = (await db().schedule.where('date').above(dateKey(now)).toArray()).filter((e) => e.session?.sessionWorkoutId === w.id)
  const planned = plannedFrom(w, thresholds)
  for (const e of ahead) await db().schedule.update(e.id, { name: w.name, session: { ...e.session, ...planned } })
  return { ok: true, workout: w, days: ahead.length }
}

// ---- the days around it ----------------------------------------------------------

/** The last seven days in the gym, from the logs whose activities are given. */
export function gymWeekOf(sessions: readonly DoneGym[], now = Date.now()): GymWeek {
  return gymWeek(sessions.map((s) => ({ day: dateKey(s.activity.startedAt), name: s.activity.label ?? s.activity.name, log: s.log })), dateKey(now))
}

/** Planned leg days, two weeks ahead, that sit the day before a long or hard ride or run, or too near a race. */
export async function plannedLegClashes(facts: (id: string) => Promise<{ durationS: number | null; load: number | null } | null>, now = Date.now()): Promise<LegClash[]> {
  const today = dateKey(now)
  const [entries, marks, activities] = await Promise.all([
    db().schedule.where('date').between(today, addDays(today, 15), true, true).toArray(),
    db().dayMarks.toArray(),
    db().activities.where('startedAt').aboveOrEqual(dateKeyToMs(today)).toArray(),
  ])
  // today's is done already: it can't be moved any more
  const gymToday = activities.some((a) => a.group === 'other')
  const planned: PlannedDay[] = []
  for (const e of entries) {
    const sport = entrySport(e)
    if (sport === 'other' && e.date === today && gymToday) continue
    const f = await facts(e.id)
    const sections = sport === 'other' && e.session?.text ? parseSession(e.name, `sport: other\n\n${e.session.text}`).sections : []
    planned.push({ id: e.id, day: e.date, name: e.name, sport, durationS: f?.durationS ?? null, load: f?.load ?? null, ...(sport === 'other' ? { legSets: sections.length > 0 ? plannedLegSets(sections) : null } : {}) })
  }
  const off = new Set<DateKey>()
  for (const m of marks) if (m.kind !== 'event') off.add(m.date)
  const races = marks.filter((m) => m.kind === 'event').map((m) => ({ day: m.date, name: m.name ?? 'your race', priority: m.priority ?? ('A' as const) }))
  return legClashes({ today, planned, races, daysOff: off })
}
