// Marking a planned session done. Most need nothing: a recording of the same
// sport on the day ticks one off (core/workout/schedule.ts `completions`). For
// the rest the rider says so, two ways: typing in how it went, prefilled from
// the plan (an activity by hand, `confirms` naming the entry), or saying which
// recording of that day it was (a bike workout ridden outside, a swim the watch
// filed as something else). Either way the entry's `doneBy` holds the answer,
// which syncs and backs up with the calendar. When a recording of a session
// typed in here arrives later, it takes the typed one's place (`foldConfirmed`).
import { activityGroup, SPORT_GROUP_LABEL } from '@core/sport/group'
import { dayAndSport, matchConfirmed, type SessionSpan } from '@core/workout/confirmations'
import { addDays, completions, dateKey, dateKeyToMs, entrySport, isBikeWorkout, type DateKey, type ScheduledWorkout } from '@core/workout/schedule'
import { db, type OtherActivity } from '../db/db'
import { fuelKey } from '../db/fuel-repo'
import { addManualActivity, type ManualActivityInput } from './activities-repo'

/** What was recorded on a day, for "it was this one". */
export interface Recorded {
  id: string
  name: string
  startedAt: number
  movingS: number
}

/** A day's calendar entries, rides and activities, and which of them completed which. */
async function dayOf(date: DateKey) {
  const from = dateKeyToMs(date)
  const to = dateKeyToMs(addDays(date, 1))
  const [entries, rides, activities] = await Promise.all([
    db().schedule.where('date').equals(date).toArray(),
    db().rides.where('startedAt').between(from, to).filter((r) => !r.simulated).toArray(),
    db().activities.where('startedAt').between(from, to).toArray(),
  ])
  const done = completions(
    entries,
    rides.map((r) => ({ id: r.id, startedAt: r.startedAt, workoutId: r.workoutId, simulated: false })),
    activities.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a) })),
  )
  return { entries, rides, activities, done }
}

/** Whether a session can be marked done: its day is today or past. */
export const canMarkDone = (e: Pick<ScheduledWorkout, 'date'>, now = Date.now()): boolean => e.date <= dateKey(now)

/** Marks a session done with how it went, as an activity entered by hand on its day. */
export async function markDone(entryId: string, input: Omit<ManualActivityInput, 'date' | 'confirms'>, now = Date.now()): Promise<OtherActivity> {
  return db().transaction('rw', [db().schedule, db().activities], async () => {
    const e = await db().schedule.get(entryId)
    if (!e) throw new Error('That session is no longer on the calendar.')
    if (!canMarkDone(e, now)) throw new Error('Its day hasn’t come yet. Move it to today if you did it early.')
    const a = await addManualActivity({ ...input, date: e.date, confirms: e.id }, now)
    await db().schedule.update(e.id, { doneBy: a.id })
    return a
  })
}

/** What was recorded on the entry's day and hasn't completed another session, in the order it happened. */
export async function recordedFor(entry: Pick<ScheduledWorkout, 'date'>): Promise<Recorded[]> {
  const { rides, activities, done } = await dayOf(entry.date)
  const used = new Set(done.values())
  return [...rides.map((r) => ({ id: r.id, name: r.name, startedAt: r.startedAt, movingS: r.movingS })), ...activities.map((a) => ({ id: a.id, name: a.label || a.name || SPORT_GROUP_LABEL[activityGroup(a)], startedAt: a.startedAt, movingS: a.movingS }))]
    .filter((x) => !used.has(x.id))
    .sort((a, b) => a.startedAt - b.startedAt)
}

/** The rider says this ride or activity was the session. */
export async function countAs(entryId: string, recordedId: string): Promise<void> {
  await db().schedule.where('id').equals(entryId).modify((e) => {
    e.doneBy = recordedId
    delete e.byHand
  })
}

/** Takes back `countAs`: the session is open again, unless it's ticked off by the usual rules. */
export async function uncount(entryId: string): Promise<void> {
  await db().schedule.where('id').equals(entryId).modify((e) => {
    delete e.doneBy
    delete e.byHand
  })
}

/** The planned session an activity completed, and whether only the rider's word ties them (so it can be taken back). */
export async function plannedFor(a: OtherActivity): Promise<{ entry: ScheduledWorkout; said: boolean } | null> {
  const { entries, done } = await dayOf(dateKey(a.startedAt))
  const entry = entries.find((e) => done.get(e.id) === a.id)
  if (!entry) return null
  return { entry, said: entry.doneBy === a.id && !a.confirms && (isBikeWorkout(entry) || entrySport(entry) !== activityGroup(a)) }
}

/** How far back a recording still takes a hand entry's place. */
const FOLD_DAYS = 60

/**
 * Recordings of sessions marked done by hand take their place: the hand entry goes, the session is done by the
 * recording, and what the rider wrote (what it was, how hard, notes, sets, fuel) goes with it. After every activity
 * sync and FIT import. Returns how many.
 */
export async function foldConfirmed(now = Date.now()): Promise<number> {
  const d = db()
  return d.transaction('rw', [d.schedule, d.activities, d.rides, d.kv], async () => {
    const from = now - FOLD_DAYS * 86_400_000
    const hand = await d.activities.where('startedAt').aboveOrEqual(from).filter((a) => !!a.confirms).toArray()
    if (hand.length === 0) return 0
    const lo = Math.min(...hand.map((a) => a.startedAt)) - 86_400_000
    const [entries, rides, activities] = await Promise.all([
      d.schedule.where('date').aboveOrEqual(dateKey(lo)).toArray(),
      d.rides.where('startedAt').aboveOrEqual(lo).filter((r) => !r.simulated).toArray(),
      d.activities.where('startedAt').aboveOrEqual(lo).filter((a) => a.source !== 'manual').toArray(),
    ])
    const planned = new Map<string, number>()
    for (const e of entries) {
      const k = dayAndSport(e.date, entrySport(e))
      planned.set(k, (planned.get(k) ?? 0) + 1)
    }
    const recorded: SessionSpan[] = [
      ...rides.map((r) => ({ id: r.id, startedAt: r.startedAt, group: 'ride' as const, movingS: r.movingS })),
      ...activities.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a), movingS: a.movingS })),
    ]
    const pairs = matchConfirmed(
      hand.map((a) => ({ id: a.id, entryId: a.confirms!, startedAt: a.startedAt, group: activityGroup(a), movingS: a.movingS })),
      recorded,
      { planned, taken: new Set(entries.map((e) => e.doneBy).filter((x): x is string => !!x)) },
    )
    for (const [handId, recordedId] of pairs) {
      const a = hand.find((x) => x.id === handId)!
      await d.schedule.where('id').equals(a.confirms!).modify((e) => {
        // moved on to something else by the rider since: their later word stands
        if (e.doneBy && e.doneBy !== handId) return
        e.doneBy = recordedId
        e.byHand = true
      })
      const to = activities.find((x) => x.id === recordedId)
      if (to) await d.activities.update(recordedId, Object.fromEntries((['label', 'effort', 'notes'] as const).filter((k) => a[k] != null && to[k] == null).map((k) => [k, a[k]])))
      // its sets (db/gym-repo.ts) and its fuel, kept under the activity's id
      for (const key of [(id: string) => `gym.log.${id}`, fuelKey]) {
        const row = await d.kv.get(key(handId))
        if (!row) continue
        if (!(await d.kv.get(key(recordedId)))) await d.kv.put({ ...row, key: key(recordedId) })
        await d.kv.delete(key(handId))
      }
      await d.activities.delete(handId)
    }
    return pairs.size
  })
}
