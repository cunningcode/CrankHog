// The dares on the Pixel Road (core/hogbucks/moments.ts, PR 4): what a friend's
// dare does on the rider's road, drawn round the riders as the gifts are
// (moments.ts calls these). Under them, what's on or beside the road: the wind's
// streaks and leaves and a tumbleweed, a surprise wall's ramp and chevrons,
// the paparazzi at the roadside, Sir Loin hitching a ride on the rack, the
// umbrella held into a gust, and the collector, a grey pig with his placard.
// Over them, what's on the rider: a bolt's x-ray and smoking helmet, the arcs
// crawling over the bike and its blue wheels, the lightning rod off their
// back, the mosquitoes round their head, sweat flying, a jersey flapping, a
// failed dare's tiny rain cloud and a ridden one's coins. What flies between a
// cloud and the rider (the bolt itself, its one small flash) is the sky's
// (sky-dares.ts); the rider's own arms are the sprite's gestures.
//
// Pure: the same moments, clock and stage always draw the same pixels. Under
// Reduce Motion (`still`) nothing moves or flashes: each dare is one still
// picture (a bolt symbol over the rider, the streaks held, the ramp up, the
// collector standing with his placard), and nothing pulses.
import { arcsNow, collectorNow, collectorSign, hitchNow, MOSQUITO_RPM, paparazziNow, playing, riderGesture, stormEffort, stormNow, swarmNow, wallNow, windNow, type Moment } from '../hogbucks/moments'
import { hex, type Pixel } from './color'
import { BOLT_ICON, CHEVRON, COLLECTOR_SIGN, COLLECTOR_TROT, DARE_INK, LEAVES, PAPARAZZO_DOWN, PAPARAZZO_UP, PILLION_HOP, PILLION_WAVE, RAINCLOUD, SATCHEL, TUMBLEWEED, UMBRELLA_FLIP, UMBRELLA_HOLD, UMBRELLA_OPEN, type Figure } from './dare-props'
import { drawText, textWidth } from './font'
import type { MomentsStage, RoadMoments } from './moments'
import { hash, mod } from './noise'
import { coinAt, INK, turnOf, type Block } from './props'
import type { Raster } from './raster'
import { gestureArm, riderHead, type Vec } from './sprites'

const TAU = Math.PI * 2
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 3
const easeIn = (t: number): number => clamp01(t) ** 3
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const px = (c: string): Pixel => hex(c) >>> 0
/** An opacity in eighths, the way 16-bit colour maths blended. */
const eighths = (a: number): number => Math.round(clamp01(a) * 8) / 8

const WHITE = px('#ffffff')
const STREAK = px(DARE_INK.streak)
const SPARKLE = px(DARE_INK.sparkle)
const ARC = px(DARE_INK.arc)
const ARC_LIGHT = px(DARE_INK.arcLight)
const BONE = px(DARE_INK.bone)
const HAIR = px(DARE_INK.hair)
const ROD = px(DARE_INK.rod)
const ROD_DARK = px(DARE_INK.rodDark)
const ROD_TIP = px(DARE_INK.rodTip)
const BUG = px(DARE_INK.bug)
const WING = px(DARE_INK.wing)
const SWEAT = px(DARE_INK.sweat)
const DRIZZLE = px(DARE_INK.drizzle)
const RAMP = px(DARE_INK.ramp)
const RAMP_EDGE = px(DARE_INK.rampEdge)
const RAMP_LIP = px(DARE_INK.rampLip)
const RAMP_SHADE = px('#5b616b')
const WALL_LINE = px('#f4f4f0')
const SMOKE = px(INK.smoke)
const SMOKE_SHADE = px(INK.smokeShade)
const DUST = px('#e8d2a8')
const GOLD = px(INK.gold)
const GOLD_LIGHT = px(INK.goldLight)
const NIGHT_INK = px('#1b1d22')
const LEAF: readonly Pixel[] = LEAVES.map(px)
/** The wheels' hubs across the bike, rider space x. */
const WHEELS: readonly number[] = [-11, 11]
/** Sir Loin's wave on the rack, frame by frame: back, up, forward, up. */
const PILLION_SEQ: readonly number[] = [0, 1, 2, 1]

/** The moments' clock in seconds, frozen under Reduce Motion so every still picture holds. */
const clockS = (m: RoadMoments): number => (m.still ? 0 : m.now / 1000)

/** A rider-space point on screen, tilted with the bike round the wheels' contact and lifted with a standing rider. */
function at(s: MomentsStage, p: Vec): [number, number] {
  const cs = Math.cos(s.tilt)
  const sn = Math.sin(s.tilt)
  return [s.X + p[0] * cs - p[1] * sn, s.Y + p[0] * sn + p[1] * cs - s.bob]
}
const headAt = (s: MomentsStage): [number, number] => at(s, riderHead(s.standing))

