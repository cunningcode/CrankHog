// The velodrome's geometry (the brand mark's, in its own viewBox) and this
// week's rides as riders on it.
import type { ReactNode } from 'react'
import type { WeekTotals } from '@core/home/week-totals'
import { hogbucks as formatHogbucks } from '@core/hogbucks/ranks'
import { distanceUnit, formatLongDistance, type UnitSystem } from '@core/units'
import { formatDurationShort } from '../../ui/format'

export const CX1 = 384
export const CX2 = 640
export const CY = 512
const STRAIGHT = CX2 - CX1

/** The velodrome's viewBox: the brand mark's track, cropped to the boards. */
export const VIEW = { x: 154, y: 282, w: 716, h: 460 } as const

/** The infield's radius at the bends (the stayer-blue fill inside the boards). */
export const INFIELD_R = 99

/** How far either way of the middle the coach roams, SVG units: the straights and a little way round the bends. */
export const COACH_ROAM_X = 160

/**
 * Where the coach's feet go for a spot on the infield (core/avatar/coach-talk.ts `Spot`: across -1..1, up 0..1), in
 * SVG units: as far up and down it as keeps them on the blue, head and all, `stands` units tall over their feet.
 */
export function coachFeetAt(spot: { x: number; y: number }, stands: number): { x: number; y: number } {
  const x = (CX1 + CX2) / 2 + spot.x * COACH_ROAM_X
  // past the straights the infield narrows round the bend
  const beyond = Math.max(0, Math.abs(x - (CX1 + CX2) / 2) - (CX2 - CX1) / 2)
  const half = Math.sqrt(Math.max(0, INFIELD_R * INFIELD_R - beyond * beyond))
  const back = CY - half + stands
  const front = CY + half - 7
  return { x, y: back + Math.max(0, front - back) * spot.y }
}

export const oval = (r: number) => `M${CX1} ${CY - r} L${CX2} ${CY - r} A${r} ${r} 0 0 1 ${CX2} ${CY + r} L${CX1} ${CY + r} A${r} ${r} 0 0 1 ${CX1} ${CY - r} Z`

/** A point `t` (0-1) of the way round the lane of radius r, anticlockwise as riders race, starting on the home straight. */
export function lanePoint(t: number, r: number): { x: number; y: number } {
  const arc = Math.PI * r
  const total = 2 * STRAIGHT + 2 * arc
  let s = (((1 - t) % 1) + 1) % 1 * total
  if (s < STRAIGHT) return { x: CX1 + s, y: CY - r }
  s -= STRAIGHT
  if (s < arc) {
    const a = -Math.PI / 2 + s / r
    return { x: CX2 + r * Math.cos(a), y: CY + r * Math.sin(a) }
  }
  s -= arc
  if (s < STRAIGHT) return { x: CX2 - s, y: CY + r }
  s -= STRAIGHT
  const a = Math.PI / 2 + s / r
  return { x: CX1 + r * Math.cos(a), y: CY + r * Math.sin(a) }
}

export interface TrackRider {
  id: string
  /** Tooltip: "Tuesday · Sweet Spot 3×12". */
  label: string
  /** Seconds per lap on screen. */
  lapS: number
  /** Someone else's head (Sir Loin's); the rider's own otherwise. */
  head?: ReactNode
  /** Pin to one lane radius; otherwise the pack is spread across the three. */
  lane?: number
  /** Drawn bigger than the pack (Sir Loin is the one you're meant to notice). */
  scale?: number
  /**
   * A name tag over their head: "You · 24 mi", or with `coin` the Hogbucks they earned this week beside the coin ("Jo 🪙
   * 412"). No value: the name alone (a friend who keeps their Hogbucks to themselves).
   */
  tag?: { name: string; value?: string; coin?: boolean }
  /** A friend's head: drawn a little smaller, with a softer rim than your own. */
  friend?: boolean
  /** Top of the week: a crown over their head. */
  crown?: boolean
}

/** Sir Loin holds the stayers' line, and laps a little faster than a good ride. */
export const HOG_LANE = 172
export const HOG_LAP_S = 8.5
export const HOG_SCALE = 1.3

// ---- One head per rider who rode this week: you and your friends, with their Hogbucks this week over their head

/** Friends on the boards at most, so the track stays readable: past that, those who earned (or rode) the most. */
export const MAX_FRIENDS_ON_TRACK = 8
/** Laps for the top and the bottom of the week: the more you did, the faster you go round (Sir Loin still laps faster). */
const FAST_LAP_S = 9
const SLOW_LAP_S = 12
/** The lanes riders share; Sir Loin keeps the stayers' line to himself. */
const RIDER_LANES = [128, 150] as const

export interface WeekPerson {
  id: string
  name: string
  week: WeekTotals
  /** Hogbucks earned this week; null when they keep them to themselves. */
  hogbucks?: number | null
  head?: ReactNode
  friend?: boolean
}

/**
 * One rider on the track for everyone who rode this week, you first. With `hogbucks` (signed in, so the week's
 * Hogbucks could be read) each tag carries the Hogbucks they earned this week, the pack is ranked by them and the top
 * one wears a crown; without, each tag carries the distance they rode. Each laps a little faster the more they did,
 * spread over the two inner lanes.
 */
