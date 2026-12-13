// CrankHog Wrapped's data: the rider's year, read from this device's
// database and worked out in core (src/core/community/wrapped.ts).
import { isSyncedRide, sharesSynced } from '@core/community/activity'
import { computeWrapped, wrappedRides, wrappedYearAt, type WrappedRides, type WrappedSummary } from '@core/community/wrapped'
import { typeName } from '@core/sport/intervals-activity'
import { coachPackOrNull } from '../coach/custom'
import { db } from '../db/db'
import { settingsStore } from '../stores/settings'

const DAY = 86_400_000
/** The host's offset at t, in minutes east of UTC (so DST is right for each ride). */
const offsetAt = (t: number) => -new Date(t).getTimezoneOffset()

/** The year to offer Wrapped for: December 1 through January 14 (in January, last year's), else null. */
export function wrappedYear(now: number): number | null {
  return wrappedYearAt(now, offsetAt(now))
}

/**
 * The rider's year in review. `awardsThisYear` comes from the awards, when the caller has them. `rides` says which it
 * counts (all of them by default, rides synced from intervals.icu too). For the profile card (`forFriends`), journeys on
 * imported routes are left out (friends never learn a route's name), and synced rides go in only while the rider shares
 * them (Settings → Community).
 */
export async function loadWrapped(year: number, awardsThisYear = 0, opts: { forFriends?: boolean; rides?: WrappedRides } = {}): Promise<WrappedSummary> {
  // a day either side of the local year covers every time zone; core trims to the year
  const from = new Date(year, 0, 1).getTime() - DAY
  const to = new Date(year + 1, 0, 1).getTime() + DAY
  const d = db()
  const [rides, activities, ftp, journeys] = await Promise.all([
    d.rides.where('startedAt').between(from, to).toArray(),
    d.activities.where('startedAt').between(from, to).toArray(),
    d.ftpHistory.toArray(),
    d.journeys.toArray(),
  ])
  const { coach, community } = settingsStore.getState()
  const synced = opts.forFriends ? activities.filter((a) => sharesSynced(a, community)) : activities.filter(isSyncedRide)
  return computeWrapped(
    {
      rides: wrappedRides(
        rides.map((r) => ({ ...r, utcOffsetMin: offsetAt(r.startedAt) })),
        // friends get a synced ride as its kind ("Gravel ride"), never its own name (often where it was), and without
        // its energy: a day's kJ over its time would give its average power away
        synced.map((a) => ({ ...a, name: opts.forFriends ? typeName(a.sport) : a.name, avgW: opts.forFriends ? null : a.avgW, utcOffsetMin: offsetAt(a.startedAt) })),
        opts.rides ?? 'all',
      ),
      // Garmin Connect's runs and swims only while the rider lets friends see their Garmin activities
      activities: activities.filter((a) => !opts.forFriends || a.source !== 'garmin' || community.shareGarminRides !== false).map((a) => ({ ...a, utcOffsetMin: offsetAt(a.startedAt) })),
      ftp,
      journeys: opts.forFriends ? journeys.filter((j) => j.kind !== 'route') : journeys,
      coach: coach.enabled ? (coachPackOrNull(coach.personaId)?.meta.name ?? null) : null,
      awards: awardsThisYear,
    },
    year,
  )
}

/** Awards (each tier counts) first reached in a year, from the trophy case (core/awards). */
export async function awardsEarnedIn(year: number): Promise<number> {
  const { evaluateAwards } = await import('@core/awards/evaluate')
  const { awardInput } = await import('./awards-data')
  const statuses = evaluateAwards(await awardInput(null))
  return statuses.reduce((n, s) => n + s.steps.filter((at) => at !== null && new Date(at).getFullYear() === year).length, 0)
}