/** A block's opaque pixels with its top left at (x, y). */
function blit(r: Raster, b: Block, x: number, y: number): void {
  const X = Math.round(x)
  const Y = Math.round(y)
  for (let j = 0; j < b.h; j++) {
    const ty = Y + j
    if (ty < 0 || ty >= r.h) continue
    for (let i = 0; i < b.w; i++) {
      const p = b.px[j * b.w + i]!
      if (p >>> 24 === 0) continue
      const tx = X + i
      if (tx < 0 || tx >= r.w) continue
      r.px[ty * r.w + tx] = p
    }
  }
}
const blitC = (r: Raster, b: Block, cx: number, cy: number): void => blit(r, b, Math.round(cx - b.w / 2), Math.round(cy - b.h / 2))
/** A figure with its anchor (feet, seat, handle) at (x, y). */
const blitAt = (r: Raster, f: Figure, x: number, y: number): void => blit(r, f, Math.round(x) - f.ax, Math.round(y) - f.ay)

/** A one-pixel line laid over what's there, see-through. */
function lineA(r: Raster, x0: number, y0: number, x1: number, y1: number, c: Pixel, a: number): void {
  if (a <= 0) return
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
  for (let k = 0; k <= n; k++) r.blendRect(lerp(x0, x1, k / n), lerp(y0, y1, k / n), 1, 1, c, a)
}
/** A solid one-pixel line. */
function line(r: Raster, x0: number, y0: number, x1: number, y1: number, c: Pixel): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
  for (let k = 0; k <= n; k++) r.set(lerp(x0, x1, k / n), lerp(y0, y1, k / n), c)
}
/** A ring of a circle, see-through. */
function ringA(r: Raster, cx: number, cy: number, rad: number, c: Pixel, a: number): void {
  const n = Math.max(8, Math.ceil(rad * 6))
  for (let k = 0; k < n; k++) {
    const t = (k / n) * TAU
    r.blendRect(cx + Math.cos(t) * rad, cy + Math.sin(t) * rad, 1, 1, c, a)
  }
}

/** A little four-point star of sparkle. */
function sparkle(r: Raster, x: number, y: number, size: number, c: Pixel = GOLD_LIGHT): void {
  r.set(x, y, WHITE)
  for (let k = 1; k <= size; k++) {
    r.set(x - k, y, c)
    r.set(x + k, y, c)
    r.set(x, y - k, c)
    r.set(x, y + k, c)
  }
}

/** A number from a moment's id: the same id always crackles and spins the same way. */
function idSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) % 100_000
}

/** The newest pass or fail of a dare (`dare` says which, or any) playing now. */
function ending(list: readonly Moment[], now: number, kind: 'pass' | 'fail'): { m: Moment; t: number; u: number } | null {
  const e = playing(list, kind, now)
  return e ? { m: e.m, t: e.p.t, u: e.p.u } : null
}

// Under the riders ----------------------------------------------------------------------------------------------------

/** The dares that happen on or beside the road, drawn before the riders so they never cover them. */
export function drawDaresUnder(r: Raster, m: RoadMoments, s: MomentsStage): void {
  wind(r, m, s)
  wall(r, m, s)
  paparazzi(r, m, s)
  hitch(r, m, s)
  collector(r, m, s)
}

/**
 * What the rider holds out in front of them, drawn straight after the coach in the far lane and before the rider (the
 * rider's arm goes over its handle): the umbrella into a headwind's gust.
 */
export function drawDaresBeforeRider(r: Raster, m: RoadMoments, s: MomentsStage): void {
  umbrella(r, m, s)
}

/** Where the umbrella's canopy is, screen px: the streaks split round it. */
const umbrellaMid = (s: MomentsStage): [number, number] => at(s, [26, -27])

/**
 * The wind (windNow): streaks and leaves blowing across behind the riders, the way it blows (a headwind from the front,
 * right to left; a tailwind from behind, with a gold sparkle), dust low along the road in a strong headwind, and one
 * tumbleweed rolling past. Under Reduce Motion the streaks and leaves hold still where they are.
 */
