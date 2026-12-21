// What the rider allows done with their WHOOP data: a kv row, a synced record of its own, as Garmin's choices are
// (plan/garmin-consent.ts). Off until the rider turns it on.
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Settings → Connections → WHOOP → Let my coach see WHOOP data: the coach chat, and Claude if it's connected. */
export const WHOOP_COACH_KEY = 'whoop.consent.coach'

export type WhoopConsentKey = typeof WHOOP_COACH_KEY

/** Whether the rider allows it now. Never throws: no answer, or a database that can't be read, is no. */
export async function whoopConsent(key: WhoopConsentKey): Promise<boolean> {
  try {
    return (await db().kv.get(key))?.value === true
  } catch {
    return false
  }
}

export async function setWhoopConsent(key: WhoopConsentKey, on: boolean): Promise<void> {
  await db().kv.put({ key, value: on })
}

/** The choice as it is now, for a switch: false until read. */
export function useWhoopConsent(key: WhoopConsentKey): boolean {
  return useLiveQuery(() => whoopConsent(key), [key]) ?? false
}
