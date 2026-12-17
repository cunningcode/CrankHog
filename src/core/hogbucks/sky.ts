// Hogbucks: Your cloud, the shop's things to watch a friend's ride from
// (shop.ts, shelf `cloud`). A watcher who owns a ride sits in it instead of a
// plain cloud (core/community/watch-rides.ts: a storm cloud, a hot tub, a
// blimp, a UFO, a floating throne, the cuck chair), and one who owns an entrance arrives that
// way (core/pixel-road/sky-entrances.ts: on a bolt of lightning, under a
// parachute, on a rocket, down a blue rainbow), on the rider's screen and
// everyone else's in the room. One ride and one entrance at a time, or none.
// The choice lives in the synced kv (`hogbucks.cloud`, renderer/hogbucks/
// sky.ts), never a settings field, like Your road's. The watcher's app tells
// the room what it has on each time it says it's here (watch_here), and the
// database passes on only what that watcher owns, so nobody can show off a
// ride they haven't bought. Looks only: nothing here reaches anyone's ride.
import type { SkyRide } from '../community/watch-rides'
import type { SkyEntrance } from '../pixel-road/sky-entrances'
import { owns, shopItem, type Owned } from './shop'

/** The rides, by their shop ids (persisted keys: never rename one). */
export const SKY_RIDES: Readonly<Record<string, SkyRide>> = {
  'cloud-storm': 'storm',
  'cloud-tub': 'tub',
  'cloud-blimp': 'blimp',
  'cloud-ufo': 'ufo',
  'cloud-throne': 'throne',
  // Ray's ask (December 2026), kept out of the iPhone build (the shop's `noPhone`): an iPhone never sells it, never
  // tells a room it's on, and draws a friend in one on a plain cloud
  'cloud-chair': 'chair',
}
/** The entrances, by their shop ids. */
export const SKY_ENTRANCES: Readonly<Record<string, SkyEntrance>> = {
  'entrance-lightning': 'lightning',
  'entrance-parachute': 'parachute',
  'entrance-rocket': 'rocket',
  'entrance-rainbow': 'rainbow',
}
export const SKY_RIDE_IDS: readonly string[] = Object.keys(SKY_RIDES)
export const SKY_ENTRANCE_IDS: readonly string[] = Object.keys(SKY_ENTRANCES)

/** What the database takes for a ride or an entrance (it checks the rider owns it too); a newer build's still pass. */
export const SKY_RIDE_ID = /^cloud-[a-z0-9-]{1,32}$/
export const SKY_ENTRANCE_ID = /^entrance-[a-z0-9-]{1,32}$/

export const isSkyRide = (id: string): boolean => id in SKY_RIDES
export const isSkyEntrance = (id: string): boolean => id in SKY_ENTRANCES

/** Left out of the iPhone build: the shop doesn't sell it there, and it's drawn there as a plain cloud. */
const offPhone = (id: string): boolean => shopItem(id)?.noPhone === true

/**
 * The ride a shop id draws, or null (none, or one this build doesn't know: a plain cloud). With `phone`, a ride kept out
 * of the iPhone build is a plain cloud too.
 */
export const rideOf = (id: string | null | undefined, phone = false): SkyRide | null => (id && !(phone && offPhone(id)) ? (SKY_RIDES[id] ?? null) : null)
/** The entrance a shop id plays, or null (none, or one this build doesn't know: the cloud floats in). */
export const entranceOf = (id: string | null | undefined): SkyEntrance | null => (id ? (SKY_ENTRANCES[id] ?? null) : null)

/** What the watcher has on, as kept in kv: shop ids. */
export interface SkyChoice {
  ride: string | null
  entrance: string | null
}

export const NO_SKY_CHOICE: SkyChoice = { ride: null, entrance: null }

/** The kept choice, whatever is in kv: anything unknown is left out, so a newer build's things never break an older one. */
export function readSkyChoice(v: unknown): SkyChoice {
  if (!v || typeof v !== 'object') return NO_SKY_CHOICE
  const o = v as { ride?: unknown; entrance?: unknown }
  return { ride: typeof o.ride === 'string' && isSkyRide(o.ride) ? o.ride : null, entrance: typeof o.entrance === 'string' && isSkyEntrance(o.entrance) ? o.entrance : null }
}

export const skyItemOn = (c: SkyChoice, id: string): boolean => c.ride === id || c.entrance === id

/** The choice with one ride or entrance on (putting away the one that was) or off. */
export function withSkyItem(c: SkyChoice, id: string, on: boolean): SkyChoice {
  if (isSkyRide(id)) return { ...c, ride: on ? id : c.ride === id ? null : c.ride }
  if (isSkyEntrance(id)) return { ...c, entrance: on ? id : c.entrance === id ? null : c.entrance }
  return c
}

/**
 * What the watcher's app tells the room: what they have on and own now (the database checks the owning again). With
 * `phone`, never something kept out of the iPhone build (bought on a Mac and chosen there, as the choice syncs).
 */
export function skyNow(c: SkyChoice, owned: readonly Owned[], now: number, phone = false): SkyChoice {
  return { ride: c.ride && owns(owned, c.ride, now) && !(phone && offPhone(c.ride)) ? c.ride : null, entrance: c.entrance && owns(owned, c.entrance, now) ? c.entrance : null }
}

export const sameSky = (a: SkyChoice, b: SkyChoice): boolean => a.ride === b.ride && a.entrance === b.entrance
