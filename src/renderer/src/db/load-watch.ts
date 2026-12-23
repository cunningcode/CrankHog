// What the load warnings are worked out from (core/metrics/load-watch.ts): the
// last five weeks of every sport, the runs planned for the coming one, and the
// sleep and recovery of whichever the rider wears.
import { loadWarnings, type LoadWarning } from '@core/metrics/load-watch'
import type { HealthDay } from '@core/health/readiness'
import { dailyLoad } from '@core/sport/daily-load'
import { activityGroup } from '@core/sport/group'
import { activityLoad } from '@core/sport/load'
import { addDays, dateKey, dateKeyToMs, entrySport } from '@core/workout/schedule'
import { garminHealthDays } from '../health/garmin-health'
import { whoopHealthDays } from '../health/whoop-health'
import { db, type OtherActivity } from './db'
import { otherActivities, realRides } from './fitness'

/** Five weeks: this one, and the four it's compared with. */
const DAYS = 35

/** A run, never a walk or a hike, which are grouped with runs elsewhere. */
export const isRun = (a: OtherActivity): boolean => activityGroup(a) === 'run' && !/walk|hik/i.test(a.sport)

/**
 * The warnings now. `garmin`: whether Garmin's activities count, and `health`: the days to read recovery from (left
 * out: WHOOP's, else Garmin's). What an AI is given passes only what the rider allows it.
 */
export async function currentLoadWarnings(now = Date.now(), opts: { garmin?: boolean; health?: readonly HealthDay[] } = {}): Promise<LoadWarning[]> {
  const today = dateKey(now)
  const since = dateKeyToMs(addDays(today, -DAYS))
  const [rides, activities, planned] = await Promise.all([
    realRides(since),
    // an AI without Garmin's gets the rider's own copies of them (icu-copies.ts)
    otherActivities(since, { garmin: opts.garmin, copies: opts.garmin === false }),
    db().schedule.where('date').between(today, addDays(today, 6), true, true).toArray(),
  ])
  const runs = activities.filter(isRun).map((a) => ({ day: dateKey(a.startedAt), movingS: a.movingS }))
  // a day's run already done isn't ahead any more
  const ranToday = runs.some((r) => r.day === today)
  const plannedRuns = planned.flatMap((e) => {
    const durationS = e.session?.durationS
    return entrySport(e) === 'run' && durationS && !(e.date === today && ranToday) ? [{ day: e.date, durationS, name: e.name }] : []
  })
  let health = opts.health
  if (!health) {
    const whoop = await whoopHealthDays(now, DAYS)
    health = whoop.length > 0 ? whoop : await garminHealthDays(now, DAYS)
  }
  return loadWarnings({ today, runs, plannedRuns, load: dailyLoad({ rides, activities: activities.map((a) => ({ startedAt: a.startedAt, load: activityLoad(a) })) }), health })
}

/** Warnings the rider said Got it to: each kind stays away for a week, then speaks again if it still holds (kv, synced). */
export const SEEN_KEY = 'loadWatch.seen'
const SEEN_DAYS = 7
type Seen = Partial<Record<LoadWarning['kind'], string>>

export async function unseenLoadWarnings(now = Date.now()): Promise<LoadWarning[]> {
  const [all, row] = await Promise.all([currentLoadWarnings(now), db().kv.get(SEEN_KEY)])
  const seen = (row?.value ?? {}) as Seen
  const since = addDays(dateKey(now), -SEEN_DAYS)
  return all.filter((w) => !((seen[w.kind] ?? '') > since))
}

export async function dismissLoadWarnings(kinds: readonly LoadWarning['kind'][], now = Date.now()): Promise<void> {
  const seen = ((await db().kv.get(SEEN_KEY))?.value ?? {}) as Seen
  await db().kv.put({ key: SEEN_KEY, value: { ...seen, ...Object.fromEntries(kinds.map((k) => [k, dateKey(now)])) } })
}