function wind(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const w = windNow(m.list, m.now, m.still)
  if (!w || w.amount <= 0) return
  const k = w.amount
  const dir = w.push
  const t = clockS(m)
  const W = r.w
  const tail = dir > 0
  const yTop = Math.max(8, s.Y - 96)
  const yBot = s.Y + 8
  const umb = !tail && playing(m.list, 'umbrella', m.now) !== null
  const [ux, uy] = umbrellaMid(s)
  const UR = 13
  const n = Math.round((6 + 30 * k) * (W / 384))
  for (let i = 0; i < n; i++) {
    let y = yTop + hash(i, 51) * (yBot - yTop)
    const sp = (220 + hash(i, 52) * 200) * (0.6 + 0.6 * k)
    const len = 5 + hash(i, 53) * 16 * k
    const span = W + len * 2 + 20
    const ph = mod(hash(i, 54) * span + t * sp, span)
    const x = tail ? ph - len : W + len - ph
    if (umb && x < ux + 4 && x > ux - 60 && Math.abs(y - uy) < UR + 3) {
      // split round the umbrella and closing again behind it
      const d = clamp01((ux + 4 - x) / 14) * (1 - clamp01((ux - 30 - x) / 30))
      y = y < uy ? lerp(y, uy - UR - 3, d) : lerp(y, uy + UR + 3, d)
    }
    const a = eighths(0.35 + 0.4 * k)
    const c = tail ? SPARKLE : STREAK
    r.blendRect(tail ? x - len : x, y, len, 1, c, a)
    if (len > 12) r.blendRect(tail ? x - len * 0.7 - 3 : x + 3, y + 1, len * 0.7, 1, c, eighths(a * 0.5))
    if (tail && i % 3 === 0) {
      // a twinkle that swells and fades over a few seconds, never a blink (held under Reduce Motion)
      const tw = m.still ? 0.5 : 0.5 - 0.5 * Math.cos(TAU * (t / 2.6 + hash(i, 55)))
      r.blendRect(x, y - 1, 1, 1, WHITE, eighths(tw))
      r.blendRect(x, y + 1, 1, 1, WHITE, eighths(tw))
    }
  }
  // leaves tumbling along
  const nl = Math.round(3 + 8 * k)
  for (let i = 0; i < nl; i++) {
    const sp = (110 + hash(i, 61) * 90) * (0.5 + k)
    const span = W + 30
    const ph = mod(hash(i, 62) * span + t * sp, span)
    const x = tail ? ph - 10 : W + 10 - ph
    const y = yTop + 30 + hash(i, 63) * (yBot - yTop - 30) + (m.still ? 0 : Math.sin(t * 4 + i * 2) * 5)
    const c = LEAF[i % LEAF.length]!
    const f = m.still ? 0 : mod(Math.floor(t * 8 + i), 4)
    r.set(x, y, c)
    r.set(x + (f === 0 ? 1 : f === 2 ? -1 : 0), y + (f === 1 ? 1 : f === 3 ? -1 : 0), c)
  }
  if (tail) return
  // dust low along the road in a strong headwind
  if (k > 0.5) {
    const nd = Math.round(10 * (k - 0.5) * 2)
    for (let i = 0; i < nd; i++) {
      const sp = 260 + hash(i, 71) * 140
      const span = W + 30
      const ph = mod(hash(i, 72) * span + t * sp, span)
      const x = W + 10 - ph
      const y = s.roadTop(Math.max(0, Math.min(W - 1, Math.round(x)))) + 2 + hash(i, 73) * 8
      r.blendDisc(x, y, 2 + hash(i, 74) * 2, DUST, eighths(0.35 * k))
    }
  }
  // one tumbleweed rolls past, four seconds into the effort, in the far lane
  const h = playing(m.list, 'headwind', m.now)
  if (!m.still && h && h.p.phase === 'effort') {
    const u = (h.p.t - 4) / 3.2
    if (u > 0 && u < 1) {
      const x = lerp(W + 12, -12, u)
      const gy = s.roadTop(Math.max(0, Math.min(W - 1, Math.round(x)))) + 5
      blitC(r, turnOf(TUMBLEWEED, -u * 40), x, gy - 5 - Math.abs(Math.sin(u * 22)) * 7)
    }
  }
}

/** Where a surprise wall's ramp starts, art px ahead of the rider's wheels, how long its slope is, and its flat top. */
const WALL_AHEAD = 34
const WALL_RISE = 28
const WALL_TOP = 70
/** How high the ramp stands at its top, art px. */
const WALL_H = 26

/**
 * A surprise wall: a ramp rising out of the road ahead of the rider (wallNow), its lip in hazard yellow, with chevron
 * boards at the roadside pointing up it. Ahead of the rider's wheels, so it never covers them; drawn under the cast, so
 * the coach rides in front of it. Under Reduce Motion it simply stands there.
 */
