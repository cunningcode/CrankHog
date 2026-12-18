import { computeAchievements, type AchievementFtp } from '@core/metrics/achievements'
import type { Journey } from '@core/journeys/progress'
import type { RideSummary } from '@core/ride/types'
import { computeUnlocks, type UnlockInput, type Unlocks } from '@core/wardrobe'

// What the wardrobe's unlocks are worked out from, gathered from the rider's
// database and settings; kept whole so a ride can be taken back out (to say
// what that ride unlocked).

export interface UnlockData {
  rides: readonly RideSummary[]
  /** FTP history; an entry a ride set (an FTP test's) names it. */
  ftp: readonly (AchievementFtp & { rideId?: string })[]
  weightKg: number
  /** The ride that finished each finished journey, or null where that isn't known. */
  journeysFinishedBy: readonly (string | null)[]
  secrets: readonly string[]
  /** Minutes of the other sports (runs, swims and the rest), for the minutes ladder when they count (MINUTES_FROM). */
  otherMinutes?: number
  /** Wardrobe items bought with Hogbucks. */
  bought?: ReadonlySet<string>
}

/** The ride that took a finished journey to its end: the first to reach it, or the one that ended when it finished. */
export function finishingRide(j: Pick<Journey, 'lengthM' | 'finishedAt' | 'rides'>): string | null {
  const ride = j.rides.find((r) => r.toM >= j.lengthM - 1) ?? j.rides.find((r) => r.at === j.finishedAt)
  return ride?.rideId ?? null
}

const offsetAt = (t: number) => -new Date(t).getTimezoneOffset()

/** The unlock input, optionally as if one ride had never happened: without the ride, the FTP it set or the journey it finished. */
export function unlockInput(data: UnlockData, withoutRideId?: string): UnlockInput {
  const notIt = (id: string | null | undefined) => withoutRideId === undefined || id !== withoutRideId
  const rides = data.rides.filter((r) => notIt(r.id))
  const achievements = computeAchievements({
    rides: rides.map((r) => ({ startedAt: r.startedAt, movingS: r.movingS, kj: r.kj, tss: r.tss, kind: r.kind, simulated: r.simulated, mmp: r.mmp ?? [], utcOffsetMin: offsetAt(r.startedAt) })),
    ftp: data.ftp.filter((f) => notIt(f.rideId)),
    weightKg: data.weightKg,
  })
  return {
    rides: rides.map((r) => ({
      id: r.id,
      startedAt: r.startedAt,
      movingS: r.movingS,
      distanceM: r.distanceM,
      climbM: r.elevationGainM,
      kind: r.kind,
      simulated: r.simulated,
      utcOffsetMin: offsetAt(r.startedAt),
      ...(r.mission?.complete ? { mission: r.mission.id } : {}),
    })),
    achievements: new Set(achievements.filter((a) => a.unlockedAt !== null).map((a) => a.id)),
    journeysFinished: data.journeysFinishedBy.filter(notIt).length,
    secrets: data.secrets,
    otherMinutes: data.otherMinutes ?? 0,
    ...(data.bought ? { bought: data.bought } : {}),
  }
}

export const unlocksOf = (data: UnlockData, withoutRideId?: string): Unlocks => computeUnlocks(unlockInput(data, withoutRideId))
