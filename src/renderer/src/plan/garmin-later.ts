// Changes to Garmin Connect that couldn't be made at the time (offline, Garmin busy or refusing): a workout to take out
// of it, a session to send again. Each is a kv record of its own (synced), keyed by what it's about, so two devices
// adding to them at once never drop one another's, and the same one added on two devices is one record. Tried again
// by plan/garmin-push.ts (runGarminSends) after a wait that doubles, and given up after a few tries or two weeks, so a
// refusal that never ends isn't asked again by every device every half hour. Cleared when the rider is found not
// connected (dropGarminActivities) and when another account signs in on the device (forgetGarminHere).
import { db, type CrankHogDb } from '../db/db'

/** `garmin.workouts.removeLater.<Garmin workout id>`: a Garmin workout to take out. */
export const REMOVE_LATER_PREFIX = 'garmin.workouts.removeLater.'
/** `garmin.workouts.sendLater.<calendar entry id>`: a session to send again. */
export const SEND_LATER_PREFIX = 'garmin.workouts.sendLater.'

interface Tries {
  /** When it was first put on the list. */
  at: number
  tries: number
  /** When it was last tried (0: not yet). */
  lastAt: number
}
export interface RemoveLater extends Tries {
  workoutId: number
}
export interface SendLater extends Tries {
  entryId: string
  /** The day's entries it went with as one multisport (two sports or more), to go together again. */
  together?: string[]
}

export const LATER_MOST_TRIES = 8
export const LATER_MOST_AGE_MS = 14 * 86_400_000
const FIRST_WAIT_MS = 30 * 60_000
const MOST_WAIT_MS = 24 * 3_600_000

/** Whether to try one now, wait, or give it up. */
export function laterDue(t: Tries, now: number): 'try' | 'wait' | 'drop' {
  if (t.tries >= LATER_MOST_TRIES || now - t.at > LATER_MOST_AGE_MS) return 'drop'
  if (t.tries > 0 && now - t.lastAt < Math.min(FIRST_WAIT_MS * 2 ** (t.tries - 1), MOST_WAIT_MS)) return 'wait'
  return 'try'
}

/** Puts one on the list; one already there keeps its tries and age. */
export async function addLater<T extends RemoveLater | SendLater>(prefix: string, id: string, what: Omit<T, keyof Tries>, now = Date.now()): Promise<void> {
  const key = `${prefix}${id}`
  const had = (await db().kv.get(key))?.value as T | undefined
  await db().kv.put({ key, value: had ? { ...had, ...what } : { ...what, at: now, tries: 0, lastAt: 0 } })
}

export async function listLater<T extends RemoveLater | SendLater>(prefix: string): Promise<{ key: string; item: T }[]> {
  return (await db().kv.where('key').startsWith(prefix).toArray()).map((r) => ({ key: r.key, item: r.value as T }))
}

/** One more failed try. */
export async function triedLater(key: string, item: Tries, now = Date.now()): Promise<void> {
  await db().kv.put({ key, value: { ...item, tries: item.tries + 1, lastAt: now } })
}

/** `garmin.library.<workout id>`: a library workout sent to Garmin Connect (plan/garmin-library.ts). */
export const LIBRARY_SENT_PREFIX = 'garmin.library.'

/**
 * Both lists go, and what library workouts were sent: nothing more can be done in a Garmin Connect CrankHog is no
 * longer connected to, and the server forgets its copies' ids then too.
 */
export async function clearLater(d: CrankHogDb = db()): Promise<void> {
  await d.kv.where('key').startsWithAnyOf([REMOVE_LATER_PREFIX, SEND_LATER_PREFIX, LIBRARY_SENT_PREFIX]).delete()
}