function wall(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const k = wallNow(m.list, m.now, m.still)
  if (k <= 0) return
  const H = Math.round(WALL_H * easeOut(k))
  const x0 = s.X + WALL_AHEAD
  for (let x = x0; x < x0 + WALL_RISE + WALL_TOP && x < r.w; x++) {
    if (x < 0) continue
    const h = x < x0 + WALL_RISE ? Math.round((H * (x - x0)) / WALL_RISE) : H
    if (h <= 0) continue
    const base = Math.round(s.roadTop(x) + 12)
    const top = base - h
    r.rect(x, top, 1, h, x < x0 + WALL_RISE ? RAMP : RAMP_SHADE)
    r.set(x, top, x < x0 + WALL_RISE ? RAMP_EDGE : RAMP)
    // the lip at the top of the slope, striped yellow and black
    if (x >= x0 + WALL_RISE - 3 && x < x0 + WALL_RISE + 1) r.rect(x, top, 1, 2, mod(x, 2) === 0 ? RAMP_LIP : NIGHT_INK)
  }
  // a white line up the slope's edge, so it reads at a glance
  for (let x = x0; x < x0 + WALL_RISE; x++) {
    const h = Math.round((H * (x - x0)) / WALL_RISE)
    if (h > 1) r.set(x, Math.round(s.roadTop(Math.max(0, Math.min(r.w - 1, x))) + 12) - h + 1, WALL_LINE)
  }
  // chevron boards in the verge beyond the road, up the far side of the wall (clear of the coach riding alongside)
  for (let i = 0; i < 3; i++) {
    const bx = x0 + WALL_RISE + 4 + i * 18
    if (bx < -8 || bx > r.w + 8) continue
    const ground = Math.round(s.roadTop(Math.max(0, Math.min(r.w - 1, bx))) - 1)
    const up = m.still ? 1 : easeOut(clamp01(k * 1.4 - i * 0.15))
    blit(r, CHEVRON, bx - (CHEVRON.w >> 1), ground - Math.round(CHEVRON.h * up) + 1)
  }
}

/**
 * The paparazzi: three photographers in the verge beyond the road, ahead of the rider and keeping pace with them, cameras
 * clear of the coach beside them, cameras coming up in turn; each flash a single small pop at its lens, spaced well apart (paparazziNow), never a strobe. Under
 * Reduce Motion they stand with their cameras up and nothing pops.
 */
function paparazzi(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const p = paparazziNow(m.list, m.now, m.still)
  if (!p) return
  for (let i = 0; i < 3; i++) {
    const x = Math.round(s.X + 64 + i * 24)
    if (x < -10 || x > r.w + 10) continue
    const ground = Math.round(s.roadTop(Math.max(0, Math.min(r.w - 1, x))) - 1)
    const up = m.still || p.who === i || mod(i + Math.floor(m.now / 1400), 2) === 0
    const f = up ? PAPARAZZO_UP : PAPARAZZO_DOWN
    blitAt(r, f, x, ground)
    if (up && p.who === i && p.flash > 0) {
      // one small pop at the lens: a white dot, a soft ring and four short rays, gone in FLASH_MS
      const lx = x + f.hx
      const ly = ground + f.hy
      r.blendDisc(lx, ly, 3, WHITE, eighths(0.8 * p.flash))
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + Math.PI / 4
        r.blendRect(lx + Math.cos(a) * 4, ly + Math.sin(a) * 4, 1, 1, WHITE, eighths(p.flash))
      }
    }
  }
}

/** Where Sir Loin sits, rider space: on a rack over the back wheel, behind the rider. */
const RACK: Vec = [-17, -16]

/**
 * Sir Loin hitching a ride (hitchNow): he hops up from the road behind onto a rack over the back wheel, rides along waving
 * at the clouds, and hops off as the dare ends. Behind the rider and drawn before them, so they're never covered; the only
 * pink on the road is his. Under Reduce Motion he sits on the rack, a hand up.
 */
function hitch(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const h = hitchNow(m.list, m.now)
  if (!h) return
  const [rx, ry] = at(s, RACK)
  // the rack under him, over the back wheel
  const [ax, ay] = at(s, [-21, -15])
  const [bx, by] = at(s, [-9, -15])
  line(r, ax, ay, bx, by, ROD_DARK)
  if (m.still) {
    blitAt(r, PILLION_WAVE[1]!, rx, ry)
    return
  }
  const roadX = s.X - 46
  const roadY = s.Y - 2
  if (h.phase === 'hop') {
    const u = easeOut(h.u)
    blitAt(r, PILLION_HOP, lerp(roadX, rx, u), lerp(roadY, ry, u) - Math.sin(h.u * Math.PI) * 18)
  } else if (h.phase === 'off') {
    const u = easeIn(h.u)
    blitAt(r, PILLION_HOP, lerp(rx, roadX - 30, u), lerp(ry, roadY, u) - Math.sin(h.u * Math.PI) * 14)
  } else {
    // a wave at the clouds: back, up, forward, up
    const k = PILLION_SEQ[mod(Math.floor(h.t * 4), 4)]!
    blitAt(r, PILLION_WAVE[k]!, rx, ry)
  }
}

/**
 * The umbrella (a counter to a headwind): it opens into the gust, turns inside out once, then holds, leaning with the
 * wind, the streaks splitting round it. Held from the bars out in front of the rider, so it's nearer than the far lane
 * (in front of the coach riding beside them, as the rider is) and under the rider's own arm. Under Reduce Motion it's
 * simply held up.
 */
