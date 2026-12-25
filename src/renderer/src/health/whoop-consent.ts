// What the rider allows done with their WHOOP data: a kv row, a synced record of its own, as Garmin's choices are
// (plan/garmin-consent.ts). Off until the rider turns it on.
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Settings → Connections → WHOOP → Let my coach see WHOOP data: the coach chat, and Claude if it's connected. */
export const WHOOP_COACH_KEY = 'whoop.consent.coach'

/** What saying yes to it covers, in full: under the switch, and in the coach chat's question (features/ai/ShareHealthCard.tsx). */
export const WHOOP_COACH_TERMS =
  'Your last few weeks of WHOOP’s numbers (recovery, sleep and its stages, HRV, resting heart rate, blood oxygen, breathing and strain), and heart-rate zones worked out from your WHOOP’s max, go to your AI provider when you chat with the coach, so it can plan around your recovery, and to Claude if you’ve connected it in Settings → Connections. Drafts of a whole plan, debriefs, ride lines and anything friends or your crew see never get them. Off, they’re left out of everything the AI gets.'

export type WhoopConsentKey = typeof WHOOP_COACH_KEY

/** Whether the rider allows it now. Never throws: no answer, or a database that can't be read, is no. */
export async function whoopConsent(key: WhoopConsentKey): Promise<boolean> {
  try {
    return (await db().kv.get(key))?.value === true
  } catch {
    return false
  }
}

/** Whether the rider has ever answered, on or off. */
export async function whoopConsentAnswered(key: WhoopConsentKey): Promise<boolean> {
  return (await db().kv.get(key)) !== undefined
}

export async function setWhoopConsent(key: WhoopConsentKey, on: boolean): Promise<void> {
  await db().kv.put({ key, value: on })
}

/** The choice as it is now, for a switch: false until read. */
export function useWhoopConsent(key: WhoopConsentKey): boolean {
  return useLiveQuery(() => whoopConsent(key), [key]) ?? false
}
