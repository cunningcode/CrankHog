// How a watcher's cloud arrives in the sky over a ride (Hogbucks' entrances,
// core/hogbucks/sky.ts): floating in from the top right, as everyone's does,
// or for someone who bought one, on a bolt of lightning, under a parachute, on
// a rocket from the lower left, or sliding down a blue rainbow. Each takes a
// second or two and stays in the sky's band, under the window's controls and
// the panel's numbers and never down among the riders (whatever would go over
// its top is cut off there: a cloud coming down comes out of the band's top);
// the bolt is drawn once and fades, with no flash, and nothing blinks.
//
// arrivalPose says where the cloud is through its entrance (the page moves the
// cloud by it, in CSS px; the sky's picture uses it in art px), and
// drawEntrance draws what goes with it behind the cloud (sky-props.ts): the
// bolt and its smoke, the canopy and its lines, the rocket and its trail, the
// rainbow. Pure. Under Reduce Motion (`still`) the cloud is simply there, and
// a still picture says how it came (the bolt, the canopy, the rocket, the
// rainbow) for a couple of seconds.
import { hex, type Pixel } from './color'
import { BRAND } from './palettes'
import { bake, bakeTurns, turnOf, type Block } from './props'
import type { Paint } from './sky-paint'

export type SkyEntrance = 'lightning' | 'parachute' | 'rocket' | 'rainbow'
export const SKY_ENTRANCE_KINDS: readonly SkyEntrance[] = ['lightning', 'parachute', 'rocket', 'rainbow']

/** How long a cloud takes to float in, ms (the 'arrive' moment's). */
export const ARRIVE_MS = 1_600
/** How long each entrance takes, ms: short, as BRAND.md asks of anything that moves on its own. */
export const ENTRANCE_MS: Readonly<Record<SkyEntrance, number>> = { lightning: 1_400, parachute: 2_000, rocket: 1_300, rainbow: 2_000 }
/** How long the still picture of an entrance shows under Reduce Motion, ms. */
export const ENTRANCE_STILL_MS = 2_000
/** The rainbow's radius, as a share of the cloud's width. */
const RAINBOW_R = 0.95

/** How long an arrival keeps the sky busy drawing it, ms: its entrance, then its landing (or the still picture). */
export function arrivalMs(entrance: SkyEntrance | null | undefined, still: boolean): number {
  if (still) return entrance ? ENTRANCE_STILL_MS : 0
  return entrance ? ENTRANCE_MS[entrance] + 200 : 2_600
}

/** Where a cloud lands, in the sky's box, and the band it floats in: CSS px or art px alike. */
export interface ArrivalGeo {
  /** The sky's width. */
  boxW: number
  /** The cloud's box where it lands, and its size. */
  left: number
  top: number
  w: number
  h: number
  /** The band's top: nothing an entrance draws goes over it (the window's controls, the panel's numbers). */
  ceiling: number
  /** The band's bottom, where a rocket starts from (never below it, where the riders are). */
  floor: number
}

/** A cloud through its entrance: how far off where it lands, how much of it shows (0 to 1), how far through (0 to 1). */
export interface ArrivalPose {
  dx: number
  dy: number
  shown: number
  u: number
  /** In its place for good (it may still have a puff or a fading rainbow round it). */
  landed: boolean
}

const LANDED: ArrivalPose = { dx: 0, dy: 0, shown: 1, u: 1, landed: true }

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3
const easeInOut = (t: number): number => {
  const x = clamp01(t)
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2
}
const smooth = (t: number): number => {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}

/** How far a cloud floating in has come, eased, 0 to 1 (1 once landed, and at once under Reduce Motion). */
export function arrivalEase(arrivedAt: number | undefined, now: number, still: boolean): number {
  if (still || arrivedAt === undefined) return 1
  return easeOut((now - arrivedAt) / ARRIVE_MS)
}