function umbrella(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const u = playing(m.list, 'umbrella', m.now)
  if (!u) return
  const [hx, hy] = at(s, [12, -21])
  let f: Figure
  if (m.still) f = UMBRELLA_HOLD[0]!
  else if (u.p.phase === 'open') f = UMBRELLA_OPEN[Math.min(3, Math.floor(u.p.u * 4))]!
  else if (u.p.phase === 'flip') f = UMBRELLA_FLIP[Math.min(2, Math.floor(u.p.u * 3))]!
  else f = UMBRELLA_HOLD[mod(Math.floor(u.p.t * 3), 2)]!
  blitAt(r, f, hx, hy)
}

/** Where the collector stands to collect, art px behind the rider's wheels, in the far lane. */
const COLLECT_AT = 34

/** Where the collector is now, screen px (feet), and which picture: trotting in, holding up his placard, trotting off. */
function collectorSpot(m: RoadMoments, s: MomentsStage): { x: number; y: number; f: Figure; sign: boolean } | null {
  const c = collectorNow(m.list, m.now)
  if (!c) return null
  const y = s.Y - 5
  const stand = s.X - COLLECT_AT
  if (m.still) return { x: stand, y, f: COLLECTOR_SIGN[0]!, sign: true }
  const trot = COLLECTOR_TROT[mod(Math.floor(c.t * 8), 4)]!
  if (c.phase === 'in') return { x: lerp(s.X - 100, stand, easeOut(c.u)), y, f: trot, sign: false }
  if (c.phase === 'collect') return { x: stand, y, f: COLLECTOR_SIGN[mod(Math.floor(c.t * 2), 2)]!, sign: true }
  return { x: lerp(stand, s.X + 150, easeIn(c.u)), y, f: trot, sign: false }
}

/**
 * The collector: a grey pig in a green waistcoat and a bowler hat, clipboard under his arm, trots in from behind in the far
 * lane, holds up a placard saying what was paid ("PAID 50") while the coins hop into his satchel, then trots off ahead,
 * passing behind the rider. Drawn before the riders, so he never covers them. Under Reduce Motion he stands behind the
 * rider with his placard up.
 */
function collector(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const c = collectorNow(m.list, m.now)
  const spot = collectorSpot(m, s)
  if (!c || !spot) return
  blitAt(r, spot.f, spot.x, spot.y)
  if (!spot.sign) return
  // the placard on a stick from his raised hand
  const text = collectorSign(c.amount)
  const w = textWidth(text) + 6
  const h = 9
  const hx = Math.round(spot.x + spot.f.hx)
  const hy = Math.round(spot.y + spot.f.hy)
  const x = hx - Math.round(w / 2)
  const y = hy - 4 - h
  r.rect(hx, y + h, 1, 5, px('#7a5230'))
  r.rect(x - 1, y - 1, w + 2, h + 2, NIGHT_INK)
  r.rect(x, y, w, h, px('#f4f4f0'))
  r.rect(x, y + h - 1, w, 1, px('#c9ccd1'))
  drawText(r, text, x + 3, y + 2, NIGHT_INK)
}

// Over the riders -----------------------------------------------------------------------------------------------------

/** What's on the rider, drawn after them: a bolt's x-ray, arcs, the rod, mosquitoes, sweat, a dare's end. */
export function drawDaresOver(r: Raster, m: RoadMoments, s: MomentsStage): void {
  bolt(r, m, s)
  rod(r, m, s)
  mosquitoes(r, m, s)
  sweat(r, m, s)
  flap(r, m, s)
  passed(r, m, s)
  failed(r, m, s)
  collected(r, m, s)
}

/** The points on a road bike's frame an arc can jump between, rider space. */
const ARC_PTS: readonly Vec[] = [
  [-11, -7],
  [-5, -19],
  [7, -18],
  [8, -14],
  [11, -7],
  [-1, -6],
  [-8, -13],
  [4, -12],
]

/**
 * A bolt (a dare's, or one of the storm's) on the rider: through the strike, a cartoon x-ray (white bones, arms stiff,
 * hair on end), then a smoking helmet a few seconds; through the effort, arcs crawling over the bike (each holding its
 * ends a while and fading in and out, never blinking), both wheels glowing blue and sparks streaming off the back wheel;
 * in its pass the arcs run down into the road and a little puff goes up off it. Under Reduce Motion: a bolt symbol over
 * the rider for as long as it plays, the wheels glowing, and nothing moving.
 */
