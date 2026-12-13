import { dateKeyToMs } from '@core/workout/schedule'
import type { HealthDay } from '@core/health/readiness'

/**
 * One trend's points from the days Garmin sent: [seconds, value], only for days it measured. Missing is not zero: a
 * day the watch wasn't worn comes as 0 for resting heart rate, HRV, the sleep score, Body Battery, stress or steps,
 * and is left out rather than plotted as a reading.
 */
export function trendPoints(days: readonly HealthDay[], value: (d: HealthDay) => number | null | undefined): (readonly [number, number])[] {
  return days
    .map((d) => [dateKeyToMs(d.day) / 1000, value(d)] as const)
    .filter((p): p is readonly [number, number] => typeof p[1] === 'number' && Number.isFinite(p[1]) && p[1] > 0)
}
