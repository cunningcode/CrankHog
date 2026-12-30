// The numbers on a run's, swim's or other session's feed card, in the order its sport puts them (Strava's way): distance
// and pace first for a run or swim, time first for the rest.
import { formatSportDistance } from '../sport/format'
import { paceText } from '../sport/garmin-view'
import { formatElevation, type SpeedSystem, type UnitSystem } from '../units'
import type { SportShare } from './garmin-share'

/** "1h 44m", "38m". */
function duration(s: number): string {
  const m = Math.round(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

/** Its numbers, in the order its sport puts them: distance and pace first for a run or swim, time first for the rest. */
export function sportStats(s: Pick<SportShare, 'sport' | 'movingS' | 'distanceM' | 'climbM'>, units: UnitSystem, speed: SpeedSystem): { label: string; value: string }[] {
  const time = { label: 'Time', value: duration(s.movingS) }
  if (!(s.distanceM > 0)) return [time]
  const distance = { label: 'Distance', value: formatSportDistance(s.distanceM, s.sport, units) }
  const climb = s.climbM && s.climbM >= 1 && s.sport !== 'swim' ? [{ label: 'Climb', value: formatElevation(s.climbM, units) }] : []
  if (s.sport === 'other') return [time, distance, ...climb]
  const pace = paceText(s.movingS > 0 ? s.distanceM / s.movingS : null, s.sport, units, speed)
  return [distance, ...(pace ? [{ label: 'Pace', value: pace }] : []), time, ...climb]
}
