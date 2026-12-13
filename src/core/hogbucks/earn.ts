// Hogbucks: a workout's seconds in each of the five zones, which is what it's
// paid for (rates.ts). Worked out on the rider's own device and sent to the
// database, which checks them against the workout's synced record before it
// pays (supabase/migrations/*_hogbucks_garmin_zones.sql).
//
// A CrankHog ride, from its seconds (one per second of moving time):
// - heart rate, against the rider's five zones (zones.ts), wherever it is;
// - power, against their Coggan zones (Zones 5 to 7 as Zone 5), where the strap
//   dropped out, and where a wrist strap locked onto the cadence (heart rate
//   within 3 bpm of cadence for 5 minutes running, read as cadence, not effort);
// - the Zone 2 rate for a second with neither.
// Anything else (a run, a swim, a gym session, an outdoor ride), from what it
// carries: a Garmin activity's seconds at each heart rate, each in the rider's
// zone for it (exact, against whatever zones the rider has); intervals.icu's
// time in each heart-rate zone, mapped onto the rider's zones; else its average
// heart rate's zone for the whole time; else, for a ride, its average power's
// zone; else Zone 2. One max heart rate for every sport.
import { COGGAN_POWER, zoneFor } from '../metrics/zones'
import { hrHistSeconds, hrHistZones, type HrHist } from '../sport/garmin-detail'
import { noZoneSeconds, Z2, ZONE_COUNT } from './rates'
import { hrZoneOf } from './zones'

/** How a workout's zones were found, as the ride card says it. */
export type EarnBasis = 'hr' | 'power' | 'mixed' | 'zones' | 'average' | 'avg-power' | 'z2'

export interface Earned {
  /** Seconds in each of the five zones. */
  zoneS: number[]
  basis: EarnBasis
  /** Seconds a wrist strap's cadence lock paid by power (or Zone 2) instead. */
  lockedS?: number
}

export interface RideSeconds {
  /** Heart rate, bpm, NaN where missing (RideStreams' convention). */
  hr: ArrayLike<number>
  power: ArrayLike<number>
  cadence: ArrayLike<number>
  length: number
}

/** Heart rate within this of cadence… */
export const LOCK_BPM = 3
/** …for this many seconds running is a wrist strap reading the cadence. */
export const LOCK_S = 300

const finite = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
/** The zone (0–4) a second of power pays in: Coggan's, its Zones 5 to 7 as Zone 5. */
export const powerZoneOf = (w: number, ftp: number) => Math.min(ZONE_COUNT - 1, (zoneFor(w, COGGAN_POWER, ftp)?.id ?? 1) - 1)

/** The zones a workout pays by: where each of the five starts, bpm (PayZones.bottoms), and the ride's own FTP. */
export interface EarnZones {
  bottoms: readonly number[]
  ftpW: number | null
}

/** Which seconds of a ride a wrist strap had locked onto the cadence. */
export function cadenceLocked(s: RideSeconds): boolean[] {
  const locked = new Array<boolean>(s.length).fill(false)
  let runFrom = -1
  const close = (end: number) => {
    if (runFrom >= 0 && end - runFrom >= LOCK_S) for (let j = runFrom; j < end; j++) locked[j] = true
    runFrom = -1
  }
  for (let i = 0; i < s.length; i++) {
    const hr = s.hr[i]
    const cad = s.cadence[i]
    const near = finite(hr) && finite(cad) && cad >= 40 && Math.abs(hr - cad) <= LOCK_BPM
    if (near && runFrom < 0) runFrom = i
    else if (!near) close(i)
  }
  close(s.length)
  return locked
}

/** A CrankHog ride's seconds in each zone. `bottoms` from the pay zones, `ftpW` the ride's own FTP. */
export function earnedOfRide(s: RideSeconds, opts: EarnZones): Earned {
  const zoneS = noZoneSeconds()
  const locked = cadenceLocked(s)
  const ftp = opts.ftpW && opts.ftpW > 0 ? opts.ftpW : null
  let byHr = 0
  let byPower = 0
  let lockedS = 0
  for (let i = 0; i < s.length; i++) {
    const hr = s.hr[i]
    const w = s.power[i]
    let z: number
    if (finite(hr) && hr > 0 && !locked[i]) {
      z = hrZoneOf(hr, opts.bottoms)
      byHr++
    } else if (finite(w) && w >= 0 && ftp !== null) {
      z = powerZoneOf(w, ftp)
      byPower++
    } else z = Z2
    if (locked[i]) lockedS++
    zoneS[z] = (zoneS[z] ?? 0) + 1
  }
  const n = Math.max(1, s.length)
  const basis: EarnBasis = byHr >= 0.9 * n ? 'hr' : byPower >= 0.9 * n ? 'power' : byHr + byPower === 0 ? 'z2' : 'mixed'
  return { zoneS, basis, ...(lockedS > 0 ? { lockedS } : {}) }
}

