// Your road on the Pixel Road (the shop's road packs, core/hogbucks/road.ts):
// a meteor shower, fireworks for finished intervals, fans on the steep bits, a
// mariachi band at each summit, and the moon's surface. Scenery only, on the
// rider's own screen: nothing here touches the grade, the trainer or speed.
// Every pack is drawn behind the riders (they're drawn after it), so nothing
// covers them, the coach or Sir Loin; nothing flashes (bursts and meteors fade
// in and out), and under Reduce Motion nothing moves: what's timed by `animS`
// freezes with it, and fireworks become a still symbol.
import { hash, mod, smooth, clamp, fbm, vnoise } from './noise'
import { hex, mix, type Pixel } from './color'
import { drawText, textWidth } from './font'
import { BAND, HORIZON, MID_BASE, OBJ_BASE, ROAD_BASE } from './layout'
import { BRAND, type Palette } from './palettes'
import type { Raster } from './raster'
import { PX_PER_M, type RoadShape } from './road'

/** What the shop's road packs add to a frame (SceneInput.packs). */
export interface ScenePacks {
  /** Golden hour, whatever the clock says. */
  sunset?: boolean
  /** The moon's surface, Earth in the sky and slow dust. */
  moon?: boolean
  /** A meteor shower overhead. */
  meteors?: boolean
  /** Snow lying on the ground beside the road (the snow pack), as thick as it's falling. */
  snowLies?: boolean
  /** The sandstorm pack: the blown sand thicker and nearer than the canyon's dust. */
  storm?: boolean
  /** Fans on the steep bits, holding up these names (core/hogbucks/road.ts signNames); null or left out for none. */
  crowd?: readonly string[] | null
  /** A band at each summit. */
  mariachi?: boolean
  /** Fireworks going off: each burst's age, s, and its number (where it goes and its colour). */
  bursts?: readonly Burst[]
  /** Reduce Motion: fireworks are a still symbol (the rest is frozen by `animS`). */
  still?: boolean
}

export interface Burst {
  ageS: number
  n: number
}

/** How long a burst lasts, s: the rocket up, then the shell opening and fading. */
export const BURST_RISE_S = 0.6
export const BURST_S = 3
/** Under Reduce Motion, how long the still symbol stands for a burst, s. */
export const BURST_STILL_S = 4
/** Fans stand where the road is at least this steep (the grade the riders stand up at). */
export const CROWD_PCT = 4.5

const NIGHT = hex(BRAND.night)
const round8 = (a: number) => Math.round(clamp(a, 0, 1) * 8) / 8

/** Every colour the packs bring (besides the palettes'), for the colour test: none of them pink. */
export const PACK_COLOURS = {
  shirts: ['#f2c83a', '#e8782e', '#3f9a4a', '#2a9a9a', '#6a4ab0', '#eeeeee', '#3a4a6a', '#c8a050'],
  trousers: ['#3a4458', '#2a2c34', '#6a5a40', '#4a5a3a'],
  skin: ['#f0c8a0', '#d8a070', '#a87048', '#7a4e30'],
  hair: ['#2a2018', '#6a4020', '#c8a050', '#8a8a8a'],
  sign: '#f4f0e2',
  charro: '#1c1c22',
  silver: '#d8dce4',
  gold: '#f0c040',
  straw: '#e8dcb0',
  wood: '#a0682e',
  woodDark: '#7a4a20',
  fireworks: ['#ffd25a', '#7ad0ff', '#8fe07a', '#fff6e0', '#ffa24a'],
  meteorDay: ['#fff4d0', '#ffb050'],
  meteorNight: ['#fffbe8', '#bcd8ff'],
  earth: ['#2f6fd0', '#4f9a4a', '#c8b070', '#f4f6fa', '#8ec8ff'],
  dust: '#e4e6ec',
} as const