/** Where a cloud floating in sets off from, relative to where it lands: over the top right of the sky, art px or CSS px alike. */
export function arrivalFrom(boxW: number, cloudLeft: number, cloudW: number, cloudTop: number, cloudH: number): { dx: number; dy: number } {
  return { dx: boxW + cloudW * 0.4 - cloudLeft, dy: -(cloudTop + cloudH * 1.2) }
}

/** Where a cloud is `now` through its entrance (`entrance` null: floating in), which began at `arrivedAt` (ms). */
export function arrivalPose(entrance: SkyEntrance | null | undefined, arrivedAt: number | undefined, now: number, still: boolean, g: ArrivalGeo): ArrivalPose {
  if (still || arrivedAt === undefined) return LANDED
  const e = now - arrivedAt
  if (!entrance) {
    const k = easeOut(e / ARRIVE_MS)
    if (k >= 1) return LANDED
    const from = arrivalFrom(g.boxW, g.left, g.w, g.top, g.h)
    return { dx: from.dx * (1 - k), dy: from.dy * (1 - k), shown: 1, u: k, landed: false }
  }
  const u = e / ENTRANCE_MS[entrance]
  if (u >= 1) return LANDED
  switch (entrance) {
    case 'lightning':
      // nothing, then the strike, and the cloud's there in the smoke
      return { dx: 0, dy: 0, shown: smooth((u - 0.3) / 0.1), u, landed: u >= 0.4 }
    case 'parachute': {
      // straight down out of the band's top, swaying a little, slowing as it lands
      const p = clamp01(u / 0.85)
      const k = 1 - (1 - p) ** 2
      return { dx: Math.sin(p * Math.PI * 2) * g.w * 0.06 * (1 - p), dy: -(g.top - g.ceiling + g.h * 1.1) * (1 - k), shown: 1, u, landed: p >= 1 }
    }
    case 'rocket': {
      // in fast from the left, rising from the band's bottom, braking into place
      const p = clamp01(u / 0.7)
      const k = easeOut(p)
      const below = Math.max(0, g.floor - g.h - g.top)
      return { dx: -(g.left + g.w * 1.3) * (1 - k), dy: below * (1 - k) - Math.sin(k * Math.PI) * g.h * 0.15, shown: 1, u, landed: p >= 1 }
    }
    case 'rainbow': {
      // the rainbow arcs out first; then the cloud slides down its far side from the top and lands at its foot
      const p = clamp01((u - 0.3) / 0.4)
      const a = -Math.PI / 2 + easeInOut(p) * (Math.PI / 2)
      const { rx, ry } = rainbowSize(g)
      return { dx: rx * Math.cos(a) - rx, dy: ry * Math.sin(a), shown: smooth((u - 0.3) / 0.06), u, landed: p >= 1 }
    }
  }
}

/** The rainbow's half width and height: its top at the band's top, its foot under the cloud where it lands. */
function rainbowSize(g: ArrivalGeo): { rx: number; ry: number } {
  return { rx: g.w * RAINBOW_R, ry: Math.max(10, g.top + g.h * 0.93 - (g.ceiling + 3)) }
}

// ---------- drawing ----------

const P = (c: string): Pixel => hex(c) >>> 0
const NIGHT = P(BRAND.night)
const WHITE = P('#ffffff')
const BOLT_GLOW = P('#fff3b0')
const SMOKE = P('#aab1bd')
const BOLT_EDGE = P('#ffe27a')
const SMOKE_LIGHT = P('#eef0f3')
const STRING = P('#8a94a8')
const CANOPY = [P('#2f6fd6'), P('#f4f4f0')] as const
const FLAME = P('#ff9a3c')
const FLAME_HOT = P('#ffd23f')
/** The rainbow's bands, outside in: blues and teals, never pink. */
export const RAINBOW = ['#2a4fbf', '#2f8fe0', '#40b9ea', '#4fd1c5', '#bfefff'] as const

