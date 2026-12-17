// Home's velodrome: how far everyone rode this week (since Monday, local time), you from your own history and your
// friends from the feed. Pure, so it's tested without a database.
import type { RideSummary } from '../ride/types'
import { activityGroup, type SportGroup } from '../sport/group'
import { sameRide } from '../sport/intervals-activity'

/** Monday 00:00 local, this week. */
export function weekStart(now: number): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()
}

/** Someone's riding this week: how far, for how long, how many rides. */
export interface WeekTotals {
  distanceM: number
  movingS: number
  rides: number
}

/** A ride the way the week's totals read it. */
interface Counted {
  startedAt: number
  movingS: number
  distanceM: number | null
}

const add = (t: WeekTotals, r: Counted): WeekTotals => ({ distanceM: t.distanceM + Math.max(0, r.distanceM ?? 0), movingS: t.movingS + Math.max(0, r.movingS), rides: t.rides + 1 })
const NONE: WeekTotals = { distanceM: 0, movingS: 0, rides: 0 }

/**
 * Your week: your real CrankHog rides since Monday, and the rides synced from intervals.icu or Garmin Connect (outdoors,
 * or in another app), leaving out a synced copy of a CrankHog ride. Null with no ride this week.
 */
export function myWeek(
  rides: readonly Pick<RideSummary, 'startedAt' | 'movingS' | 'distanceM' | 'simulated'>[],
  activities: readonly (Counted & { sport: string; subSport?: string | null; group?: SportGroup | null })[],
  now: number,
): WeekTotals | null {
  const from = weekStart(now)
  const inWeek = (t: number) => t >= from && t <= now
  const own = rides.filter((r) => !r.simulated && inWeek(r.startedAt))
  const synced = activities.filter((a) => activityGroup(a) === 'ride' && inWeek(a.startedAt) && !own.some((r) => sameRide(a.startedAt, a.movingS, r)))
  const all: Counted[] = [...own, ...synced]
  return all.length === 0 ? null : all.reduce(add, NONE)
}

/** Each friend's week from the feed's rows since Monday (theirs and yours come back; only `friends` count). */
export function friendWeeks(rows: readonly (Counted & { userId: string })[], friends: ReadonlySet<string>, now: number): Map<string, WeekTotals> {
  const from = weekStart(now)
  const out = new Map<string, WeekTotals>()
  for (const r of rows) {
    if (!friends.has(r.userId) || r.startedAt < from || r.startedAt > now) continue
    out.set(r.userId, add(out.get(r.userId) ?? NONE, r))
  }
  return out
}