const px = (h: string) => hex(h)
const C = {
  shirts: PACK_COLOURS.shirts.map(px),
  trousers: PACK_COLOURS.trousers.map(px),
  skin: PACK_COLOURS.skin.map(px),
  hair: PACK_COLOURS.hair.map(px),
  sign: px(PACK_COLOURS.sign),
  charro: px(PACK_COLOURS.charro),
  silver: px(PACK_COLOURS.silver),
  gold: px(PACK_COLOURS.gold),
  straw: px(PACK_COLOURS.straw),
  wood: px(PACK_COLOURS.wood),
  woodDark: px(PACK_COLOURS.woodDark),
  fireworks: PACK_COLOURS.fireworks.map(px),
  meteorDay: PACK_COLOURS.meteorDay.map(px),
  meteorNight: PACK_COLOURS.meteorNight.map(px),
  earth: PACK_COLOURS.earth.map(px),
  dust: px(PACK_COLOURS.dust),
}

const pickOf = <T>(xs: readonly T[], h: number): T => xs[Math.min(xs.length - 1, Math.floor(h * xs.length))]!

// ---------- the sky ----------

/** A meteor shower: streaks that fade in, cross a stretch of sky and fade out, a few at a time, never a flash. */
export function drawMeteors(r: Raster, t: number, night: number, ceiling = HORIZON - 30): void {
  const AW = r.w
  const head = mix(C.meteorDay[0]!, C.meteorNight[0]!, night)
  const tail = mix(C.meteorDay[1]!, C.meteorNight[1]!, night)
  const LIFE = 2
  for (let k = 0; k < 10; k++) {
    const period = 3.2 + hash(k, 731) * 4
    const shifted = t + hash(k, 732) * period
    const local = mod(shifted, period)
    if (local > LIFE) continue
    const cycle = Math.floor(shifted / period)
    const sx = hash(cycle * 7 + k, 733) * (AW + 80) - 10
    const sy = 6 + hash(cycle * 7 + k, 734) * Math.max(10, ceiling - 30)
    const speed = 55 + hash(k, 735) * 30
    const hx = sx - 0.86 * speed * local
    const hy = sy + 0.5 * speed * local
    const fade = Math.min(1, local / 0.35, (LIFE - local) / 0.6)
    const len = 18 + Math.floor(hash(k, 736) * 14)
    for (let j = len - 1; j >= 0; j--) {
      const a = fade * (1 - j / len)
      r.blendRect(hx + 0.86 * j, hy - 0.5 * j, 1, 1, j < 3 ? head : tail, round8(a))
      // a second, fainter line under the first: a streak two pixels thick near the head
      if (j < len * 0.6) r.blendRect(hx + 0.86 * j, hy - 0.5 * j + 1, 1, 1, tail, round8(a * 0.5))
    }
    r.blendRect(hx - 1, hy - 1, 2, 2, head, round8(fade))
  }
}

/** Where a burst goes off, art px: over the road ahead of the rider, under the numbers' band. */
export function burstAt(n: number, AW: number, riderX: number): [number, number] {
  const room = Math.max(40, AW - riderX - 110)
  return [clamp(riderX + 50 + hash(n, 701) * room, 30, AW - 30), 50 + hash(n, 702) * 34]
}

/**
 * Fireworks: a rocket climbs, then a soft shell opens and fades as its sparks droop. Nothing lights the whole picture
 * and each shell opens from small and dim. Under Reduce Motion each is a still star symbol.
 */