/** The still bolt beside a cloud that arrived by lightning, under Reduce Motion. */
export const BOLT: Block = bake(['..yy', '.yy.', 'yyyy', '..y.', '.y..', 'y...'], { y: '#ffe27a' })
/** The rocket, nose to the right, turned to where it flies. */
const ROCKET_ROWS = ['.rr......', '.rwwwwbb.', 'rrwwcwwbbb', '.rwwwwbb.', '.rr......']
const ROCKET_PAL = { r: '#d64a2f', w: '#f4f4f0', b: '#2f6fd6', c: '#77c3ff' }
export const ROCKET_TURNS: readonly Block[] = bakeTurns(ROCKET_ROWS, ROCKET_PAL, 16)

/** A cloud arriving, as the sky's picture has it (art px). */
export interface ArrivingCloud {
  id: string
  /** Where its box lands. */
  homeX: number
  homeY: number
  w: number
  h: number
}

/** A number from 0 to 1 for a cloud and a salt, the same every frame (the bolt's zigzag). */
function hash01(id: string, salt: number): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

/** What goes with a cloud's entrance, behind it, `now` (ms) through an entrance that began at `arrivedAt`. */
export function drawEntrance(g: Paint, c: ArrivingCloud, entrance: SkyEntrance, arrivedAt: number, now: number, still: boolean, geo: ArrivalGeo): void {
  const e = now - arrivedAt
  if (still) {
    if (e >= 0 && e < ENTRANCE_STILL_MS) stillEntrance(g, c, entrance, geo)
    return
  }
  const u = e / ENTRANCE_MS[entrance]
  if (u < 0 || u >= 1.15) return
  const pose = arrivalPose(entrance, arrivedAt, now, false, geo)
  const x = c.homeX + pose.dx
  const y = c.homeY + pose.dy
  switch (entrance) {
    case 'lightning':
      lightning(g, c, u, geo.ceiling)
      break
    case 'parachute':
      parachute(g, c, x, y, u)
      break
    case 'rocket':
      rocket(g, c, x, y, u, arrivedAt, geo)
      break
    case 'rainbow':
      rainbow(g, c, u, geo)
      break
  }
}

/** One bolt from the band's top down onto where the cloud lands, drawn in, held a moment and faded: never a flash. */
function lightning(g: Paint, c: ArrivingCloud, u: number, ceiling: number): void {
  const cx = c.homeX + c.w / 2
  const strikeY = c.homeY + c.h * 0.45
  const startX = cx - c.w * 0.55
  const grow = smooth((u - 0.12) / 0.14)
  const a = u < 0.34 ? 1 : 1 - clamp01((u - 0.34) / 0.2)
  if (grow > 0 && a > 0) {
    // a zigzag from the upper left down to the strike, the same every frame for this cloud, drawn in from the top
    const steps = 6
    for (let k = 0; k < steps; k++) {
      const v0 = k / steps
      if (v0 >= grow) break
      const v1 = Math.min(grow, (k + 1) / steps)
      const [x0, y0] = zig(c, k, steps, startX, ceiling, cx, strikeY)
      const [x1, y1] = zig(c, k + 1, steps, startX, ceiling, cx, strikeY)
      const t = (v1 - v0) * steps
      const ex = x0 + (x1 - x0) * t
      const ey = y0 + (y1 - y0) * t
      g.softLine(x0 - 1, y0, ex - 1, ey, BOLT_EDGE, a)
      g.softLine(x0 + 1, y0, ex + 1, ey, BOLT_EDGE, a)
      g.softLine(x0, y0 - 1, ex, ey - 1, BOLT_GLOW, a)
      g.softLine(x0, y0, ex, ey, WHITE, a)
    }
  }
  // where it strikes: short sparks out, then smoke round the cloud as it appears
  const q = (u - 0.3) / 0.3
  if (q > 0 && q < 1)
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + 0.3
      const r0 = 3 + q * 4
      const r1 = 5 + q * 9
      g.softLine(cx + Math.cos(ang) * r0, strikeY + Math.sin(ang) * r0, cx + Math.cos(ang) * r1, strikeY + Math.sin(ang) * r1, BOLT_GLOW, 0.9 * (1 - q))
    }
  smoke(g, c, (u - 0.34) / 0.66)
}