function bolt(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const b = playing(m.list, 'bolt', m.now)
  const storm = stormNow(m.list, m.now, m.still)
  const pass = ending(m.list, m.now, 'pass')
  const grounding = pass && pass.m.dare === 'bolt' ? pass : null
  if (!b && !storm && !grounding) return
  const [hx, hy] = headAt(s)
  if (m.still) {
    if (b || storm) blitC(r, BOLT_ICON, hx, hy - 13)
    const a = arcsNow(m.list, m.now, true)
    if (a > 0) wheelsGlow(r, s, 1)
    return
  }
  const g = riderGesture(m.list, m.now)
  if (g?.kind === 'zapped') xray(r, s, g.u)
  // a few seconds of smoke off the helmet after a strike
  let smoke = 0
  if (b && b.p.phase === 'effort' && b.p.t < 2.6) smoke = 1 - b.p.t / 2.6
  if (b && b.p.phase === 'strike' && b.p.u > 0.4) smoke = 1
  const se = stormEffort(m.list, m.now)
  if (se && se.u < 0.26) smoke = Math.max(smoke, 1 - se.u / 0.26)
  if (smoke > 0) helmetSmoke(r, hx, hy, m.now / 1000, smoke)
  const a = arcsNow(m.list, m.now, false)
  const seed = idSeed((b?.m ?? storm?.from ?? grounding?.m)!.id)
  if (a > 0) {
    wheelsGlow(r, s, a)
    arcs(r, s, m.now / 1000, seed, a, 0)
    sparks(r, s, m.now / 1000, a)
  }
  if (grounding) {
    const t = grounding.t
    if (t < 0.7) arcs(r, s, m.now / 1000, seed, 1 - t / 0.7, t / 0.7)
    else if (t < 1.5) {
      // a little grounded puff off the road under each wheel
      const u = (t - 0.7) / 0.8
      for (const wx of WHEELS) {
        const [x, y] = at(s, [wx, 0])
        for (let i = 0; i < 4; i++) {
          const ang = Math.PI * (1.1 + (i / 3) * 0.8)
          r.blendDisc(x + Math.cos(ang) * (2 + u * 6), y - 1 + Math.sin(ang) * (1 + u * 3), 1.5 + u * 1.5, SMOKE, eighths(0.7 * (1 - u)))
        }
      }
    }
  }
}

/** The cartoon x-ray of a strike: white bones over the rider, arms stiff, a skull, and hair standing on end. */
function xray(r: Raster, s: MomentsStage, u: number): void {
  const st = s.standing
  const hip = at(s, st ? [0, -26] : [-5, -23])
  const sh = at(s, st ? [8, -31] : [5, -31])
  const [hx, hy] = headAt(s)
  // the spine and three ribs across it
  line(r, hip[0], hip[1], sh[0], sh[1], BONE)
  for (let k = 1; k <= 3; k++) {
    const t = k / 4
    const x = lerp(hip[0], sh[0], t)
    const y = lerp(hip[1], sh[1], t)
    line(r, x - 1, y - 2, x + 1, y + 2, BONE)
  }
  // the pelvis, and down the near leg
  line(r, hip[0] - 1, hip[1], hip[0] + 2, hip[1] + 1, BONE)
  const knee = at(s, st ? [6, -16] : [1, -15])
  line(r, hip[0], hip[1], knee[0], knee[1], BONE)
  // the arms, stiff
  const arm = gestureArm('zap', st)
  if (arm) {
    const e = at(s, arm.elbow)
    const h = at(s, arm.hand)
    line(r, sh[0], sh[1], e[0], e[1], BONE)
    line(r, e[0], e[1], h[0], h[1], BONE)
  }
  // the skull, its eyes dark, under the helmet
  ringA(r, hx, hy, 2.6, BONE, 1)
  r.set(hx + 1, hy - 1, NIGHT_INK)
  r.set(hx + 2, hy, NIGHT_INK)
  // hair standing on end, a little more as the strike goes on
  const len = 3 + Math.round(u * 3)
  for (let k = -2; k <= 2; k++) {
    const a = -Math.PI / 2 + k * 0.38
    line(r, hx + k, hy - 5, hx + k + Math.cos(a) * len, hy - 5 + Math.sin(a) * len, HAIR)
  }
}

/** Smoke curling up off the helmet: three puffs rising and thinning, `k` how much is left. */
function helmetSmoke(r: Raster, hx: number, hy: number, t: number, k: number): void {
  for (let i = 0; i < 3; i++) {
    const ph = mod(t * 0.8 + i / 3, 1)
    const x = hx - 1 - ph * 5 + Math.sin(t * 2 + i) * 1
    const y = hy - 6 - ph * 14
    const a = eighths((1 - ph) * 0.75 * k)
    r.blendDisc(x + 1, y + 1, 1.5 + ph * 2, SMOKE_SHADE, a)
    r.blendDisc(x, y, 1 + ph * 2, SMOKE, a)
  }
}

/** Both wheels glowing electric blue: a soft halo and a bright rim. */
function wheelsGlow(r: Raster, s: MomentsStage, k: number): void {
  for (const wx of WHEELS) {
    const [x, y] = at(s, [wx, -7])
    r.blendDisc(x, y, 9, ARC, eighths(0.2 * k))
    ringA(r, x, y, 7.5, ARC_LIGHT, eighths(0.75 * k))
  }
}