/** intervals.icu's time in each of its heart-rate zones, with each zone's top in bpm. */
export interface IcuZones {
  /** Seconds in each of intervals.icu's zones. */
  s: readonly number[]
  /** Each zone's top, bpm (the last is the max). */
  bpm: readonly number[]
}

/** A workout that isn't a CrankHog ride, as the earn pass sees it. */
export interface SummaryWorkout {
  movingS: number
  group: 'ride' | 'run' | 'swim' | 'other'
  avgHr: number | null
  /** Average (or normalized) watts, rides only. */
  watts?: number | null
  /** intervals.icu's time in zones, when it sent them. */
  icuZones?: IcuZones | null
}

/** Reads intervals.icu's zone times back from storage, or null when they don't make sense. */
export function readIcuZones(v: unknown): IcuZones | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { s?: unknown; bpm?: unknown }
  const nums = (a: unknown, lo: number, hi: number): number[] | null =>
    Array.isArray(a) && a.length >= 1 && a.length <= 12 && a.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi) ? (a as number[]) : null
  const s = nums(o.s, 0, 7 * 86_400)
  const bpm = nums(o.bpm, 30, 260)
  if (!s || !bpm || s.length > bpm.length + 1) return null
  for (let i = 1; i < bpm.length; i++) if ((bpm[i] ?? 0) < (bpm[i - 1] ?? 0)) return null
  return { s, bpm }
}

/**
 * A workout with its seconds at each heart rate (a Garmin activity's samples, core/sport/garmin-detail.ts): every one
 * in the rider's zone for it. The samples count timer time, which a stop at a light can make longer than the moving
 * time the database pays against, so they're scaled down to it; time the strap missed pays at the average's zone, or
 * Zone 2.
 */
export function earnedOfHrHist(h: HrHist, w: Pick<SummaryWorkout, 'movingS' | 'avgHr'>, opts: EarnZones): Earned {
  const total = Math.max(0, Math.round(w.movingS))
  const zoneS = hrHistZones(h, (bpm) => hrZoneOf(bpm, opts.bottoms), ZONE_COUNT)
  const held = hrHistSeconds(h)
  if (held > total && held > 0) for (let i = 0; i < zoneS.length; i++) zoneS[i] = Math.floor(((zoneS[i] ?? 0) * total) / held)
  const rest = total - zoneS.reduce((a, b) => a + b, 0)
  if (rest > 0) {
    const z = w.avgHr && w.avgHr > 0 ? hrZoneOf(w.avgHr, opts.bottoms) : Z2
    zoneS[z] = (zoneS[z] ?? 0) + rest
  }
  return { zoneS, basis: 'hr' }
}

/** Any other workout's seconds in each zone. */
export function earnedOfSummary(w: SummaryWorkout, opts: EarnZones): Earned {
  const zoneS = noZoneSeconds()
  const total = Math.max(0, Math.round(w.movingS))
  const icu = w.icuZones
  if (icu && icu.s.reduce((a, b) => a + b, 0) > 0) {
    // each of intervals.icu's zones lands in the rider's zone its middle falls in
    let given = 0
    for (let i = 0; i < icu.s.length; i++) {
      const top = icu.bpm[Math.min(i, icu.bpm.length - 1)] ?? 0
      const bottom = i === 0 ? top * 0.75 : (icu.bpm[i - 1] ?? top)
      const z = i >= icu.bpm.length ? ZONE_COUNT - 1 : hrZoneOf((bottom + top) / 2, opts.bottoms)
      const secs = Math.min(icu.s[i] ?? 0, total - given)
      if (secs <= 0) continue
      zoneS[z] = (zoneS[z] ?? 0) + secs
      given += secs
    }
    // time intervals.icu had no heart rate for pays at the average's zone, or Zone 2
    const rest = total - given
    if (rest > 0) {
      const z = w.avgHr && w.avgHr > 0 ? hrZoneOf(w.avgHr, opts.bottoms) : Z2
      zoneS[z] = (zoneS[z] ?? 0) + rest
    }
    return { zoneS, basis: 'zones' }
  }
  if (w.avgHr && w.avgHr > 0) {
    zoneS[hrZoneOf(w.avgHr, opts.bottoms)] = total
    return { zoneS, basis: 'average' }
  }
  if (w.group === 'ride' && w.watts && w.watts > 0 && opts.ftpW && opts.ftpW > 0) {
    zoneS[powerZoneOf(w.watts, opts.ftpW)] = total
    return { zoneS, basis: 'avg-power' }
  }
  zoneS[Z2] = total
  return { zoneS, basis: 'z2' }
}

/** The ride card's words for how a workout's zones were found. */
export const BASIS_WORDS: Record<EarnBasis, string> = {
  hr: 'By heart rate',
  power: 'By power',
  mixed: 'By heart rate, power where it dropped out',
  zones: 'By heart-rate zones from intervals.icu',
  average: 'From the average heart rate',
  'avg-power': 'From the average power',
  z2: 'At the Zone 2 rate (no heart rate or power)',
}