export function drawFireworks(r: Raster, bursts: readonly Burst[], still: boolean, riderX: number): void {
  for (const b of bursts) {
    const [x, y] = burstAt(b.n, r.w, riderX)
    const c = C.fireworks[b.n % C.fireworks.length]!
    if (still) {
      if (b.ageS > BURST_STILL_S) continue
      // a star of eight rays round a dot, held still
      r.rect(x - 1, y - 1, 3, 3, c)
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2
        for (let d = 3; d <= 7; d++) r.set(x + Math.cos(a) * d, y + Math.sin(a) * d, k % 2 ? C.fireworks[3]! : c)
      }
      continue
    }
    if (b.ageS < 0 || b.ageS > BURST_S) continue
    if (b.ageS < BURST_RISE_S) {
      const p = b.ageS / BURST_RISE_S
      const ry = OBJ_BASE - 14 - (OBJ_BASE - 14 - y) * smooth(p)
      for (let j = 0; j < 4; j++) r.blendRect(x, ry + j * 2, 1, 1, C.fireworks[3]!, round8(0.6 * (1 - j / 4)))
      continue
    }
    const p = (b.ageS - BURST_RISE_S) / (BURST_S - BURST_RISE_S)
    const open = 1 - (1 - Math.min(1, p * 1.6)) ** 2
    const R = (22 + hash(b.n, 703) * 9) * open
    const droop = p * p * 10
    // fades in over the first moment of opening, out over the last two thirds
    const a = Math.min(p / 0.12, 1 - smooth(clamp((p - 0.3) / 0.7, 0, 1)))
    const sparks = 24
    const white = C.fireworks[3]!
    for (let k = 0; k < sparks; k++) {
      const ang = (k / sparks) * Math.PI * 2 + b.n
      const dx = Math.cos(ang)
      const dy = Math.sin(ang) * 0.9
      // each spark a bright head and a tail back toward the middle, fading
      for (let j = 0; j < 5; j++) {
        const f = 1 - j * 0.09
        r.blendRect(x + dx * R * f, y + dy * R * f + droop * f, j === 0 ? 2 : 1, 1, j === 0 && p < 0.4 ? white : c, round8(a * (1 - j / 5)))
      }
    }
    // a second, smaller ring inside, in white
    if (p < 0.7)
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2 + b.n + 0.3
        r.blendRect(x + Math.cos(ang) * R * 0.45, y + Math.sin(ang) * R * 0.4 + droop * 0.5, 1, 1, white, round8(a * 0.6))
      }
  }
}

// ---------- the crowd and the band ----------

interface RoadsideCtx {
  /** World px at the screen's left edge. */
  camPx: number
  road: RoadShape
  night: number
  t: number
  still: boolean
}

/** The colour a fan's clothes take after dark: pulled toward the night, like the scenery. */
const dusk = (c: Pixel, night: number) => (night > 0 ? mix(c, NIGHT, night * 0.55) : c)

/** Fans stand on the far side of the road this far apart, world px; every SIGN_EVERY-th spot can hold a sign. */
const FAN_SP = 7
const SIGN_EVERY = 6

/**
 * Fans along the far side of the road wherever it's steep, waving, every few holding a sign with a name. They stand
 * behind the riders, who are drawn over them.
 */
export function drawCrowd(r: Raster, names: readonly string[], o: RoadsideCtx): void {
  if (names.length === 0) return
  const AW = r.w
  for (let i = Math.floor((o.camPx - 30) / FAN_SP); i <= Math.floor((o.camPx + AW + 30) / FAN_SP); i++) {
    const wx = i * FAN_SP
    const m = wx / PX_PER_M
    if (o.road.poseGradePct(m) < CROWD_PCT) continue
    const sign = i % SIGN_EVERY === 0
    if (!sign && hash(i, 741) < 0.22) continue
    const x = Math.round(wx - o.camPx + Math.floor(hash(i, 742) * 3))
    const y = Math.round(ROAD_BASE - o.road.height(m)) - 1
    const shirt = dusk(pickOf(C.shirts, hash(i, 743)), o.night)
    const legs = dusk(pickOf(C.trousers, hash(i, 744)), o.night)
    const skin = dusk(pickOf(C.skin, hash(i, 745)), o.night)
    const hair = dusk(pickOf(C.hair, hash(i, 746)), o.night)
    const wave = o.still ? 0 : Math.floor(o.t * 1.4 + hash(i, 747) * 2) % 2
    r.rect(x, y - 3, 1, 3, legs)
    r.rect(x + 2, y - 3, 1, 3, legs)
    r.rect(x, y - 7, 3, 4, shirt)
    r.rect(x, y - 10, 3, 3, skin)
    r.rect(x, y - 10, 3, 1, hair)
    if (sign) {
      const name = names[mod(Math.floor(i / SIGN_EVERY), names.length)]!
      const bob = o.still ? 0 : Math.floor(o.t * 1.1 + hash(i, 748) * 2) % 2
      r.rect(x - 1, y - 12 - bob, 1, 5, skin)
      r.rect(x + 3, y - 12 - bob, 1, 5, skin)
      const w = textWidth(name) + 4
      const sx = Math.round(x + 1 - w / 2)
      const sy = y - 21 - bob
      r.rect(sx - 1, sy - 1, w + 2, 9, dusk(NIGHT, 0))
      r.rect(sx, sy, w, 7, dusk(C.sign, o.night * 0.7))
      drawText(r, name, sx + 2, sy + 1, NIGHT)
    } else {
      // one arm up, then the other
      r.rect(x - 1, y - 10 - wave, 1, 3, skin)
      r.rect(x + 3, y - 9 - (1 - wave), 1, 3, skin)
    }
  }
}

