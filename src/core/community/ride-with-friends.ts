// Ride with friends (December 2026, Ray's ask): friends riding at the same time
// as you show up beside you, in their own avatars, on the Pixel Road and in 3D,
// their first name and watts over their heads ("Will · 250 W"), whatever each of
// you is riding, a course of your own or none. For now a friend only keeps you
// company: they ride level with you, never ahead or behind by their own pace.
//
// Each riding app says it's out every BEAT_MS (`ride_with_friends`: its watts,
// whether it's paused) and hears back which friends are out too, in the same
// call; the database answers only to a rider who is out themselves, so nobody
// sees friends' watts without riding too. A ride's switch (on by default) and
// Settings → Community's switch both turn it off, and a ride paused for
// RIDING_IDLE_MS (as for "Riding now") stops going out until it rolls again.
import { RIDING_IDLE_MS } from './riding'


/** How often a riding app says it's out and hears who else is, ms. */
export const BEAT_MS = 3_000
/** How long the database counts a ride as out after its last beat (`ride_with_friends`, in seconds there). */
export const FRESH_MS = 15_000
/** The most friends the database sends back, and the road draws (the rest are listed). */
export const MAX_FRIENDS = 12
export const MAX_ON_ROAD = 6
/** Watts are a whole number from 0 to this; anything else is no reading. */
export const MAX_WATTS = 3000

/** Settings → Community → Ride with friends. */
export interface RideWithFriendsPrefs {
  /** Friends riding at the same time see you, and you them. */
  on: boolean
  /** Your watts go over your head; off, just your name. */
  watts: boolean
}

/** A friend out riding now, as the database says. */
export interface LiveFriend {
  userId: string
  /** Their name as friends see it ("Rider" while a report holds them back). */
  name: string
  /** Watts at their last beat; null when they don't share them or had no reading. */
  watts: number | null
  paused: boolean
  /** Their last beat, ms. */
  at: number
}

/** What a ride's own switches and the rider's Community settings allow. */
export interface RideWithFriendsGate {
  signedIn: boolean
  prefs: RideWithFriendsPrefs
  /** Share my rides with friends: as for "Riding now", showing up beside friends says you're riding. */
  shareRides: boolean
  sharingPaused: boolean
  termsAgreed: boolean
  /** This ride's box, ticked unless the rider unticked it. */
  thisRide: boolean
  /** A ride on simulated devices: only ever in a development build. */
  simulated: boolean
  devBuild: boolean
  /** How long the ride has been paused (or waiting for its first stroke), ms; 0 while pedalling. */
  pausedForMs: number
}

/** Whether this ride goes out to friends riding now (and so sees them). */
export function ridesWithFriends(g: RideWithFriendsGate): boolean {
  if (g.simulated && !g.devBuild) return false
  if (g.pausedForMs >= RIDING_IDLE_MS) return false
  return g.signedIn && g.prefs.on && g.thisRide && g.shareRides && !g.sharingPaused && g.termsAgreed
}

/**
 * Whether friends see this rider's watts: Show my watts, and Power and cadence under Watching you ride (Settings →
 * Community), which a rider who keeps their power from watchers has turned off, so it stays kept here too.
 */
export const wattsShared = (prefs: RideWithFriendsPrefs, watchPower: boolean): boolean => prefs.watts && watchPower

/** The watts a beat carries: null when they aren't shared (`wattsShared`) or there's no reading, else whole watts in range. */
export function beatWatts(shared: boolean, power: number | null | undefined): number | null {
  if (!shared || power === null || power === undefined || !Number.isFinite(power)) return null
  return Math.min(MAX_WATTS, Math.max(0, Math.round(power)))
}

/** A friend's first name for the tag over their head: the first word, kept short. */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? ''
  if (!first) return 'Rider'
  return first.length > 14 ? `${first.slice(0, 13)}…` : first
}

/** The words over a friend's head: the name, then the watts or "paused" (nothing more without watts). */
export function friendTag(g: Pick<LiveFriend, 'name' | 'watts' | 'paused'>): { name: string; detail: string | null } {
  const name = firstName(g.name)
  if (g.paused) return { name, detail: 'paused' }
  return { name, detail: g.watts === null ? null : `${g.watts} W` }
}

/** Friends out riding with friends now, before a ride: who, never their watts. */
export interface FriendOut {
  userId: string
  name: string
}

/** Reads `friends_riding_with_friends`' rows: each friend once, in the order given, at most MAX_FRIENDS. */
export function readFriendsOut(rows: readonly unknown[] | null | undefined): FriendOut[] {
  const out = new Map<string, FriendOut>()
  for (const r of rows ?? []) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    if (typeof o.user_id !== 'string' || out.has(o.user_id)) continue
    out.set(o.user_id, { userId: o.user_id, name: typeof o.display_name === 'string' && o.display_name.trim() ? o.display_name.trim().slice(0, 60) : 'Rider' })
  }
  return [...out.values()].slice(0, MAX_FRIENDS)
}