/** The bolt's `k`th corner of `steps`, from (x0, y0) to (x1, y1): either side of the straight line in turn, ending on the strike. */
function zig(c: ArrivingCloud, k: number, steps: number, x0: number, y0: number, x1: number, y1: number): [number, number] {
  const v = k / steps
  const x = x0 + (x1 - x0) * v
  const y = y0 + (y1 - y0) * v
  if (k === 0 || k >= steps) return [x, y]
  return [x + (k % 2 ? 1 : -1) * (2 + hash01(c.id, k) * 3), y]
}

/** Puffs of smoke round the cloud's sides and bottom, `q` 0 to 1 through, growing and fading. */
function smoke(g: Paint, c: ArrivingCloud, q: number): void {
  if (q <= 0 || q >= 1) return
  const cx = c.homeX + c.w / 2
  const cy = c.homeY + c.h * 0.7
  for (let k = 0; k < 7; k++) {
    const ang = Math.PI * (0.05 + (k / 6) * 0.9)
    const rad = c.w * 0.36 + q * 8
    const x = cx + Math.cos(ang) * rad * (k % 2 ? 1 : -1)
    const y = cy + Math.sin(ang) * 4 - q * 6
    g.softDisc(x, y, 2.5 + q * 2.5, SMOKE, (1 - q) * 0.6)
    g.softDisc(x, y - 1, 1.5 + q * 2, SMOKE_LIGHT, (1 - q) * 0.7)
  }
}

/** A striped canopy behind the watcher's head on its lines; once it lands, the canopy folds down and fades away. */
function parachute(g: Paint, c: ArrivingCloud, x: number, y: number, u: number): void {
  const away = clamp01((u - 0.85) / 0.15)
  canopy(g, x + c.w / 2, y + 9 + away * 6, c, 1 - away * 0.7, 1 - away)
}

/** The canopy: its rim at `base`, rising behind the watcher's head (the cloud, drawn over it, hides its middle). */
function canopy(g: Paint, cx: number, base: number, c: ArrivingCloud, fold: number, a: number): void {
  if (a <= 0) return
  const rx = Math.round(c.w * 0.56)
  const ry = 13 * fold
  // the lines down to the cloud's sides first (behind the cloud, which hides their ends)
  for (const k of [-1, -0.5, 0.5, 1]) g.softLine(cx + k * rx, base, cx + k * c.w * 0.3, base + c.h * 0.42, STRING, 0.9 * a)
  for (let dx = -rx - 1; dx <= rx + 1; dx++) {
    const top = -ry * Math.sqrt(Math.max(0, 1 - (dx / (rx + 1)) ** 2))
    for (let dy = Math.floor(top) - 1; dy <= 1; dy++) {
      const inside = Math.abs(dx) <= rx && dy >= Math.floor(-ry * Math.sqrt(Math.max(0, 1 - (dx / rx) ** 2))) && dy <= 0
      if (inside) g.soft(cx + dx, base + dy, CANOPY[Math.floor(((dx + rx) / (rx * 2 + 1)) * 5) % 2]!, a)
      else g.soft(cx + dx, base + dy, NIGHT, a)
    }
  }
}

