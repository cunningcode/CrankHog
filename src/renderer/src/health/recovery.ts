// Today's readiness from whichever the rider wore last night: WHOOP when it has
// this morning's numbers, else Garmin. Each is read against its own week, never
// the two mixed (they measure HRV and sleep differently).
import { readiness, type HealthDay, type HealthSource, type Readiness } from '@core/health/readiness'
import { dateKey } from '@core/workout/schedule'
import { garminHealthDays } from './garmin-health'
import { whoopHealthDays } from './whoop-health'

export interface TodaysReadiness {
  readiness: Readiness
  days: HealthDay[]
  source: HealthSource
}

/** Today's readiness, or null when neither has anything from last night. */
export async function todaysReadiness(now = Date.now()): Promise<TodaysReadiness | null> {
  for (const [source, read] of [['whoop', whoopHealthDays], ['garmin', garminHealthDays]] as const) {
    const days = await read(now)
    const r = readiness(days, dateKey(now))
    if (r) return { readiness: r, days, source }
  }
  return null
}
