// Scheduled workouts in IndexedDB. What a scheduled workout is, and when it
// counts as done, is in @core/workout/schedule.
import type { SportGroup } from '@core/sport/group'
import { garminChanges, pushedChanges, type DateKey, type PlannedSession, type ScheduledWorkout } from '@core/workout/schedule'
import { db } from '../db/db'
import { followPushed } from './intervals-push'
import { followGarmin } from './garmin-push'
import { movePlanWorkout, removePlanWorkout } from './plans-repo'

const newId = () => `s${Date.now().toString(36)}${crypto.randomUUID().slice(0, 8)}`

/** Scheduled workouts from `from` to `to` (both included), in date order. */
export async function listScheduled(from: DateKey, to: DateKey): Promise<ScheduledWorkout[]> {
  const list = await db().schedule.where('date').between(from, to, true, true).toArray()
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
}

/** Puts a library workout on a day. */
export async function scheduleWorkout(date: DateKey, workout: { id: string; name: string }): Promise<ScheduledWorkout> {
  const entry: ScheduledWorkout = { id: newId(), date, workoutId: workout.id, workout: null, name: workout.name, source: 'manual', createdAt: Date.now() }
  await db().schedule.put(entry)
  return entry
}

/** Plans a session that isn't a bike workout: a run, a swim, a squash game, or a ride without steps. */
export async function scheduleSession(date: DateKey, sport: SportGroup, name: string, session: PlannedSession): Promise<ScheduledWorkout> {
  const entry: ScheduledWorkout = { id: newId(), date, workoutId: null, workout: null, name, source: 'manual', sport, session, createdAt: Date.now() }
  await db().schedule.put(entry)
  return entry
}

/** Moves a scheduled workout. One from a plan on the calendar stays moved when the plan is re-laid. */
export async function moveScheduled(id: string, date: DateKey): Promise<void> {
  const e = await db().schedule.get(id)
  // one from a plan moves through the plan, whose re-lay follows it to intervals.icu
  if (e?.planId && e.planItemId && (await movePlanWorkout(e.planId, e.planItemId, date))) return
  await db().schedule.update(id, { date })
  if (e?.pushedEventId) void followPushed(pushedChanges([e], [{ id, date }]))
  if (e?.garminWorkoutId) void followGarmin(garminChanges([e], [{ id, date }]))
}

/** Takes a workout off the calendar. One from a plan stays in the plan, and stays off when the plan is re-laid. */
export async function removeScheduled(id: string): Promise<void> {
  const e = await db().schedule.get(id)
  if (e?.planId && e.planItemId && (await removePlanWorkout(e.planId, e.planItemId))) return
  await db().schedule.delete(id)
  if (e?.pushedEventId) void followPushed(pushedChanges([e], []))
  if (e?.garminWorkoutId) void followGarmin(garminChanges([e], []))
}

/**
 * Brings the schedule in line with an intervals.icu import of `from`..`to`:
 * workouts imported before in that range are updated (moved, renamed,
 * changed), added or, when gone from intervals.icu, removed. The rider's own
 * entries, and imports outside the range, are left alone.
 */
export async function replaceIntervalsImports(from: DateKey, to: DateKey, entries: readonly ScheduledWorkout[]): Promise<{ added: number; updated: number; removed: number }> {
  const d = db()
  return d.transaction('rw', d.schedule, async () => {
    const before = (await d.schedule.where('date').between(from, to, true, true).toArray()).filter((e) => e.source === 'intervals')
    const incoming = new Set(entries.map((e) => e.id))
    const existing = new Map((await d.schedule.bulkGet(entries.map((e) => e.id))).filter((e): e is ScheduledWorkout => !!e).map((e) => [e.id, e]))
    const gone = before.filter((e) => !incoming.has(e.id))
    await d.schedule.bulkDelete(gone.map((e) => e.id))
    // keep when it was first imported, so its place among the day's workouts holds, and what the rider said was it
    await d.schedule.bulkPut(
      entries.map((e) => {
        const old = existing.get(e.id)
        return { ...e, createdAt: old?.createdAt ?? e.createdAt, ...(old?.doneBy ? { doneBy: old.doneBy } : {}), ...(old?.byHand ? { byHand: true as const } : {}) }
      }),
    )
    return { added: entries.length - existing.size, updated: existing.size, removed: gone.length }
  })
}
