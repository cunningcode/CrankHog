// Finding riders by name (supabase/migrations/*_rider_search.sql), as Strava
// does: anyone who lets themselves be found (Settings → Community, on by
// default), and anyone the rider already knows. What to send, what each result
// says under the name, and what to say once one is asked.
import { askedWords, type AddFriendResult } from './crewmates'

/** Where a rider found by name stands with this one. */
export type RiderRelation = 'friend' | 'incoming' | 'outgoing' | 'none'

const RELATIONS: readonly RiderRelation[] = ['friend', 'incoming', 'outgoing', 'none']

/** search_riders()'s relation, anything unknown taken as none. */
export const readRelation = (v: unknown): RiderRelation => (RELATIONS.includes(v as RiderRelation) ? (v as RiderRelation) : 'none')

/** The fewest letters a search needs (the database agrees, and counts only searches it runs). */
export const SEARCH_MIN_LETTERS = 2
/** The longest search sent, as the IPC contract allows. */
export const SEARCH_MAX = 60
/** How long typing has to stop before a search goes. */
export const SEARCH_WAIT_MS = 350

/** The search as sent, spaces tidied, or null when it's too short to send. */
export function searchQuery(typed: string): string | null {
  const q = typed.trim().replace(/\s+/g, ' ').slice(0, SEARCH_MAX).trim()
  return q.replace(/\s/g, '').length >= SEARCH_MIN_LETTERS ? q : null
}

/** The line under a found rider's name: where things stand, or what they share with this rider. */
export function foundNote(r: { relation: RiderRelation; friendsInCommon: number; sharesCrew: boolean }): string | null {
  if (r.relation === 'friend') return 'Friends'
  if (r.relation === 'incoming') return 'Asked you'
  if (r.relation === 'outgoing') return 'You asked'
  const parts: string[] = []
  if (r.sharesCrew) parts.push('In a crew with you')
  if (r.friendsInCommon > 0) parts.push(r.friendsInCommon === 1 ? '1 friend in common' : `${r.friendsInCommon} friends in common`)
  return parts.length > 0 ? parts.join(' · ') : null
}

/** Where things stand once an ask comes back: unchanged unless it went through. */
export function relationAfter(was: RiderRelation, r: AddFriendResult): RiderRelation {
  if (r === 'requested' || r === 'pending') return 'outgoing'
  if (r === 'accepted' || r === 'already') return 'friend'
  return was
}

/** What to say after asking a rider found by name. */
export function askedFoundWords(name: string, r: AddFriendResult): string {
  // a crew-mate's words would blame the crew
  if (r === 'not_found') return `Couldn’t ask ${name}: they can’t be found by name any more.`
  return askedWords([{ name, result: r }])
}