/** Metres either side a summit must be the top of, and how much the road must climb to it and fall from it, art px. */
const SUMMIT_SPAN_M = 20
const SUMMIT_CLIMB_PX = 3
const SUMMIT_DROP_PX = 2
const SUMMIT_LOOK_M = 45

/**
 * The summits between two distances, m: where the drawn road tops out after a climb and falls away after it (sampled
 * every metre on a fixed grid, so a summit stays put as the road scrolls).
 */
export function summitsIn(road: RoadShape, fromM: number, toM: number): number[] {
  const m0 = Math.floor(fromM) - SUMMIT_LOOK_M
  const m1 = Math.ceil(toM) + SUMMIT_LOOK_M
  const h: number[] = []
  for (let m = m0; m <= m1; m++) h.push(road.height(m))
  const out: number[] = []
  for (let i = SUMMIT_LOOK_M; i < h.length - SUMMIT_LOOK_M; i++) {
    const top = h[i]!
    let peak = true
    for (let k = 1; k <= SUMMIT_SPAN_M && peak; k++) if (h[i - k]! > top || h[i + k]! >= top) peak = false
    if (!peak) continue
    let lowBefore = top
    let lowAfter = top
    for (let k = 1; k <= SUMMIT_LOOK_M; k++) {
      lowBefore = Math.min(lowBefore, h[i - k]!)
      lowAfter = Math.min(lowAfter, h[i + k]!)
    }
    if (top - lowBefore >= SUMMIT_CLIMB_PX && top - lowAfter >= SUMMIT_DROP_PX) out.push(m0 + i)
  }
  return out.filter((m) => m >= fromM && m <= toM)
}

/** A mariachi in a charro suit and sombrero, playing `instrument` (0 guitar, 1 trumpet, 2 violin, 3 guitarrón). */
function mariachi(r: Raster, x: number, y: number, instrument: number, t: number, still: boolean, night: number): void {
  const suit = dusk(C.charro, night)
  const silver = dusk(C.silver, night)
  const gold = dusk(C.gold, night)
  const skin = dusk(C.skin[instrument % 2 === 0 ? 1 : 2]!, night)
  const hat = dusk(instrument % 2 === 0 ? C.charro : C.straw, night)
  const wood = dusk(instrument === 3 ? C.woodDark : C.wood, night)
  // trousers with a line of silver buttons down the outside, the jacket, a gold tie
  r.rect(x, y - 4, 1, 4, suit)
  r.rect(x + 2, y - 4, 1, 4, suit)
  r.set(x, y - 3, silver)
  r.set(x + 2, y - 2, silver)
  r.rect(x, y - 9, 3, 5, suit)
  r.set(x + 1, y - 9, gold)
  r.rect(x, y - 12, 3, 3, skin)
  r.rect(x, y - 10, 3, 1, suit)
  // the sombrero: a wide brim turned up at the edges, a round crown with a gold band
  r.rect(x - 4, y - 13, 11, 1, hat)
  r.set(x - 5, y - 14, hat)
  r.set(x + 7, y - 14, hat)
  r.rect(x - 1, y - 14, 5, 1, hat)
  r.rect(x, y - 16, 3, 2, hat)
  r.set(x + 1, y - 17, hat)
  r.rect(x, y - 14, 3, 1, gold)
  r.set(x - 4, y - 13, silver)
  r.set(x + 6, y - 13, silver)
  const strum = still ? 0 : Math.floor(t * 2.4 + instrument) % 2
  if (instrument === 0 || instrument === 3) {
    // a guitar, or the big guitarrón, across the body, the strumming hand moving
    const big = instrument === 3 ? 1 : 0
    r.rect(x - 1 - big, y - 8, 3 + big, 3 + big, wood)
    r.set(x, y - 7, suit)
    r.rect(x + 2, y - 9, 3, 1, wood)
    r.set(x + 1, y - 6 - strum, skin)
  } else if (instrument === 1) {
    // a trumpet at the lips, bell out
    r.rect(x + 3, y - 10, 3, 1, gold)
    r.rect(x + 6, y - 11, 1, 3, gold)
    r.set(x + 3, y - 9, skin)
  } else {
    // a violin under the chin, the bow going back and forth
    r.rect(x + 2, y - 10, 2, 2, wood)
    r.rect(x + 1 + strum, y - 12, 4, 1, silver)
  }
}

