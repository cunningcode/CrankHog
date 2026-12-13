// A ride's time in heart-rate zones in the app's one model (Garmin's five,
// core/metrics/hr-zones5.ts), whenever it was saved. Stored rides are never
// rewritten; older ones are shown in the five zones as they are read:
// - a ride saved with `hrZonesFrom` carries its seconds in the five zones as
//   counted on the day;
// - an older ride is counted again from its heart rate, by Garmin's percentages
//   of its own max heart rate (the snapshot's) when it has one, else by the
//   rider's zones now;
// - with no heart rate to count from, an older ride's five zones by percent of
//   its max (what it stored with no LTHR) are Garmin's percentages already,
//   short only of the time under 50 %; Friel's seven on the LTHR can't be, and
//   show nothing.
import { HR_ZONE_COUNT, hrZoneSeconds, isMaxHr, ZONE_SOURCE_WORDS, zoneBottoms, type HrZones, type ZoneSource } from '../metrics/hr-zones5'
import type { RideSummary } from './types'

/** Where a ride's time in zones came from. */
export type HrZonesFrom =
  /** Counted when the ride was saved, by the rider's zones then. */
  | { kind: 'ride'; source: ZoneSource }
  /** Counted from the ride's heart rate, or read from its old five, by Garmin's percentages of its own max heart rate. */
  | { kind: 'max'; maxHr: number }
  /** Counted from the ride's heart rate by the rider's zones now (an older ride with no max heart rate of its own). */
  | { kind: 'now'; source: ZoneSource; maxHr: number }

export interface ShownHrZones {
  /** Seconds in each of the five zones. */
  seconds: number[]
  from: HrZonesFrom
}

type RideZoneFields = Pick<RideSummary, 'hrZonesS' | 'hrZonesFrom' | 'athlete'>

/** Five seconds counts, or null (another scheme's, or not numbers). */
function five(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length !== HR_ZONE_COUNT) return null
  return v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0) ? (v as number[]) : null
}

const some = (s: readonly number[]) => s.some((x) => x > 0)

/** What the ride's own summary gives in the five zones, without its heart rate (the coach reads no streams), or null. */
export function storedHrZones(r: RideZoneFields): ShownHrZones | null {
  const s = five(r.hrZonesS)
  if (!s || !some(s)) return null
  if (r.hrZonesFrom) return { seconds: s, from: { kind: 'ride', source: r.hrZonesFrom } }
  // before hrZonesFrom, five zones meant percent of the ride's max heart rate (no LTHR): Garmin's own percentages
  const max = r.athlete?.maxHr
  return isMaxHr(max) ? { seconds: s, from: { kind: 'max', maxHr: Math.round(max) } } : null
}

/** Whether a heart-rate column has a reading to count. */
const hasHr = (hr: ArrayLike<number | null>) => {
  for (let i = 0; i < hr.length; i++) {
    const v = hr[i]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return true
  }
  return false
}

/**
 * A ride's time in the five zones, to show: as saved, else counted again from its heart rate (`hr`, one reading a
 * second), else what its summary gives; null with none of them. `now` is the rider's zones now, for an older ride of
 * their own with no max heart rate in its snapshot (null for a friend's ride: their zones aren't known here).
 */
export function rideHrZones(r: RideZoneFields, hr: ArrayLike<number | null> | null | undefined, now: HrZones | null): ShownHrZones | null {
  if (r.hrZonesFrom) return storedHrZones(r)
  if (hr && hasHr(hr)) {
    const max = r.athlete?.maxHr
    if (isMaxHr(max)) {
      const s = hrZoneSeconds(hr, zoneBottoms(Math.round(max)))
      return { seconds: s, from: { kind: 'max', maxHr: Math.round(max) } }
    }
    if (now) return { seconds: hrZoneSeconds(hr, now.bottoms), from: { kind: 'now', source: now.source, maxHr: now.maxHr } }
  }
  return storedHrZones(r)
}

/** The ride page's line under "Time in heart-rate zones": which zones, and where they came from (`friend`: someone else's ride). */
export function hrZonesSubtitle(from: HrZonesFrom, friend = false): string {
  const model = 'Five zones by % of max HR'
  if (from.kind === 'max') return `${model} · Max HR at the time: ${from.maxHr} bpm`
  if (friend) return model
  if (from.kind === 'ride') return `${model} · ${ZONE_SOURCE_WORDS[from.source]}`
  return `${model} · Your zones now, max ${from.maxHr} bpm`
}
