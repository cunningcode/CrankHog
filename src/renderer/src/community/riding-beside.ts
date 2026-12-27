// Who's riding beside the friend being watched (Ride with friends, on the Watch page): while the page is watching, asks
// the database every BESIDE_EVERY_MS which of this rider's friends are out with them (`riding_beside`: friends of both,
// by name only, never their watts), and reads each one's avatar card once, so the Pixel Road and the 3D view draw them
// beside the rider in their own looks, as the rider's own road does.
import { useEffect } from 'react'
import { createStore, useStore } from 'zustand'
import { FRESH_MS, keepOrder, type LiveFriend } from '@core/community/ride-with-friends'
import type { Look } from '@core/wardrobe'
import { windowShown } from '../stores/window-shown'
import { friendLook } from '../wardrobe/friend-look'
import { community } from './client'

/** How often the Watch page asks who's beside the rider, ms. */
export const BESIDE_EVERY_MS = 5_000
/** An answer older than this no longer counts: they may have stopped. */
const STALE_MS = FRESH_MS + BESIDE_EVERY_MS

export interface RidingBesideState {
  /** The rider being watched these are beside. */
  rider: string | null
  /** In the order they keep on the road. */
  friends: LiveFriend[]
  /** Each one's look, once their avatar card is in: they're drawn only then. */
  looks: Readonly<Record<string, Look>>
}

const NOBODY: RidingBesideState = { rider: null, friends: [], looks: {} }

export const ridingBesideStore = createStore<RidingBesideState>(() => NOBODY)

export function useRidingBeside<T>(selector: (s: RidingBesideState) => T): T {
  return useStore(ridingBesideStore, selector)
}

/** Asks who's beside `rider` until the function it returns is called. */
export function followRidingBeside(rider: string): () => void {
  let live = true
  let busy = false
  let heardAt = 0
  const asked = new Set<string>()
  ridingBesideStore.setState({ ...NOBODY, rider }, true)

  const readLook = (id: string) => {
    if (asked.has(id)) return
    asked.add(id)
    const keep = (look: Look) => {
      if (live) ridingBesideStore.setState((s) => ({ looks: { ...s.looks, [id]: look } }))
    }
    community
      .riderAvatar(id)
      .then((card) => keep(friendLook(card)))
      .catch(() => keep(friendLook(null)))
  }

  const ask = async () => {
    const now = Date.now()
    if (heardAt > 0 && now - heardAt > STALE_MS && ridingBesideStore.getState().friends.length > 0) ridingBesideStore.setState({ friends: [] })
    if (busy || !windowShown() || document.hidden) return
    busy = true
    try {
      const out = await community.ridingBeside(rider)
      if (!live) return
      heardAt = Date.now()
      const prev = ridingBesideStore.getState().friends
      const friends = keepOrder(
        prev.map((f) => f.userId),
        out.map((f) => ({ ...f, watts: null, paused: false, at: heardAt })),
      )
      // set only when someone came, went or changed their name, so the page doesn't redraw for nothing
      if (friends.length !== prev.length || friends.some((f, i) => f.userId !== prev[i]!.userId || f.name !== prev[i]!.name)) ridingBesideStore.setState({ friends })
      for (const f of friends) readLook(f.userId)
    } catch {
      // offline, or a database that doesn't know riding_beside yet: the ride goes on with nobody beside them
    } finally {
      busy = false
    }
  }
  const go = () => void ask()
  go()
  const timer = setInterval(go, BESIDE_EVERY_MS)
  document.addEventListener('visibilitychange', go)
  return () => {
    live = false
    clearInterval(timer)
    document.removeEventListener('visibilitychange', go)
    if (ridingBesideStore.getState().rider === rider) ridingBesideStore.setState(NOBODY, true)
  }
}

/** Follows who's beside `rider` while `on` (the Watch page, in their room). */
export function useFollowRidingBeside(rider: string, on: boolean): void {
  useEffect(() => (on ? followRidingBeside(rider) : undefined), [rider, on])
}
