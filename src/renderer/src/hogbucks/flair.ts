// Flair from the shop's profile shelf, as the page shows it (core/hogbucks/flair.ts): every friend's from friends_now
// (read with the friends list and every minute while their faces are up), crew-mates' from crew_avatars as a crew
// page loads them, a waver's with their wave, and the rider's own from hogbucks_my_flair. All of it is what the
// database worked out from what each rider owns now, so a gold name goes when its time does.
import { createStore, useStore } from 'zustand'
import type { Emote } from '@core/avatar/animate'
import { NO_FLAIR, type Flair } from '@core/hogbucks/flair'
import { communityStore, useCommunity } from '../community/runtime'
import { hogbucksCloud } from './client'
import { hogbucksStore, useHogbucks } from './store'

/** Crew-mates' flair (and wavers'), by user id: whoever isn't a friend too. */
const seen = createStore<Record<string, Flair>>(() => ({}))

/** Flair seen with a crew's avatars or a wave. */
export function noteFlair(rows: readonly { userId: string; flair?: Flair }[]): void {
  const next = { ...seen.getState() }
  let changed = false
  for (const r of rows) {
    const f = r.flair ?? NO_FLAIR
    if (next[r.userId] !== f) {
      next[r.userId] = f
      changed = true
    }
  }
  if (changed) seen.setState(next, true)
}

/** A rider's flair: their own, a friend's, or a crew-mate's; none for anyone else (or signed out). */
export function useFlair(userId: string | null | undefined): Flair {
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const mine = useHogbucks((s) => s.flair)
  const friend = useCommunity((s) => (userId ? s.now.find((n) => n.userId === userId)?.flair : undefined))
  const other = useStore(seen, (s) => (userId ? s[userId] : undefined))
  if (!userId) return NO_FLAIR
  if (userId === me) return mine
  return friend ?? other ?? NO_FLAIR
}

/** Wears a title, a frame or a wave style the rider owns, or takes it off (null). Throws the database's words. */
export async function wearFlair(slot: 'title' | 'frame' | 'wave', item: string | null): Promise<void> {
  const flair = await hogbucksCloud.wear(slot, item)
  hogbucksStore.setState({ flair })
}

/** A rider's flair now, outside React (a banner's wave): as useFlair. */
export function flairNow(userId: string): Flair {
  const c = communityStore.getState()
  if (userId === c.profile?.userId) return hogbucksStore.getState().flair
  return c.now.find((n) => n.userId === userId)?.flair ?? seen.getState()[userId] ?? NO_FLAIR
}

/** The wave style a rider waves in (a friend being watched, or the rider), as the database has it; null for the plain wave. */
export const waveStyleOf = (userId: string | null): Emote | null => (userId ? flairNow(userId).wave : null)
