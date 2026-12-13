// A ride as friends see it: a summary and a little power chart for the feed,
// and (unless the rider turned it off, share.ts) the full ride page behind it.
import type { RideSummary } from '../ride/types'
import { activityGroup, type SportGroup } from '../sport/group'
import { typeName } from '../sport/intervals-activity'
import { garminCredit } from '../sport/garmin-activity'
import { sharedExtras, type RideExtras } from './extras'
import { cleanText } from './filter'
import { DEFAULT_SHARE, sharedRide, type SharedRide, type SharePrefs } from './share'

/** What this device sends for one of its rides. */
export interface ActivityPush {
  rideId: string
  startedAt: number
  name: string
  kind: string
  movingS: number
  distanceM: number
  climbM: number | null
  kj: number
  tss: number | null
  avgPower: number | null
  np: number | null
  /** Null when heart rate isn't shared. */
  avgHr: number | null
  /** Null when FTP and weight aren't shared. */
  ftpW: number | null
  weightKg: number | null
  /** Average watts in up to TRACE_SLICES slices, for the chart. */
  powerTrace: number[] | null
  /** The ride page; null when the rider shares the feed card only. */
  detail: SharedRide | null
  /** Where the ride's charts went in the rider's Storage folder (share.ts sharedStreamsPath); null when charts aren't shared. */
  streamsPath: string | null
  /** Sir Loin's race, the journey's bridges and climbs, the coach's shout-out (extras.ts sharedExtras); null for none. */
  extras?: RideExtras | null
  /** A Garmin ride's: what its copy and card were made under (garmin-share.ts garminShapeOf). */
  garminShape?: number | null
}

/** How a push goes up: over what's there, only where nothing is (`keep`), or only over the same kind of row (`refresh`). */
export type PublishHow = 'upsert' | 'keep' | 'refresh'

/** A ride in the feed, the rider's own or a friend's. Its page (detail and charts) is fetched on its own. */
export interface FeedActivity extends Omit<ActivityPush, 'detail' | 'streamsPath'> {
  id: string
  userId: string
  hasDetail: boolean
  hasStreams: boolean
}

/** A friend's ride with its page. */
export interface SharedActivity extends FeedActivity {
  detail: SharedRide | null
}

/** Rides newer than this are shared: enough for this month's challenges, without flooding the feed with old imports. */
export const SHARE_WINDOW_DAYS = 35
export const TRACE_SLICES = 60

/** Whether a ride goes to the feed: real (not simulated or time-warped), long enough to count, and recent. */
export function shouldShare(ride: Pick<RideSummary, 'simulated' | 'startedAt' | 'movingS'>, now: number): boolean {
  return !ride.simulated && ride.movingS >= 60 && ride.startedAt >= now - SHARE_WINDOW_DAYS * 86_400_000 && ride.startedAt <= now + 86_400_000
}

/**
 * The kind a ride synced from intervals.icu or Garmin Connect goes up as (outdoors, or in another app): its time, distance and climbing
 * count in the boards, challenges, duels and crew hours (they're summed in the database, `ride_total`), but it's never a
 * card in the feed or a ride to open.
 */
export const SYNCED_RIDE_KIND = 'synced'

/** What sharing needs of an activity (the renderer's OtherActivity will do). */
export interface SyncedRideInput {
  id: string
  startedAt: number
  sport: string
  subSport?: string | null
  group?: SportGroup | null
  source?: string
  movingS: number
  distanceM: number | null
  climbM?: number | null
  /** The device, on a ride from Garmin Connect: Garmin's brand rules credit its data to Garmin and the device. */
  device?: string | null
}

/**
 * Whether an activity is a ride synced from intervals.icu or brought in from Garmin Connect: one done outside CrankHog
 * (one done here is a ride in the history).
 */
export const isSyncedRide = (a: SyncedRideInput): boolean => (a.source === 'intervals' || a.source === 'garmin') && activityGroup(a) === 'ride'

/**
 * Whether a synced ride counts for friends, each source on its own switch in Settings → Community: Rides from
 * intervals.icu (`community.shareSyncedRides`), Activities from Garmin (`community.shareGarminRides`), whose rides go up in full (garmin-share.ts) rather than as totals.
 */
export const sharesSynced = (a: SyncedRideInput, prefs: { shareSyncedRides: boolean; shareGarminRides?: boolean }): boolean =>
  isSyncedRide(a) && (a.source === 'garmin' ? prefs.shareGarminRides !== false : prefs.shareSyncedRides)