/**
 * Arcs crawling over the bike: four at a time, each jumping between two points on the frame and holding them for most of
 * a second while it fades in and out, its middle wandering smoothly. `down` 0 to 1 drains them into the road.
 */
function arcs(r: Raster, s: MomentsStage, t: number, seed: number, k: number, down: number): void {
  if (k <= 0) return
  for (let i = 0; i < 4; i++) {
    const cyc = t / 0.9 + i * 0.25
    const ci = Math.floor(cyc)
    const fade = Math.sin((cyc - ci) * Math.PI)
    const a = Math.floor(hash(seed + ci, i) * ARC_PTS.length)
    const b = Math.floor(hash(seed + ci, i + 7) * ARC_PTS.length)
    if (a === b) continue
    const kk = k * fade
    const pa = ARC_PTS[a]!
    const pb = ARC_PTS[b]!
    const [x0, y0] = at(s, [pa[0], lerp(pa[1], 0, down)])
    const [x1, y1] = at(s, [pb[0], lerp(pb[1], 0, down)])
    const mx = (x0 + x1) / 2 + Math.sin(t * 7 + i * 2.1) * 2.5
    const my = (y0 + y1) / 2 + Math.cos(t * 6 + i * 1.7) * 2.5
    lineA(r, x0, y0, mx, my, ARC, eighths(0.5 * kk))
    lineA(r, mx, my, x1, y1, ARC, eighths(0.5 * kk))
    lineA(r, x0, y0 - 1, mx, my - 1, WHITE, eighths(kk))
    lineA(r, mx, my - 1, x1, y1 - 1, WHITE, eighths(kk))
  }
}

/** Sparks streaming back off the back wheel, each on its own arc. */
function sparks(r: Raster, s: MomentsStage, t: number, k: number): void {
  const [rx, ry] = at(s, [-11, -2])
  for (let i = 0; i < 6; i++) {
    const ph = mod(t * 1.6 + i / 6, 1)
    const x = rx - 3 - ph * 30
    const y = ry - Math.sin(ph * Math.PI) * 12 + ph * 6
    if (ph < 0.9) r.blendRect(x, y, 1, 1, i % 2 ? GOLD_LIGHT : ARC_LIGHT, eighths(k * (1 - ph)))
  }
}

/** Where the lightning rod's tip is, rider space: off the rider's back, well over their head. */
export const ROD_TIP_AT: Vec = [-7, -50]

/** The lightning rod: up off the rider's back, its tip well over their head, for as long as the bolt it catches plays. */
function rod(r: Raster, m: RoadMoments, s: MomentsStage): void {
  if (!playing(m.list, 'rod', m.now)) return
  const [bx, by] = at(s, [-4, -27])
  const [tx, ty] = at(s, ROD_TIP_AT)
  line(r, bx, by, tx, ty, ROD)
  line(r, bx + 1, by, tx + 1, ty, ROD_DARK)
  r.rect(Math.round(bx) - 1, Math.round(by), 3, 2, ROD_DARK)
  r.disc(tx, ty - 1, 1.5, ROD_TIP)
}

/**
 * The mosquitoes (swarmNow): a cloud of buzzing bugs round the rider's head, falling behind as the legs spin up to
 * MOSQUITO_RPM and catching up below it. Under Reduce Motion they hang round the head, still.
 */
function mosquitoes(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const k = swarmNow(m.list, m.now, m.still)
  if (k === null) return
  const failedIt = ending(m.list, m.now, 'fail')?.m.dare === 'mosquito'
  const [hx, hy] = headAt(s)
  const cad = m.cadence ?? 0
  // behind, smoothly: nothing at 85 rpm, all the way at MOSQUITO_RPM
  const behind = failedIt || m.still ? 0 : clamp01((cad - (MOSQUITO_RPM - 15)) / 15)
  const cx = hx + 2 - behind * 22
  const cy = hy - 3 + behind * 2
  const t = clockS(m)
  const n = Math.round(9 * k)
  for (let i = 0; i < n; i++) {
    const ang = t * (5 + (i % 4)) + i * 0.7
    const rad = 6 + (i % 3) * 2 + behind * 2
    const x = cx + Math.cos(ang) * rad
    const y = cy + Math.sin(ang * 1.3) * rad * 0.6
    r.set(x, y, BUG)
    r.set(x, y - 1, WING)
  }
}