/** A note floating up from the band, fading as it goes. */
function note(r: Raster, x: number, y: number, c: Pixel, a: number): void {
  const k = round8(a)
  if (k <= 0) return
  r.blendRect(x, y + 3, 2, 2, c, k)
  r.blendRect(x + 1, y, 1, 3, c, k)
  r.blendRect(x + 2, y, 1, 1, c, k)
}

/** At each summit in view, a band of four on the far side of the road, swaying, notes rising over them. */
export function drawMariachi(r: Raster, o: RoadsideCtx & { cameraM: number; riderX: number }): void {
  const AW = r.w
  const mAt = (x: number) => o.cameraM + (x - o.riderX) / PX_PER_M
  const ink = o.night > 0.5 ? hex('#e8ecf4') : NIGHT
  for (const m of summitsIn(o.road, mAt(-40), mAt(AW + 40))) {
    const cx = Math.round(m * PX_PER_M - o.camPx)
    const band = Math.floor(m)
    ;[-16, -6, 4, 14].forEach((dx, k) => {
      const sway = o.still ? 0 : Math.round(Math.sin(o.t * Math.PI * 1.6 + k * 1.3))
      const x = cx + dx
      const y = Math.round(ROAD_BASE - o.road.height(m + dx / PX_PER_M)) - 1
      mariachi(r, x + sway, y, k, o.t, o.still, o.night)
    })
    if (o.still) continue
    // the closer the rider is to the top, the more they play
    const near = Math.abs(m - o.cameraM) < 60
    const top = Math.round(ROAD_BASE - o.road.height(m)) - 22
    for (let j = 0; j < (near ? 5 : 2); j++) {
      const a = mod(o.t * 0.45 + j / 5 + hash(band, 761), 1)
      const nx = cx - 14 + j * 7 + Math.sin(a * 6 + j) * 3
      note(r, nx, top - a * 20, ink, Math.min(a / 0.2, (1 - a) / 0.4))
    }
  }
}

// ---------- the moon ----------

/** An ellipse, filled. */
function ellipse(r: Raster, cx: number, cy: number, rx: number, ry: number, c: Pixel): void {
  for (let dy = -Math.floor(ry); dy <= Math.floor(ry); dy++) {
    const w = rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry)))
    r.rect(cx - w, cy + dy, w * 2 + 1, 1, c)
  }
}

/** A crater seen from the side: a dark bowl, its far wall lit, its near rim catching the light. */
function crater(r: Raster, cx: number, cy: number, rx: number, p: Palette): void {
  const ry = Math.max(1.5, rx / 3.2)
  ellipse(r, cx, cy, rx + 1, ry + 1, p.dirtHi)
  ellipse(r, cx, cy, rx, ry, p.rockShade)
  ellipse(r, cx + rx * 0.25, cy + ry * 0.25, rx * 0.7, ry * 0.6, p.dark)
  r.rect(cx - rx * 0.6, cy - ry, rx * 1.2, 1, p.rock)
}