/** The rocket under the cloud with its flame, and a trail of smoke behind; at the end it's gone in a puff. */
function rocket(g: Paint, c: ArrivingCloud, x: number, y: number, u: number, arrivedAt: number, geo: ArrivalGeo): void {
  const ms = ENTRANCE_MS.rocket
  if (u < 0.7) {
    // which way it's going, from where it was a moment ago
    const before = arrivalPose('rocket', arrivedAt, arrivedAt + Math.max(0, u - 0.03) * ms, false, geo)
    const vx = x - (c.homeX + before.dx)
    const vy = y - (c.homeY + before.dy)
    const ang = Math.hypot(vx, vy) < 0.01 ? -0.4 : Math.atan2(vy, vx)
    // under the cloud, but never below the band
    const low = (top: number) => Math.min(top + c.h - 2, geo.floor - 4)
    const rx = x + c.w / 2
    const ry = low(y)
    // smoke left behind along the way
    for (let k = 1; k <= 6; k++) {
      const p = arrivalPose('rocket', arrivedAt, arrivedAt + Math.max(0, u - k * 0.05) * ms, false, geo)
      const age = k / 7
      g.softDisc(c.homeX + p.dx + c.w / 2, low(c.homeY + p.dy), 1.5 + age * 3, SMOKE, 0.55 * (1 - age))
    }
    const fx = rx - Math.cos(ang) * 8
    const fy = ry - Math.sin(ang) * 8
    g.softDisc(fx, fy, 2.6, FLAME, 0.95)
    g.softDisc(fx + Math.cos(ang) * 1.5, fy + Math.sin(ang) * 1.5, 1.6, FLAME_HOT, 1)
    g.blitC(turnOf(ROCKET_TURNS, ang), rx, ry)
    return
  }
  // landed: the rocket's gone in a ring of puffs round the cloud's bottom
  const q = (u - 0.7) / 0.4
  if (q >= 1) return
  const cx = c.homeX + c.w / 2
  for (let k = 0; k < 7; k++) {
    const ang = Math.PI * (0.05 + (k / 6) * 0.9)
    const rad = c.w * 0.3 + q * 10
    const px = cx + Math.cos(ang) * rad * (k % 2 ? 1 : -1)
    const py = c.homeY + c.h * 0.92 + Math.sin(ang) * 3 - q * 2
    g.softDisc(px, py, 3 - q * 1.5, SMOKE, (1 - q) * 0.7)
    g.softDisc(px, py - 1, 2.4 - q * 1.2, SMOKE_LIGHT, (1 - q) * 0.9)
  }
}

/** The blue rainbow, arcing out from its left foot over the top and down to where the cloud lands, then fading. */
function rainbow(g: Paint, c: ArrivingCloud, u: number, geo: ArrivalGeo): void {
  const grow = easeInOut(u / 0.3)
  const a = u < 0.75 ? 0.9 : 0.9 * (1 - clamp01((u - 0.75) / 0.25))
  if (a <= 0) return
  rainbowArc(g, c, Math.PI + grow * Math.PI, a, geo)
}

function rainbowArc(g: Paint, c: ArrivingCloud, to: number, a: number, geo: ArrivalGeo): void {
  const { rx, ry } = rainbowSize(geo)
  // the cloud's bottom middle rides the arc down its far side, so the arc's middle is that far left of where it lands
  const cx = c.homeX + c.w / 2 - rx
  const cy = c.homeY + c.h * 0.93
  RAINBOW.forEach((col, i) => g.softArc(cx, cy, rx - 1 - i, ry - 1 - i, Math.PI, to, P(col), a))
}

/** What an entrance leaves as a still picture under Reduce Motion: nothing moves, nothing flashes. */
function stillEntrance(g: Paint, c: ArrivingCloud, entrance: SkyEntrance, geo: ArrivalGeo): void {
  switch (entrance) {
    case 'lightning':
      g.blitC(BOLT, c.homeX + c.w + 3, c.homeY + c.h * 0.3)
      break
    case 'parachute':
      canopy(g, c.homeX + c.w / 2, c.homeY + 9, c, 1, 1)
      break
    case 'rocket': {
      const ang = -0.5
      const rx = c.homeX + c.w / 2
      const ry = Math.min(c.homeY + c.h - 2, geo.floor - 4)
      g.softDisc(rx - Math.cos(ang) * 8, ry - Math.sin(ang) * 8, 2.6, FLAME, 0.95)
      g.blitC(turnOf(ROCKET_TURNS, ang), rx, ry)
      break
    }
    case 'rainbow':
      rainbowArc(g, c, Math.PI * 2, 0.9, geo)
      break
  }
}
