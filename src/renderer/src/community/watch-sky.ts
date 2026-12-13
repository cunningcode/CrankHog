// The sky over a watched ride: who's on a cloud, what they last said, the
// emotes falling and the high fives. The rider's screen (watch-host.ts) and a
// watcher's (watch-view.ts) keep one each, and features/watch/WatchSky.tsx
// draws either.
import type { AvatarCard } from '@core/avatar/card'
import { BUBBLE_MS, shownCheer, type Emote } from '@core/community/watch'
import type { SkyRide } from '@core/community/watch-rides'
import { addMoment, liveMoments, type Moment } from '@core/hogbucks/moments'
import type { SkyEntrance } from '@core/pixel-road/sky-entrances'

export interface SkyWatcher {
  id: string
  name: string
  avatar: AvatarCard | null
  /** What they watch from (core/hogbucks/sky.ts): a ride they own, as the database passed it on; a plain cloud without. */
  ride?: SkyRide | null
  /** How their cloud arrives: an entrance they own; floating in without. */
  entrance?: SkyEntrance | null
  /** Their first name as a blimp's side shows it (core/community/watch-rides.ts skyName), or null when it isn't known. */
  sign?: string | null
}

/** A cheer over its watcher's cloud: the database's id for it, so it can be reported. */
export interface SkyCheer {
  id: string
  from: string
  text: string
  at: number
}

/** An emote falling out of a cloud. */
export interface SkyEmote {
  key: number
  from: string
  emote: Emote
  at: number
}

export interface SkyState {
  watchers: SkyWatcher[]
  /** Cheers over their clouds, for BUBBLE_MS. */
  cheers: SkyCheer[]
  /** Each watcher's last cheer in words, kept while they're on the sky so it can still be reported once its bubble's gone. */
  last: Record<string, SkyCheer>
  emotes: SkyEmote[]
  /** A high five the rider gave, to whom and when. */
  highFive: { to: string; at: number } | null
  /**
   * What's playing on the ride's road and in its sky now (core/hogbucks/moments.ts): clouds arriving, the rider's wave,
   * gifts and pranks. The Pixel Road, the 3D view and the sky read it every frame.
   */
  moments: Moment[]
  /** When each watcher on the sky was greeted by a wave, ms: their cloud shows a tick. Not there yet: a soft ring. */
  greeted: Record<string, number>
  /** When each watcher's cloud came onto this sky, ms: it floats in from the top right then. */
  arrived: Record<string, number>
}

export const EMPTY_SKY: SkyState = { watchers: [], cheers: [], last: {}, emotes: [], highFive: null, moments: [], greeted: {}, arrived: {} }

/** How long an emote takes to fall and fade, ms. */
export const EMOTE_MS = 2_400

let emoteKey = 0

/** The sky with a cheer or an emote added, and anything that's had its time gone. */
export function withCheer(s: SkyState, c: { id: string; from: string; body: string | null; emote: Emote | null }, now: number): SkyState {
  const cheers = s.cheers.filter((x) => now - x.at < BUBBLE_MS && (c.body === null || x.from !== c.from))
  const emotes = s.emotes.filter((x) => now - x.at < EMOTE_MS)
  let last = s.last
  if (c.body !== null) {
    const cheer = { id: c.id, from: c.from, text: shownCheer(c.body), at: now }
    cheers.push(cheer)
    last = { ...last, [c.from]: cheer }
  }
  if (c.emote !== null) emotes.push({ key: ++emoteKey, from: c.from, emote: c.emote, at: now })
  return { ...s, cheers, last, emotes }
}

/** The sky without someone (blocked, or gone): their cloud, bubbles, emotes, last cheer, and what they sent that's still playing. */
export function withoutWatcher(s: SkyState, id: string): SkyState {
  const { [id]: _gone, ...last } = s.last
  const { [id]: _g, ...greeted } = s.greeted
  const { [id]: _a, ...arrived } = s.arrived
  return {
    ...s,
    watchers: s.watchers.filter((w) => w.id !== id),
    cheers: s.cheers.filter((c) => c.from !== id),
    emotes: s.emotes.filter((e) => e.from !== id),
    last,
    // a blocked watcher's prank stops at once (their mustache, a lasting mark, stays: it was paid for and it's the rider's to shave)
    moments: s.moments.filter((m) => m.from !== id),
    greeted,
    arrived,
  }
}

/**
 * The sky with a moment playing from now: once (a send heard twice plays once), a fog, disco or chicken already playing
 * carried on rather than stacked, and never more than MAX_MOMENTS (core/hogbucks/moments.ts addMoment).
 */
export function withMoment(s: SkyState, m: Moment, now: number = m.at): SkyState {
  const moments = addMoment(s.moments, m, now)
  return moments === s.moments ? s : { ...s, moments }
}

/** Whether two lists of watchers are the same people, names, avatars and rides, in the same order (so nothing is set for nothing). */
export function sameWatchers(a: readonly SkyWatcher[], b: readonly SkyWatcher[]): boolean {
  return (
    a.length === b.length &&
    a.every((w, i) => {
      const o = b[i]!
      return w.id === o.id && w.name === o.name && w.avatar === o.avatar && (w.ride ?? null) === (o.ride ?? null) && (w.entrance ?? null) === (o.entrance ?? null) && (w.sign ?? null) === (o.sign ?? null)
    })
  )
}

/** The sky with what's had its time taken down (none of it changes otherwise). */
export function tidySky(s: SkyState, now: number): SkyState {
  const cheers = s.cheers.filter((x) => now - x.at < BUBBLE_MS)
  const emotes = s.emotes.filter((x) => now - x.at < EMOTE_MS)
  const highFive = s.highFive && now - s.highFive.at < 3_000 ? s.highFive : null
  const moments = liveMoments(s.moments, now)
  return cheers.length === s.cheers.length && emotes.length === s.emotes.length && highFive === s.highFive && moments.length === s.moments.length
    ? s
    : { ...s, cheers, emotes, highFive, moments }
}