/** Earth hanging in the black sky, half in shadow, with a thin blue air round it. */
export function drawEarth(r: Raster, x: number, y: number, rad: number): void {
  const [sea, land, desert, cloud, air] = C.earth as [Pixel, Pixel, Pixel, Pixel, Pixel]
  r.blendDisc(x, y, rad + 1.5, air, 0.375)
  r.disc(x, y, rad, sea)
  for (let dy = -rad; dy <= rad; dy++)
    for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy > rad * rad) continue
      // blocky continents and wisps of cloud, the same every time
      const n = hash(Math.floor((dx + 30) / 3) * 37 + Math.floor((dy + 30) / 3) * 131, 851)
      const c = hash(Math.floor((dx + 30) / 3) * 53 + (dy + 30) * 17, 852)
      if (c > 0.86) r.set(x + dx, y + dy, cloud)
      else if (n > 0.55) r.set(x + dx, y + dy, n > 0.85 && dy < 2 ? desert : land)
    }
  // the night side
  for (let dy = -rad; dy <= rad; dy++)
    for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy > rad * rad) continue
      if ((dx - rad * 0.55) ** 2 + (dy + rad * 0.2) ** 2 > (rad * 1.05) ** 2) r.blendRect(x + dx, y + dy, 1, 1, NIGHT, 0.75)
    }
}

/** The moon's sky: steady stars, a small white sun, and Earth. */
export function moonSky(r: Raster, p: Palette): void {
  const AW = r.w
  for (let i = 0; i < 90; i++) r.set(hash(i, 771) * AW, 4 + hash(i, 772) * (HORIZON - 14), hash(i, 773) > 0.8 ? p.sun : p.farHi)
  r.blendDisc(58, 30, 9, p.sun, 0.25)
  r.disc(58, 30, 5, p.sun)
  drawEarth(r, AW - 74, 40, 11)
}

/** The far range on the moon: grey peaks, lit on the sun's side. */
export function moonFar(r: Raster, camPx: number, seed: number, p: Palette): void {
  const off = camPx * 0.12
  const base = Math.floor(off)
  let prev: number | null = null
  for (let x = -1; x <= r.w; x++) {
    const L = base + x
    const tri = Math.abs(mod(L / 140 + 0.2, 1) - 0.5) * 2
    const h = 14 + 52 * (1 - tri) * (0.4 + 0.6 * vnoise(L / 140, seed + 51)) + 6 * fbm(L / 19, seed + 52)
    const top = HORIZON - h
    r.rect(x, top, 1, MID_BASE - top, p.far)
    const rising = prev === null || h >= prev
    r.rect(x, top, 1, Math.min(h, 3 + h * 0.2), rising ? p.farHi : p.farShade)
    prev = h
  }
}

/** The near hills on the moon: low and rolling, cratered along their tops. */
export function moonMid(r: Raster, camPx: number, seed: number, p: Palette): void {
  const pL = 0.3
  const base = Math.floor(camPx * pL)
  for (let x = -1; x <= r.w; x++) {
    const L = base + x
    let h = 8 + 20 * fbm(L / 120, seed + 61)
    const cell = Math.floor(L / 70)
    if (hash(cell, seed + 62) > 0.45) {
      const c = cell * 70 + 35
      const w = 14 + hash(cell, seed + 63) * 18
      const d = (L - c) / w
      if (Math.abs(d) < 1) h -= 6 * (1 - d * d)
      else if (Math.abs(d) < 1.3) h += 2
    }
    const top = MID_BASE - Math.max(2, h)
    r.rect(x, top, 1, MID_BASE - top, p.mid)
    r.rect(x, top, 1, 1, p.midHi)
    if (hash(L, seed + 64) > 0.93) r.set(x, top + 2 + hash(L, 65) * Math.max(1, MID_BASE - top - 3), p.midShade)
  }
}

