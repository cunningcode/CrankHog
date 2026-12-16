// Ride with friends (core/community/ride-with-friends.ts): while a ride records, every BEAT_MS this device says the
// rider is out (their watts as Settings → Community allows, `wattsShared`) and hears which friends are out too; the
// Pixel Road and the 3D view draw them beside the rider in their own looks, from their avatar cards, read once a ride
// (features/pixel-road/use-pixel-loop.ts, FriendTags.tsx, features/journeys/TileMap.tsx), and the ride screen lists
// them (features/ride/RidingWithFriends.tsx). Each ride has a switch, on unless the rider turns it off: in the line
// before it starts, and by the list while it goes on. A ride's end turns it on again for the next one. A ride paused
// for RIDING_IDLE_MS stops going out until it rolls again, as "Riding now" does.
import { createStore, useStore } from 'zustand'
import { agreedToTerms } from '@core/community/safety'
import { BEAT_MS, FRESH_MS, beatWatts, keepOrder, ridesWithFriends, wattsShared, type LiveFriend } from '@core/community/ride-with-friends'
import type { Look } from '@core/wardrobe'
import { friendLook } from '../wardrobe/friend-look'
import { cloudStore } from '../cloud/runtime'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { community } from './client'

export interface RideWithFriendsState {
  /** This ride's box (or the next ride's, between rides): ticked unless the rider unticks it. */
  withFriends: boolean
  /** Whether this ride is out to friends now (the box, the switches, signed in, a ride recording). */
  out: boolean
  /** The ride the friends below were heard on. */
  rideId: string | null
  /** Friends out riding now, in the order they keep on the road. */
  friends: LiveFriend[]
  /** When the database last answered a beat, ms: friends heard longer ago than FRESH_MS are never drawn. */
  heardAt: number
  /** Each friend's look, from their avatar card, once it's in: a friend is drawn only then. */
  looks: Readonly<Record<string, Look>>
}

export const rideWithFriendsStore = createStore<RideWithFriendsState>(() => ({ withFriends: true, out: false, rideId: null, friends: [], heardAt: 0, looks: {} }))

export function useRideWithFriends<T>(selector: (s: RideWithFriendsState) => T): T {
  return useStore(rideWithFriendsStore, selector)
}

/** Ticks or unticks this ride's box (or the next ride's). */
export function setWithFriends(on: boolean): void {
  if (rideWithFriendsStore.getState().withFriends !== on) rideWithFriendsStore.setState({ withFriends: on })
  wake?.()
}

/**
 * The friends out with this ride, for code outside React (the Pixel Road's and the 3D view's frame loops): none once
 * the database hasn't answered for FRESH_MS, so a call that hangs never holds friends' watts still.
 */
export function friendsOutWith(rideId: string | null, now = Date.now()): readonly LiveFriend[] {
  const s = rideWithFriendsStore.getState()
  return s.out && rideId !== null && s.rideId === rideId && now - s.heardAt <= FRESH_MS ? s.friends : NONE
}

/** A friend's look, once their avatar card is in (null until then: they aren't drawn yet). */
export const friendLookOf = (userId: string): Look | null => rideWithFriendsStore.getState().looks[userId] ?? null

const NONE: readonly LiveFriend[] = []

// avatar cards asked for on this ride, so each is read once a ride (an outfit changed since shows on the next)
const asked = new Set<string>()
let askedFor: string | null = null

/** Reads the avatar cards of friends not asked about yet on this ride; one that can't be read rides in the default look. */
function readLooks(rideId: string, friends: readonly LiveFriend[]): void {
  if (askedFor !== rideId) {
    askedFor = rideId
    asked.clear()
    rideWithFriendsStore.setState({ looks: {} })
  }
  for (const f of friends) {
    if (asked.has(f.userId)) continue
    asked.add(f.userId)
    const keep = (look: Look) => {
      if (askedFor !== rideId) return
      rideWithFriendsStore.setState((s) => ({ looks: { ...s.looks, [f.userId]: look } }))
    }
    community
      .riderAvatar(f.userId)
      .then((card) => keep(friendLook(card)))
      .catch(() => keep(friendLook(null)))
  }
}

let wake: (() => void) | null = null

/** How long a beat may take before it counts as unanswered, ms. */
export const BEAT_TIMEOUT_MS = 8_000
/** How long to leave the database alone when it doesn't know `ride_with_friends` yet (a web app ahead of its migration). */
export const NO_FUNCTION_BACK_OFF_MS = 30 * 60_000
const NO_FUNCTION = /PGRST202|could not find the function|ride_with_friends/i