/**
 * How far back a new rider's totals go up: Road to race day's twelve UTC weeks (crew_race_hours) and one to spare, so a
 * rider new to Community has their hours there from the start, not only from the feed's five weeks.
 */
export const HOURS_WINDOW_DAYS = 91

/**
 * Whether a ride past the feed's five weeks is one from before the rider made their account (`joinedAt`, ms), inside
 * the hours' reach. Only those go up as totals: nothing a rider does with friends (a duel, a crew, a challenge) is
 * older than their account, so a finished duel or challenge never changes; an existing rider's window stays five weeks.
 */
const beforeJoining = (startedAt: number, now: number, joinedAt: number | null): boolean =>
  joinedAt !== null && startedAt < joinedAt && startedAt < now - SHARE_WINDOW_DAYS * 86_400_000 && startedAt >= now - HOURS_WINDOW_DAYS * 86_400_000

/**
 * The kind a CrankHog ride from before the feed's window goes up as, when it never went up in full and is from before
 * the rider made their account (a rider new to Community): its time, distance and climbing, summed with the rest (`ride_total`), never a card in the feed or a ride
 * to open.
 */
export const OLDER_RIDE_KIND = 'older'

/** The kinds that go up as totals only: summed with the rides, left out of the feed. */
export const TOTALS_ONLY_KINDS: readonly string[] = [SYNCED_RIDE_KIND, OLDER_RIDE_KIND]

/**
 * Whether a synced ride goes up: long enough to count, and from the feed's five weeks, or further back from before the
 * rider made their account (`joinedAt`, ms; null: not known, five weeks).
 */
export function shouldShareSynced(a: SyncedRideInput, now: number, joinedAt: number | null = null): boolean {
  if (!isSyncedRide(a) || a.movingS < 60 || a.startedAt > now + 86_400_000) return false
  return a.startedAt >= now - SHARE_WINDOW_DAYS * 86_400_000 || beforeJoining(a.startedAt, now, joinedAt)
}

/**
 * Whether a ride too old for the feed (shouldShare) goes up as its totals: real, long enough to count, and from before
 * the rider made their account (`joinedAt`, ms; null: not known, none), inside the hours' reach.
 */
export function shouldShareTotals(ride: Pick<RideSummary, 'simulated' | 'startedAt' | 'movingS'>, now: number, joinedAt: number | null): boolean {
  return !ride.simulated && ride.movingS >= 60 && beforeJoining(ride.startedAt, now, joinedAt)
}

/** A totals-only push: time, distance and climbing, nothing else. */
const totalsOnly = (rideId: string, startedAt: number, name: string, kind: string, movingS: number, distanceM: number | null | undefined, climbM: number | null | undefined): ActivityPush => ({
  rideId,
  startedAt,
  name: name.slice(0, 120),
  kind,
  movingS: Math.max(0, Math.round(movingS)),
  distanceM: Math.max(0, Math.round(distanceM ?? 0)),
  climbM: climbM && climbM > 0 ? Math.round(climbM) : null,
  kj: 0,
  tss: null,
  avgPower: null,
  np: null,
  avgHr: null,
  ftpW: null,
  weightKg: null,
  powerTrace: null,
  detail: null,
  streamsPath: null,
  extras: null,
})

/**
 * A CrankHog ride from before the feed's window as friends get it: its time, distance and climbing as a plain "Ride",
 * never its name, power, heart rate or a page.
 */
export function activityTotalsFromRide(ride: Pick<RideSummary, 'id' | 'startedAt' | 'movingS' | 'distanceM' | 'elevationGainM'>): ActivityPush {
  return totalsOnly(ride.id, ride.startedAt, 'Ride', OLDER_RIDE_KIND, ride.movingS, ride.distanceM, ride.elevationGainM)
}

/**
 * The id a synced ride goes up under: the same on every device, so two devices publishing it make one row, and saying
 * nothing the row doesn't already (its start). Never intervals.icu's own id, which opens the activity there, map, name,
 * power and all, wherever the rider's intervals.icu sharing allows it; and not a hash of it either, since those ids are
 * short and counted up, so a hash is undone by trying them all.
 */