/** Craters in the dust behind the road. */
export function moonVerge(r: Raster, camPx: number, p: Palette): void {
  const pL = 0.5
  const off = camPx * pL
  for (let i = Math.floor((off - 30) / 40); i <= Math.floor((off + r.w + 30) / 40); i++) {
    if (hash(i, 781) < 0.45) continue
    crater(r, i * 40 + hash(i, 782) * 16 - off, MID_BASE + 3 + hash(i, 783) * 4, 4 + hash(i, 784) * 6, p)
  }
}

/** Boulders and the odd rock spire where the trees would stand. */
export function moonTreeLine(r: Raster, camPx: number, p: Palette): void {
  const pL = 0.55
  const sp = 22
  const off = camPx * pL
  for (let i = Math.floor((off - 40) / sp); i <= Math.floor((off + r.w + 40) / sp); i++) {
    const q = hash(i, 791)
    const x = i * sp + hash(i, 792) * 14 - off
    if (q < 0.35) {
      const s = 3 + hash(i, 793) * 4
      ellipse(r, x, OBJ_BASE - s * 0.6, s * 1.3, s * 0.7, p.rock)
      r.rect(x - s, OBJ_BASE - s * 1.1, s, 1, p.objHi)
      r.rect(x + s * 0.4, OBJ_BASE - s * 0.6, s * 0.8, s * 0.5, p.rockShade)
    } else if (q < 0.42) {
      const hh = 10 + hash(i, 794) * 12
      for (let k = 0; k < hh; k++) {
        const w = 1 + (k / hh) * 3
        r.rect(x - w, OBJ_BASE - hh + k, w * 2, 1, p.rock)
        r.rect(x + w - 1, OBJ_BASE - hh + k, 1, 1, p.rockShade)
      }
    }
  }
}

/** Craters in the ground under the road, near enough to scroll with it. */
export function moonGround(r: Raster, camPx: number, road: RoadShape, p: Palette): void {
  for (let i = Math.floor((camPx - 40) / 54); i <= Math.floor((camPx + r.w + 40) / 54); i++) {
    if (hash(i, 801) < 0.4) continue
    const wx = i * 54 + hash(i, 802) * 20
    const gt = ROAD_BASE - road.height(wx / PX_PER_M) + BAND
    const room = r.h - gt - 8
    if (room < 4) continue
    crater(r, wx - camPx, gt + 5 + hash(i, 803) * room, 5 + hash(i, 804) * 9, p)
  }
}

/** Small rocks along the far edge of the road. */
export function moonRoadside(r: Raster, camPx: number, road: RoadShape, p: Palette): void {
  const sp = 30
  for (let i = Math.floor((camPx - 60) / sp); i <= Math.floor((camPx + r.w + 60) / sp); i++) {
    if (hash(i, 811) > 0.45) continue
    const wx = i * sp + hash(i, 812) * 12
    const y = Math.round(ROAD_BASE - road.height(wx / PX_PER_M))
    const s = 1.5 + hash(i, 813) * 2.5
    ellipse(r, wx - camPx, y - s * 0.5, s * 1.3, s * 0.6, p.rock)
    r.rect(wx - camPx - s, y - s, s, 1, p.objHi)
  }
}

/**
 * Dust kicked up behind a wheel, hanging in the low gravity: each puff rises slowly in an arc and fades. Only while
 * rolling, and none under Reduce Motion.
 */
export function moonDust(r: Raster, x: number, y: number, t: number, speedKmh: number): void {
  const N = 9
  for (let k = 0; k < N; k++) {
    const a = mod(t * 0.36 + k / N, 1)
    const dx = x - 11 - a * (14 + Math.min(30, speedKmh) * 0.6) - hash(k, 821) * 4
    const dy = y - 1 - Math.sin(a * Math.PI) * (6 + (k % 3) * 3)
    r.blendDisc(dx, dy, 1 + a * 2.6, C.dust, round8((1 - a) * 0.75))
  }
}
