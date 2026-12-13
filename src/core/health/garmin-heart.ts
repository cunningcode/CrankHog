// Heart-rate numbers for the athlete profile from Garmin Connect, for Settings → Athlete & FTP → Use my heart rate
// from Garmin Connect (renderer/src/health/garmin-health.ts `followGarminHeartRate` applies them). Pure, so the rules
// are tested here. Garmin's API shares a resting heart rate a day (its daily summaries) and each activity's highest
// heart rate, never the rider's threshold heart rate (its user metrics hold only VO2 max and fitness age) nor the max
// heart rate set on their watch, so threshold HR is never filled and max HR only ever goes up.
import type { HealthDay } from './readiness'

/** Resting HR is the middle of the newest this many days Garmin measured it… */
export const REST_DAYS = 7
/** …and needs at least this many of them, so one night is never the figure. */
export const REST_MIN_DAYS = 5
/** How far off the rider's resting HR the figure must be before it moves (bpm): a day's wobble isn't a change. */
export const REST_MOVE_BPM = 2
/** How far back Garmin activities count towards max HR (days). */
export const MAX_HR_DAYS = 90
/** A peak more than this over the next-highest activity's in the window is a strap's or wrist's spike (bpm). */
export const MAX_HR_SPIKE_BPM = 10

/** The numbers the Body & heart fields take (AthleteSection's DraftNumber), so Garmin never writes one the rider couldn't type. */
const REST_RANGE = [30, 100] as const
const MAX_RANGE = [120, 220] as const

const DAY_MS = 86_400_000

/** Resting HR as Garmin Connect has had it lately: the middle figure and the newest day counted. */
export interface SteadyRest {
  /** The newest day counted, 'YYYY-MM-DD'. */
  day: string
  bpm: number
  /** How many days it's the middle of. */
  days: number
}

const inRange = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/**
 * The median of the newest `REST_DAYS` days Garmin measured a resting heart rate (a zero is a day the watch wasn't
 * worn, left out like anything out of range), rounded; null with fewer than `REST_MIN_DAYS`.
 */
export function steadyRestingHr(days: readonly HealthDay[]): SteadyRest | null {
  const measured = days
    .filter((d) => inRange(d.restingHr, REST_RANGE))
    .sort((a, b) => (a.day < b.day ? 1 : -1))
    .slice(0, REST_DAYS)
  if (measured.length < REST_MIN_DAYS) return null
  const bpm = measured.map((d) => d.restingHr as number).sort((a, b) => a - b)
  const mid = bpm.length >> 1
  const median = bpm.length % 2 ? bpm[mid]! : (bpm[mid - 1]! + bpm[mid]!) / 2
  return { day: measured[0]!.day, bpm: Math.round(median), days: measured.length }
}

/** What max HR is read from: a Garmin activity row (OtherActivity, source 'garmin'). */
export interface HrActivity {
  id: string
  startedAt: number
  maxHr?: number | null
}

/**
 * The Garmin activities of the last `MAX_HR_DAYS` days whose highest heart rate counts as a real max, highest first.
 * Over 220 bpm is never believed; then, from the top, a peak more than `MAX_HR_SPIKE_BPM` over the next-highest is a
 * spike and goes, until the highest left has another activity within that of it. With fewer than two left (the only
 * activity there is can't be told from a spike), none; and none under 120, which the Max HR field doesn't take.
 */
export function maxHrPeaks<T extends HrActivity>(acts: readonly T[], now: number): (T & { maxHr: number })[] {
  const seen = acts
    .filter((a): a is T & { maxHr: number } => a.startedAt <= now && a.startedAt > now - MAX_HR_DAYS * DAY_MS && typeof a.maxHr === 'number' && Number.isFinite(a.maxHr) && a.maxHr > 0 && a.maxHr <= MAX_RANGE[1])
    .sort((a, b) => b.maxHr - a.maxHr || b.startedAt - a.startedAt)
  while (seen.length >= 2 && seen[0]!.maxHr - seen[1]!.maxHr > MAX_HR_SPIKE_BPM) seen.shift()
  if (seen.length < 2) return []
  return seen.filter((a) => inRange(a.maxHr, MAX_RANGE))
}