export const syncedRideId = (a: Pick<SyncedRideInput, 'startedAt'> & { source?: string }): string => `${a.source === 'garmin' ? GARMIN_RIDE_PREFIX : 'synced-'}${Math.round(a.startedAt)}`

/**
 * What a Garmin Connect total's ride id starts with: how the database and the app find them to take down (Rides from
 * Garmin turned off, a disconnect), never by their name.
 */
export const GARMIN_RIDE_PREFIX = 'garmin-'

/**
 * The synced rides to put up, one per `syncedRideId`: two activities starting the same second (one file from two
 * sources, manual entries saved without a time) would be one row put up twice in one go, which Postgres refuses, and
 * then nothing would go up at all. The longer one stays.
 */
export function oneRidePerId<T extends SyncedRideInput>(rides: readonly T[]): T[] {
  const byId = new Map<string, T>()
  for (const a of rides) {
    const id = syncedRideId(a)
    const had = byId.get(id)
    if (!had || a.movingS > had.movingS || (a.movingS === had.movingS && a.id < had.id)) byId.set(id, a)
  }
  return [...byId.values()]
}

/**
 * A synced ride as friends get it: its time, distance and climbing, under the name of its kind of ride ("Gravel ride",
 * "Virtual ride"), never its own name (often where it was), its power, heart rate, or anything to open.
 */
export function activityFromSynced(a: SyncedRideInput): ActivityPush {
  // one from Garmin Connect is credited to Garmin and the device wherever it's named ("Ride · Garmin Edge 840")
  const name = a.source === 'garmin' ? `${typeName(a.sport)} · ${garminCredit(a.device)}`.slice(0, 120) : typeName(a.sport)
  return totalsOnly(syncedRideId(a), a.startedAt, name, SYNCED_RIDE_KIND, a.movingS, a.distanceM, a.climbM)
}

/**
 * Average watts in `slices` equal slices of the ride, missing samples (NaN or
 * null) left out of each average; a slice with none is 0. Null when the ride
 * had no power at all.
 */
export function powerTrace(watts: ArrayLike<number | null>, slices = TRACE_SLICES): number[] | null {
  const n = watts.length
  if (n === 0) return null
  const k = Math.min(slices, n)
  const out: number[] = []
  let any = false
  for (let s = 0; s < k; s++) {
    const from = Math.floor((s * n) / k)
    const to = Math.floor(((s + 1) * n) / k)
    let sum = 0
    let count = 0
    for (let i = from; i < to; i++) {
      const w = watts[i]
      if (w === null || w === undefined || Number.isNaN(w)) continue
      sum += w
      count++
    }
    if (count > 0) any = true
    out.push(count > 0 ? Math.max(0, Math.min(32_767, Math.round(sum / count))) : 0)
  }
  return any ? out : null
}

const round1 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10) / 10)

/** What a ride shares, with the rider's choices applied. `streamsPath` is set once the charts are uploaded. */
export function activityFromRide(ride: RideSummary, trace: number[] | null, prefs: SharePrefs = DEFAULT_SHARE, opts: { shoutouts: boolean } = { shoutouts: true }): ActivityPush {
  return {
    rideId: ride.id,
    startedAt: ride.startedAt,
    name: cleanText((ride.name || 'Ride').slice(0, 120)),
    kind: ride.kind,
    movingS: Math.round(ride.movingS),
    distanceM: Math.max(0, Math.round(ride.distanceM ?? 0)),
    climbM: ride.elevationGainM === null || ride.elevationGainM === undefined ? null : Math.max(0, Math.round(ride.elevationGainM)),
    kj: Math.max(0, Math.round(ride.kj ?? 0)),
    tss: round1(ride.tss),
    avgPower: round1(ride.avgPower),
    np: round1(ride.np),
    avgHr: prefs.heartRate ? round1(ride.avgHr) : null,
    ftpW: prefs.ftpWeight ? (ride.athlete?.ftpW ?? null) : null,
    weightKg: prefs.ftpWeight ? round1(ride.athlete?.weightKg) : null,
    powerTrace: trace,
    detail: sharedRide(ride, prefs),
    streamsPath: null,
    extras: sharedExtras(ride.extras, { shoutout: opts.shoutouts }),
  }
}

/** Average watts per kilo for a ride, when it had both. */
export function activityWkg(a: Pick<ActivityPush, 'avgPower' | 'weightKg'>): number | null {
  return a.avgPower && a.weightKg ? a.avgPower / a.weightKg : null
}