export function weekTrack(me: Omit<WeekPerson, 'friend'> | null, friends: readonly WeekPerson[], units: UnitSystem, opts: { hogbucks?: boolean } = {}): TrackRider[] {
  const coins = opts.hogbucks === true
  const score = (p: WeekPerson) => (coins ? (p.hogbucks ?? -1) : p.week.distanceM)
  const shown = [...friends]
    .filter((f) => f.week.rides > 0)
    .sort((a, b) => score(b) - score(a) || b.week.distanceM - a.week.distanceM || b.week.movingS - a.week.movingS)
    .slice(0, MAX_FRIENDS_ON_TRACK)
  const people: WeekPerson[] = [...(me ? [{ ...me, friend: false }] : []), ...shown.map((f) => ({ ...f, friend: true }))]
  const top = Math.max(1, ...people.map(score))
  // the crown goes to one rider alone at the top, and only when there's someone to beat
  const best = coins ? Math.max(0, ...people.map((p) => p.hogbucks ?? 0)) : 0
  const leaders = coins && best > 0 && people.length > 1 ? people.filter((p) => p.hogbucks === best) : []
  const unit = distanceUnit(units)
  return people.map((p, i) => {
    const distance = `${formatLongDistance(p.week.distanceM, units, 0)} ${unit}`
    const rides = `${p.week.rides} ${p.week.rides === 1 ? 'ride' : 'rides'}`
    const name = p.friend ? p.name : 'You'
    const earned = coins && p.hogbucks != null ? `${formatHogbucks(p.hogbucks)} Hogbucks` : null
    return {
      id: p.friend ? `friend-${p.id}` : p.id,
      label: `${name} this week: ${earned ? `${earned}, ` : ''}${rides}, ${distance}, ${formatDurationShort(p.week.movingS)}`,
      lapS: SLOW_LAP_S - (SLOW_LAP_S - FAST_LAP_S) * (Math.max(0, score(p)) / top),
      lane: RIDER_LANES[i % RIDER_LANES.length],
      head: p.head,
      friend: p.friend || undefined,
      crown: leaders.length === 1 && leaders[0] === p ? true : undefined,
      tag: coins ? { name, ...(p.hogbucks != null ? { value: formatHogbucks(p.hogbucks), coin: true } : {}) } : { name, value: distance },
    }
  })
}

// ---- Name tags that keep out of each other's way, and off everyone's face

/** A tag's height and the gap kept round it, in the picture's units. */
export const TAG_H = 26
const TAG_GAP = 4
/** How far a tag may step sideways, a step at a time, before it tries a row higher. */
const SIDE_STEP = 24
const SIDE_STEPS = [0, 1, -1, 2, -2] as const
const ROWS = 6

export interface TagWant {
  /** The head it belongs to: its middle and radius. */
  x: number
  y: number
  r: number
  /** The tag's width, and how far over the head's middle it sits when nothing's in the way. */
  w: number
  lift: number
}

export interface TagSpot {
  x: number
  y: number
  /** It had to move from straight over its head: draw a line back to it. */
  moved: boolean
}

/**
 * Where each tag goes, in the order given (the first gets first pick): straight over its head when that's clear of
 * the tags already placed and of every head (`heads`, Sir Loin's too), else a step to either side, then a row higher,
 * and so on; kept inside the picture. When nothing is clear it stays straight over its head.
 */
export function placeTags(tags: readonly TagWant[], heads: readonly { x: number; y: number; r: number }[], view: { x: number; y: number; w: number; h: number } = VIEW): TagSpot[] {
  const placed: { x: number; y: number; w: number }[] = []
  const inside = (x: number, w: number) => Math.min(view.x + view.w - w / 2 - 2, Math.max(view.x + w / 2 + 2, x))
  const clear = (x: number, y: number, w: number, own: TagWant) =>
    placed.every((o) => Math.abs(o.x - x) >= (o.w + w) / 2 + TAG_GAP || Math.abs(o.y - y) >= TAG_H + TAG_GAP) &&
    heads.every((h) => (h.x === own.x && h.y === own.y) || Math.abs(h.x - x) >= h.r + w / 2 || Math.abs(h.y - y) >= h.r + TAG_H / 2)
  return tags.map((t) => {
    const topmost = view.y + TAG_H / 2 + 2
    const home = { x: inside(t.x, t.w), y: Math.max(topmost, t.y - t.lift) }
    let spot = home
    search: for (let row = 0; row < ROWS; row++)
      for (const side of SIDE_STEPS) {
        const x = inside(t.x + side * SIDE_STEP, t.w)
        const y = t.y - t.lift - row * (TAG_H + TAG_GAP)
        if (y < topmost) break search
        if (clear(x, y, t.w, t)) {
          spot = { x, y }
          break search
        }
      }
    placed.push({ ...spot, w: t.w })
    return { ...spot, moved: Math.abs(spot.x - home.x) > 1 || Math.abs(spot.y - home.y) > 1 }
  })
}