/** "Will", "Will and Sam", "Will, Sam and Jo", "Will, Sam and 3 others": first names, the first two or three. */
export function namesOut(names: readonly string[]): string {
  const first = names.map(firstName)
  if (first.length <= 1) return first[0] ?? ''
  if (first.length <= 3) return `${first.slice(0, -1).join(', ')} and ${first.at(-1)}`
  return `${first.slice(0, 2).join(', ')} and ${first.length - 2} others`
}

/**
 * The line before a ride (the Ride page, a workout's dialog): who's out now and what starting means, with this ride's
 * switch `on` or off, and whether the rider's watts go over their head (`watts`).
 */
export function outLineWords(names: readonly string[], on: boolean, watts: boolean): { title: string; sub: string } {
  const over = watts ? 'with your watts over your head' : 'with your name over your head'
  if (names.length === 0) {
    return on
      ? { title: 'Ride with friends', sub: 'No friends riding right now. Anyone who starts later rides beside you.' }
      : { title: 'Riding solo', sub: 'Friends riding at the same time won’t see you, nor you them.' }
  }
  const title = `${namesOut(names)} ${names.length === 1 ? 'is' : 'are'} riding now`
  return { title, sub: on ? `Start, and you’ll ride beside ${names.length === 1 ? 'them' : 'them all'}, ${over}.` : 'Turn on Ride with friends to ride beside them.' }
}

/** Reads the database's rows: friends out now, newest first, each once, never more than MAX_FRIENDS. */
export function readFriends(rows: readonly unknown[] | null | undefined, now: number): LiveFriend[] {
  const out = new Map<string, LiveFriend>()
  for (const r of rows ?? []) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const userId = typeof o.user_id === 'string' ? o.user_id : null
    if (!userId) continue
    const name = typeof o.display_name === 'string' && o.display_name.trim() ? o.display_name.trim().slice(0, 60) : 'Rider'
    const w = typeof o.watts === 'number' && Number.isInteger(o.watts) && o.watts >= 0 && o.watts <= MAX_WATTS ? o.watts : null
    const at = typeof o.at === 'string' ? Date.parse(o.at) : NaN
    out.set(userId, { userId, name, watts: w, paused: o.paused === true, at: Number.isFinite(at) ? Math.min(at, now) : now })
  }
  return [...out.values()].sort((a, b) => b.at - a.at || a.userId.localeCompare(b.userId)).slice(0, MAX_FRIENDS)
}

/**
 * The order friends keep on the road: by who came out first, so a beat never shuffles them; newcomers go on the end.
 * `prev` is the last order shown.
 */
export function keepOrder(prev: readonly string[], friends: readonly LiveFriend[]): LiveFriend[] {
  const byId = new Map(friends.map((g) => [g.userId, g]))
  const kept = prev.filter((id) => byId.has(id)).map((id) => byId.get(id)!)
  const fresh = friends.filter((g) => !prev.includes(g.userId)).sort((a, b) => a.userId.localeCompare(b.userId))
  return [...kept, ...fresh]
}

/**
 * Where the i-th friend rides on the Pixel Road, art px from the rider: just behind your shoulder, then a bike further
 * back each, so nobody is drawn on top of anyone and the coach and Sir Loin keep the road ahead; past four, ahead of
 * Sir Loin.
 */
export function friendOffsetPx(i: number): number {
  return i < 4 ? -18 - i * 22 : 88 + (i - 4) * 22
}

/**
 * Where the i-th friend rides in 3D, m from you: `alongM` ahead (negative is behind) and `sideM` to your right
 * (negative is left). The first right beside you on your right, then in pairs a bike ahead, right and well left, past
 * the coach's line (`left` is that far, so a coach at any gap never rides through them), like a bunch: never behind,
 * where the chase camera (5.4 m back) would have them fill the picture.
 */
export function friendSpot3d(i: number, right: number, left: number): { alongM: number; sideM: number } {
  if (i === 0) return { alongM: 0, sideM: right }
  const row = Math.ceil(i / 2)
  return { alongM: 2.8 * row, sideM: i % 2 === 1 ? -left : right }
}

/** A tag's box, CSS px: where it's centred across and its bottom, and its size. */
export interface TagBox {
  x: number
  bottom: number
  w: number
  h: number
}

/**
 * Lifts tags that would overlap one placed before them, one tag's height (and a gap) at a time, so every name stays
 * readable however close they ride. Returns each tag's bottom, in the same order.
 */
export function stackTags(tags: readonly TagBox[], gap = 2): number[] {
  const placed: { l: number; r: number; top: number; bottom: number }[] = []
  return tags.map((t) => {
    const l = t.x - t.w / 2
    const r = t.x + t.w / 2
    let bottom = t.bottom
    for (let tries = 0; tries < tags.length; tries++) {
      const hit = placed.find((p) => l < p.r + gap && p.l - gap < r && bottom - t.h < p.bottom + gap && p.top - gap < bottom)
      if (!hit) break
      bottom = hit.top - gap
    }
    placed.push({ l, r, top: bottom - t.h, bottom })
    return bottom
  })
}