/** `p`, or a rejection once `ms` have gone by without it. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(t)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}

/** Starts beating while rides record (main.tsx); returns the way to stop (for tests). Simulated rides go out only in a development build. */
export function startRideWithFriends(opts: { simulated: boolean }): () => void {
  // one call at a time: a slow beat is never overtaken by the next, nor by "not any more" (a hung one lets go after
  // BEAT_TIMEOUT_MS)
  let busy = false
  // whether the database may still count this rider as out, and when it last took a beat (it counts it FRESH_MS)
  let told = false
  let lastOnAt = 0
  // when the ride stopped rolling (paused, or waiting for its first stroke); null while it rolls or with no ride
  let pausedSince: number | null = null
  // the database doesn't know the function yet: leave it be until then
  let quietUntil = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  const want = (now: number): boolean => {
    const r = rideStore.getState()
    const c = settingsStore.getState().community
    if (!r.active || r.snapshot?.state === 'riding') pausedSince = null
    else pausedSince ??= now
    return (
      r.active &&
      !r.saving &&
      r.snapshot?.state !== 'finished' &&
      ridesWithFriends({
        signedIn: cloudStore.getState().status.signedIn,
        prefs: c.rideWithFriends,
        shareRides: c.shareRides,
        sharingPaused: c.sharingPaused,
        termsAgreed: agreedToTerms(c),
        thisRide: rideWithFriendsStore.getState().withFriends,
        simulated: opts.simulated,
        devBuild: import.meta.env.DEV,
        pausedForMs: pausedSince === null ? 0 : now - pausedSince,
      })
    )
  }

  const clear = () => {
    const s = rideWithFriendsStore.getState()
    if (s.out || s.friends.length > 0) rideWithFriendsStore.setState({ out: false, friends: [] })
  }

  const beat = async () => {
    if (busy) return
    const now = Date.now()
    if (now < quietUntil) {
      clear()
      return
    }
    const on = want(now)
    // signed out there's no saying so, and past FRESH_MS the database no longer counts the ride: nothing to take back
    if (!on && told && (!cloudStore.getState().status.signedIn || now - lastOnAt > FRESH_MS)) told = false
    if (!on && !told) {
      clear()
      return
    }
    busy = true
    const rideId = rideStore.getState().rideId
    try {
      if (on) {
        const live = liveStore.getState()
        const c = settingsStore.getState().community
        const paused = rideStore.getState().snapshot?.state !== 'riding'
        const watts = paused ? null : beatWatts(wattsShared(c.rideWithFriends, c.watch.power), live.power3s ?? live.power)
        const heard = await within(community.rideWithFriends(true, watts, paused), BEAT_TIMEOUT_MS)
        told = true
        lastOnAt = Date.now()
        // the ride may have ended, or its switch been turned off, while it was asked
        if (want(lastOnAt) && rideStore.getState().rideId === rideId) {
          const prev = rideWithFriendsStore.getState()
          const order = prev.rideId === rideId ? prev.friends.map((g) => g.userId) : []
          const friends = keepOrder(order, heard)
          rideWithFriendsStore.setState({ out: true, rideId, friends, heardAt: lastOnAt })
          if (rideId) readLooks(rideId, friends)
        }
      } else {
        clear()
        await within(community.rideWithFriends(false, null, false), BEAT_TIMEOUT_MS)
        told = false
      }
    } catch (e) {
      if (NO_FUNCTION.test(e instanceof Error ? e.message : String(e))) {
        // an app ahead of the database's migration: nothing was written, so nothing to take back
        quietUntil = Date.now() + NO_FUNCTION_BACK_OFF_MS
        told = false
        clear()
      } else if (Date.now() - lastOnAt > FRESH_MS) clear()
    } finally {
      busy = false
    }
  }

  let stopped = false
  const schedule = () => {
    if (timer) clearTimeout(timer)
    if (stopped) return
    timer = setTimeout(() => {
      timer = null
      void beat().finally(schedule)
    }, BEAT_MS)
  }
  wake = () => void beat()

  const offRide = rideStore.subscribe((s, prev) => {
    // pausing and pedalling again count at once (a ride paused RIDING_IDLE_MS stops going out until it rolls)
    if (s.active === prev.active && s.saving === prev.saving && s.rideId === prev.rideId && s.snapshot?.state === prev.snapshot?.state) return
    // a ride over (or thrown away) turns the switch on for the next one
    if (!s.active && prev.active) rideWithFriendsStore.setState({ withFriends: true })
    void beat()
  })
  const offSettings = settingsStore.subscribe((s, prev) => {
    if (s.community !== prev.community) void beat()
  })
  const offCloud = cloudStore.subscribe((s, prev) => {
    if (s.status.signedIn !== prev.status.signedIn) void beat()
  })
  schedule()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    offRide()
    offSettings()
    offCloud()
    wake = null
  }
}
