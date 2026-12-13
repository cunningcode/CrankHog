// The pets shelf while the app runs (core/hogbucks/shop.ts: pet treats, pet
// tricks, pet hats). A treat is given from the Wardrobe or the You page: the
// database spends it (hogbucks_use, or buys one first), the pet does its happy
// trick there and then, and again a few seconds into the next ride (spec: "at
// the start of your next ride"), remembered on this device and profile. With
// the tricks owned, the pet does one at the end of every work interval a
// workout finishes (the fireworks' `finishedWork`), a backflip, fetch and a
// victory howl in turn, and shows off on a loop beside the avatar. The hat is
// the rider's choice in `settings.wardrobe.petHat`, worn while it's owned
// (WardrobeSync). What's playing is read by the Pixel Road, the 3D view and
// the avatar (2D and 3D) from here.
import { createStore, useStore } from 'zustand'
import { owns } from '@core/hogbucks/shop'
import { PET_ACT_S, trickFor, type PetAct, type PetActKind } from '@core/pixel-road/extras'
import { profileKey } from '../platform/web-profiles'
import { rideStore } from '../stores/ride'
import { buyItem, tapKey, useItem as spendItem } from './shop'
import { hogbucksStore } from './store'

/** A treat waits for the next ride on this device and profile. */
const NEXT_RIDE_KEY = profileKey('crankhog.hogbucks.treatNextRide')
/** How long into a ride the treat comes, s of the ride's moving time. */
export const TREAT_AT_S = 4

interface PetActsState {
  /** What the pet beside the avatar is doing (a treat just given), and since when (performance.now ms). */
  avatar: { kind: PetActKind; at: number } | null
  /** What the pet on the road is doing, and since when. */
  road: { kind: PetActKind; at: number } | null
}

export const petActsStore = createStore<PetActsState>(() => ({ avatar: null, road: null }))
export const usePetActs = <T>(pick: (s: PetActsState) => T): T => useStore(petActsStore, pick)

/** The act playing from `a` at `now` (performance.now ms), or null once it's over; one object, filled in again each call. */
const current: PetAct = { kind: 'flip', s: 0 }
function playing(a: { kind: PetActKind; at: number } | null, now: number): PetAct | null {
  if (!a) return null
  const s = (now - a.at) / 1000
  if (s < 0 || s >= PET_ACT_S[a.kind]) return null
  current.kind = a.kind
  current.s = s
  return current
}

/** What the pet on the road is doing now (the Pixel Road and the 3D view read it every frame). */
export const roadPetAct = (now = performance.now()): PetAct | null => playing(petActsStore.getState().road, now)
/** What the pet beside the avatar is doing now, a treat just given, else null (the avatar's own loop has the tricks). */
export const avatarPetAct = (now = performance.now()): PetAct | null => playing(petActsStore.getState().avatar, now)

/** Whether the rider owns the tricks now. */
export const ownsTricks = (): boolean => owns(hogbucksStore.getState().owned, 'pet-tricks', Date.now())

const readNext = (): boolean => {
  try {
    return localStorage.getItem(NEXT_RIDE_KEY) === '1'
  } catch {
    return false
  }
}
const writeNext = (on: boolean): void => {
  try {
    if (on) localStorage.setItem(NEXT_RIDE_KEY, '1')
    else localStorage.removeItem(NEXT_RIDE_KEY)
  } catch {
    // a full or blocked localStorage only means no treat on the next ride
  }
}

/**
 * Gives the pet a treat: spends one the rider has, or buys one (the database charges the list's price) and spends it.
 * The pet does its happy trick beside the avatar now and on the road a few seconds into the next ride. Throws the
 * database's words (how far to go) when it can't.
 */
export async function giveTreat(): Promise<void> {
  const have = hogbucksStore.getState().owned.find((o) => o.item === 'pet-treat')?.uses ?? 0
  if (have <= 0) await buyItem('pet-treat', tapKey())
  if (!(await spendItem('pet-treat', tapKey()))) throw new Error('No treats left. Buy one in the shop.')
  petActsStore.setState({ avatar: { kind: 'treat', at: performance.now() } })
  writeNext(true)
}

/** A trick or a treat on the road from now. */
export function playOnRoad(kind: PetActKind, now = performance.now()): void {
  petActsStore.setState({ road: { kind, at: now } })
}

let tricks = 0
/** A work interval a workout finished (hogbucks/road.ts): the pet's next trick, when the rider owns them. */
export function workFinished(now = performance.now()): void {
  if (!ownsTricks()) return
  playOnRoad(trickFor(tricks++), now)
}

let started = false
/**
 * Watches each ride for the treat waiting for it: a few seconds into its moving time, once. A ride on simulated devices
 * (`simulated`) never counts, so it leaves the treat for a real one.
 */
export function startPetActs(opts: { simulated?: boolean } = {}): void {
  if (started) return
  started = true
  let waiting = false
  rideStore.subscribe((s, prev) => {
    if (s.active && !prev.active) {
      waiting = !opts.simulated && readNext()
      tricks = 0
    }
    if (!s.active) {
      waiting = false
      return
    }
    if (waiting && (s.snapshot?.movingS ?? 0) >= TREAT_AT_S && s.snapshot?.state === 'riding') {
      waiting = false
      writeNext(false)
      playOnRoad('treat')
    }
  })
}

// for looking at the pets from the console in a development build: a trick or a treat on the road or by the avatar
if (import.meta.env.DEV && typeof window !== 'undefined')
  Object.assign(window, {
    __pets: {
      road: (kind: PetActKind) => playOnRoad(kind),
      avatar: (kind: PetActKind) => petActsStore.setState({ avatar: { kind, at: performance.now() } }),
    },
  })
