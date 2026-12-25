// What stands between the coach and the rider's sleep and recovery. Garmin's agreement (§15.10) wants the rider's
// explicit consent before an AI gets their data, and WHOOP's API terms (§4.2) their opt-in, so neither switch starts
// on: the coach chat asks once instead, and the coach is told what's missing and where to put it right.
import type { HealthSource } from '@core/health/readiness'
import { GARMIN_COACH_KEY, garminConsent, garminConsentAnswered } from '../plan/garmin-consent'
import { bridge } from '../platform/bridge'
import { garminHealthDays } from './garmin-health'
import { WHOOP_COACH_KEY, whoopConsent, whoopConsentAnswered } from './whoop-consent'
import { whoopHealthDays } from './whoop-health'

/**
 * Whose data to ask the rider about: a source with nights here that they've never answered for (a no stays a no), or
 * null. One at a time, WHOOP first, as the coach reads it first. Never throws.
 */
export async function healthToAskAbout(now = Date.now()): Promise<HealthSource | null> {
  try {
    if (!(await whoopConsentAnswered(WHOOP_COACH_KEY)) && (await whoopHealthDays(now)).length > 0) return 'whoop'
    if (!(await garminConsentAnswered(GARMIN_COACH_KEY)) && (await garminHealthDays(now)).length > 0) return 'garmin'
  } catch {
    // a database that can't be read asks nothing
  }
  return null
}

type Status = { connected: boolean; permissions?: string[] }

/** The connection as the rider's account has it, or null when it can't say (signed out, offline). */
async function statusOf(source: HealthSource): Promise<Status | null> {
  try {
    const r = await bridge().invoke(source, { op: 'status' })
    return r.ok ? (r.data as Status) : null
  } catch {
    return null
  }
}

/** Why the coach has no sleep or recovery and where the rider puts it right, in words for the coach: only the connection and the switch, never a number. */
export async function healthMissing(now = Date.now()): Promise<string> {
  const [whoop, garmin, whoopOn, garminOn] = await Promise.all([statusOf('whoop'), statusOf('garmin'), whoopConsent(WHOOP_COACH_KEY), garminConsent(GARMIN_COACH_KEY)])
  const why: string[] = []
  if (whoop?.connected)
    why.push(whoopOn ? 'WHOOP is connected but has no nights from the last three weeks.' : 'WHOOP is connected, but the rider hasn’t let you see it: Settings → Connections → WHOOP → Let my coach see WHOOP data.')
  if (garmin?.connected) {
    if (!garmin.permissions?.includes('HEALTH_EXPORT')) why.push('Garmin Connect is connected but isn’t sharing health data: the rider turns on Health for CrankHog in Garmin Connect, under Connected apps.')
    else if (!garminOn) why.push('Garmin Connect is connected, but the rider hasn’t let you see it: Settings → Coach → Let my coach see Garmin data.')
    else if ((await garminHealthDays(now)).length === 0) why.push('Garmin Connect is connected but has no nights from the last three weeks.')
    else why.push('Garmin Connect’s nights couldn’t be read just now: the rider can ask again in a moment.')
  }
  if (why.length > 0) return why.join(' ')
  if (!whoop || !garmin) return 'CrankHog couldn’t check for a Garmin or WHOOP just now. Sleep, HRV and recovery come from Garmin Connect or WHOOP, connected in Settings → Connections with a CrankHog account.'
  return 'No Garmin or WHOOP is connected. Sleep, HRV and recovery come from either one: Settings → Connections.'
}
