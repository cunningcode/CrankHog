// What the rider allows done with their Garmin data, which they can take back at any time and which must then stay
// taken back (Garmin's agreement §15.10). Each choice is a kv row, a synced record of its own, so a device that slept
// through the change can't put the old answer back, as one rider settings record can (docs/CLOUD.md, "Settings an
// older version drops"). Off until the rider turns it on, but for Use my heart rate, which starts on (STARTS_ON).
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Settings → Coach → Let my coach see Garmin data: the coach chat and the plans it drafts get Garmin data. */
export const GARMIN_COACH_KEY = 'garmin.consent.coach'

/** What saying yes to it covers, in full: under the switch, and in the coach chat's question (features/ai/ShareHealthCard.tsx). */
export const GARMIN_COACH_TERMS =
  'Summaries of your activities from Garmin Connect (sport, date, time, distance, heart rate, power, load and device) and of your daily numbers (sleep with its stages, naps, bedtime and wake time, and your pulse ox, breathing and breathing variations overnight; HRV; resting heart rate and the day’s lowest and highest; stress, its highest and the time at each level; Body Battery, its level on waking and the day’s highest and lowest; steps, distance, floors, intensity minutes, time active, calories burned and your goals; VO2 max and fitness age; Health Snapshot averages; pulse ox, breathing and skin temperature; weigh-ins and body composition; blood pressure; and the food and water totals you log) go to your AI provider when you chat with the coach and when it drafts a plan, so it can answer about them and plan around them. Debriefs, the fitness overview, ride lines and anything friends or your crew see never get them, and nor do Claude Desktop and Claude Code. Off, they’re left out of everything the AI gets. Garmin data is never used to train AI.'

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
 * and their Garmin's own heart-rate zones become theirs (health/garmin-zones.ts); these then reach heart-rate zones and
 * crew race lines, and the coach only with GARMIN_COACH_KEY. A switch of its own, on until the rider turns it off
 * (Ray's call, December 2026): no answer kept is on, a kept `false` is their no, and stays one.
 */
export const GARMIN_HEART_KEY = 'garmin.consent.heartRate'

export type GarminConsentKey = typeof GARMIN_COACH_KEY | typeof GARMIN_AUTOSEND_KEY | typeof GARMIN_WEIGHT_KEY | typeof GARMIN_HEART_KEY

/** The switches that are on until the rider says otherwise. */
const STARTS_ON: ReadonlySet<GarminConsentKey> = new Set([GARMIN_HEART_KEY])

/** Whether the rider allows it now. Never throws: no answer is where the switch starts, a database that can't be read is no. */
export async function garminConsent(key: GarminConsentKey): Promise<boolean> {
  try {
    const kept = await db().kv.get(key)
    return kept ? kept.value === true : STARTS_ON.has(key)
  } catch {
    return false
  }
}

/** Whether the rider has ever answered: on or off, by the switch or by Home's note. */
export async function garminConsentAnswered(key: GarminConsentKey): Promise<boolean> {
  return (await db().kv.get(key)) !== undefined
}

export async function setGarminConsent(key: GarminConsentKey, on: boolean): Promise<void> {
  await db().kv.put({ key, value: on })
}

/** The choice as it is now, for a switch: false until read. */
export function useGarminConsent(key: GarminConsentKey): boolean {
  return useLiveQuery(() => garminConsent(key), [key]) ?? false
}
