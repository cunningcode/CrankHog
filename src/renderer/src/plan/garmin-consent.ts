// What the rider allows done with their Garmin data, which they can take back at any time and which must then stay
// taken back (Garmin's agreement §15.10). Each choice is a kv row, a synced record of its own, so a device that slept
// through the change can't put the old answer back, as one rider settings record can (docs/CLOUD.md, "Settings an
// older version drops"). Off until the rider turns it on.
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Settings → Coach → Let my coach see Garmin data: the coach chat and the plans it drafts get Garmin data. */
export const GARMIN_COACH_KEY = 'garmin.consent.coach'

/**
 * Settings → Connections → Garmin Connect → Send my week: the coming week's sessions go to Garmin without pressing Send
 * (Garmin's agreement §4.5: sending is the rider's say-so).
 */
export const GARMIN_AUTOSEND_KEY = 'garmin.consent.autoSend'

/**
 * Settings → Athlete & FTP → Use my weight from Garmin Connect: each new Garmin weigh-in becomes the rider's weight
 * (health/garmin-health.ts `followGarminWeight`), which then reaches the coach, Claude, crew race lines and friends.
 */
export const GARMIN_WEIGHT_KEY = 'garmin.consent.weight'

/**
 * Settings → Athlete & FTP → Use my heart rate from Garmin Connect: Garmin's resting heart rate becomes the rider's,
 * and a higher max heart rate on a Garmin activity raises theirs (health/garmin-health.ts `followGarminHeartRate`),
 * which then reach heart-rate zones, the coach, Claude and crew race lines. A switch of its own (Ray's call).
 */
export const GARMIN_HEART_KEY = 'garmin.consent.heartRate'

export type GarminConsentKey = typeof GARMIN_COACH_KEY | typeof GARMIN_AUTOSEND_KEY | typeof GARMIN_WEIGHT_KEY | typeof GARMIN_HEART_KEY

/** Whether the rider allows it now. Never throws: no answer, or a database that can't be read, is no. */
export async function garminConsent(key: GarminConsentKey): Promise<boolean> {
  try {
    return (await db().kv.get(key))?.value === true
  } catch {
    return false
  }
}

export async function setGarminConsent(key: GarminConsentKey, on: boolean): Promise<void> {
  await db().kv.put({ key, value: on })
}

/** The choice as it is now, for a switch: false until read. */
export function useGarminConsent(key: GarminConsentKey): boolean {
  return useLiveQuery(() => garminConsent(key), [key]) ?? false
}