/** Sweat flying back off the rider's head: up a wall, straining with Sir Loin aboard. Under Reduce Motion, one drop beside them. */
function sweat(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const g = riderGesture(m.list, m.now)
  if (g?.kind !== 'stand' && g?.kind !== 'strain') return
  const [hx, hy] = headAt(s)
  if (m.still) {
    r.set(hx - 5, hy - 2, SWEAT)
    r.set(hx - 5, hy - 1, SWEAT)
    return
  }
  const t = m.now / 1000
  for (let i = 0; i < 3; i++) {
    const ph = mod(t * 1.4 + i / 3, 1)
    const x = hx - 2 - ph * 16
    const y = hy - 2 - Math.sin(ph * Math.PI) * 8 + ph * 10
    r.set(x, y, SWEAT)
    if (ph < 0.6) r.set(x, y + 1, SWEAT)
  }
}

/** The rider's jersey flapping off their back into a headwind (its own colour, read off the sprite). Still under Reduce Motion. */
function flap(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const g = riderGesture(m.list, m.now)
  if (g?.kind !== 'tuck') return
  const [jx, jy] = at(s, s.standing ? [4, -28] : [0, -27])
  const X = Math.round(jx)
  const Y = Math.round(jy)
  if (X < 0 || Y < 0 || X >= r.w || Y >= r.h) return
  const c = r.get(X, Y)
  if (c >>> 24 === 0) return
  const f = m.still ? 0 : mod(Math.floor((m.now / 1000) * 7), 2)
  const hip = at(s, s.standing ? [0, -26] : [-5, -23])
  for (let i = 0; i < 3; i++) r.set(hip[0] - 2 - i, hip[1] - 3 + i * 0.5 - (f && i === 2 ? 1 : 0), c)
}

/** Where the rider's back pocket is, rider space: where coins go in and come out. */
const POCKET = (standing: boolean): Vec => (standing ? [0, -25] : [-3, -24])

/**
 * A dare ridden (`pass`, any dare): coins from the sender drop into the rider's back pocket with a sparkle (a bolt's also
 * runs its arcs into the road first, in bolt()). Hitched Sir Loin hops off in hitch(). Under Reduce Motion, a coin over
 * their back.
 */
function passed(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const p = ending(m.list, m.now, 'pass')
  if (!p) return
  const pocket = at(s, POCKET(s.standing))
  if (m.still) {
    blitC(r, coinAt(0), pocket[0], pocket[1] - 12)
    sparkle(r, Math.round(pocket[0]) + 5, Math.round(pocket[1]) - 15, 1)
    return
  }
  const t = p.t - (p.m.dare === 'bolt' ? 0.9 : 0.5)
  if (t <= 0) return
  for (let i = 0; i < 5; i++) {
    const k = (t - i * 0.12) / 0.45
    if (k <= 0 || k >= 1) continue
    blitC(r, coinAt(t + i * 0.2), pocket[0] - 6 + i * 3 + Math.sin(i) * 2, lerp(pocket[1] - 22, pocket[1], easeIn(k)))
  }
  if (t > 0.3 && t < 0.85) sparkle(r, Math.round(pocket[0]), Math.round(pocket[1]) - 2, t < 0.55 ? 2 : 1)
}

/**
 * A dare failed (`fail`, any dare): a tiny rain cloud comes over the rider's head and drizzles on them as they slump (the
 * slump and a swat are the sprite's). Under Reduce Motion, the cloud with its drops held.
 */
function failed(r: Raster, m: RoadMoments, s: MomentsStage): void {
  const f = ending(m.list, m.now, 'fail')
  if (!f) return
  const [hx, hy] = headAt(s)
  const k = m.still ? 1 : Math.min(1, f.t / 0.3)
  const cy = hy - 15 - (1 - k) * 8
  blitC(r, RAINCLOUD, hx, cy)
  const t = m.still ? 0 : f.t
  for (let i = 0; i < 6; i++) {
    const dy = mod(t * 40 + i * 5, 12)
    r.set(hx - 5 + i * 2, cy + 4 + dy, DRIZZLE)
    r.set(hx - 5 + i * 2, cy + 5 + dy, DRIZZLE)
  }
}

/** The coins hopping from the rider's pocket into the collector's satchel while he holds up his placard. */
function collected(r: Raster, m: RoadMoments, s: MomentsStage): void {
  if (m.still) return
  const c = collectorNow(m.list, m.now)
  if (!c || c.phase !== 'collect') return
  const spot = collectorSpot(m, s)
  if (!spot) return
  const [px0, py0] = at(s, POCKET(s.standing))
  const bx = spot.x + SATCHEL[0]
  const by = spot.y + SATCHEL[1]
  for (let i = 0; i < 4; i++) {
    const u = (c.t - 0.2 - i * 0.3) / 0.55
    if (u <= 0 || u >= 1) continue
    blitC(r, coinAt(c.t + i * 0.2), lerp(px0, bx, u), lerp(py0, by, u) - Math.sin(u * Math.PI) * 14)
  }
  if (c.t > 0.5 && c.t < 1.6) r.set(bx, by - 3, GOLD)
}
