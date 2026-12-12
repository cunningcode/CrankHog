// The velodrome's geometry (the brand mark's, in its own viewBox) and this
// week's rides as riders on it.
import type { ReactNode } from 'react'
import type { RideSummary } from '@core/ride/types'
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
}

/** Sir Loin holds the stayers' line, and laps a little faster than a good ride. */
export const HOG_LANE = 172
export const HOG_LAP_S = 8.5
export const HOG_SCALE = 1.3

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'long' })

/** Monday 00:00 local, this week. */
function weekStart(now: number): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()
}

/** One rider per ride this week: harder rides lap faster (6 s flat out, 12 s for a recovery spin). */
export function weekRiders(rides: readonly RideSummary[], now: number): TrackRider[] {
  const from = weekStart(now)
  return rides
    .filter((r) => !r.simulated && r.startedAt >= from && r.startedAt <= now)
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((r) => {
      const intensity = Math.min(1.1, Math.max(0.5, r.intensityFactor ?? 0.7))
      return { id: r.id, label: `${WEEKDAY.format(r.startedAt)} · ${r.name} · ${formatDurationShort(r.movingS)}`, lapS: 12 - ((intensity - 0.5) / 0.6) * 6 }
    })
}

