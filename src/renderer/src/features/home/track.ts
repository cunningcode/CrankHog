// The velodrome's geometry (the brand mark's, in its own viewBox) and this
// week's rides as riders on it.
import type { ReactNode } from 'react'
import type { RideSummary } from '@core/ride/types'
import { weekStart, type WeekTotals } from '@core/home/week-totals'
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
  /** A name tag over their head: "You · 24 mi". */
  tag?: { name: string; value: string }
  /** A friend's head: drawn a little smaller, with a softer rim than your own. */
  friend?: boolean
}

/** Sir Loin holds the stayers' line, and laps a little faster than a good ride. */
export const HOG_LANE = 172
export const HOG_LAP_S = 8.5
export const HOG_SCALE = 1.3

/** Your real rides since Monday: how many the headline counts. */
export function ridesThisWeek(rides: readonly Pick<RideSummary, 'startedAt' | 'simulated'>[], now: number): number {
  const from = weekStart(now)
  return rides.filter((r) => !r.simulated && r.startedAt >= from && r.startedAt <= now).length
}

// ---- One head per rider who rode this week: you and your friends, with their distance over their head

/** Friends on the boards at most, so the track stays readable: past that, those who rode furthest. */
export const MAX_FRIENDS_ON_TRACK = 8
/** Laps for the furthest and the shortest week: the more you rode, the faster you go round (Sir Loin still laps faster). */
const FAST_LAP_S = 9
const SLOW_LAP_S = 12
/** The lanes riders share; Sir Loin keeps the stayers' line to himself. */
const RIDER_LANES = [128, 150] as const

export interface WeekPerson {
  id: string
  name: string
  week: WeekTotals
  head?: ReactNode
  friend?: boolean
}

/**
 * One rider on the track for everyone who rode this week, you first: a tag over each head with their distance, laps
 * a little faster the further they've ridden, spread over the two inner lanes.
 */
export function weekTrack(me: Omit<WeekPerson, 'friend'> | null, friends: readonly WeekPerson[], units: UnitSystem): TrackRider[] {
  const shown = [...friends].filter((f) => f.week.rides > 0).sort((a, b) => b.week.distanceM - a.week.distanceM || b.week.movingS - a.week.movingS).slice(0, MAX_FRIENDS_ON_TRACK)
  const people: WeekPerson[] = [...(me ? [{ ...me, friend: false }] : []), ...shown.map((f) => ({ ...f, friend: true }))]
  const furthest = Math.max(1, ...people.map((p) => p.week.distanceM))
  const unit = distanceUnit(units)
  return people.map((p, i) => {
    const distance = `${formatLongDistance(p.week.distanceM, units, 0)} ${unit}`
    const rides = `${p.week.rides} ${p.week.rides === 1 ? 'ride' : 'rides'}`
    return {
      id: p.friend ? `friend-${p.id}` : p.id,
      label: `${p.friend ? p.name : 'You'} this week: ${rides}, ${distance}, ${formatDurationShort(p.week.movingS)}`,
      lapS: SLOW_LAP_S - (SLOW_LAP_S - FAST_LAP_S) * (p.week.distanceM / furthest),
      lane: RIDER_LANES[i % RIDER_LANES.length],
      head: p.head,
      friend: p.friend || undefined,
      tag: { name: p.friend ? p.name : 'You', value: distance },
    }
  })
}
