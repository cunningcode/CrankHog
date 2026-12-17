// What a friend watching a ride sits in, in the sky (Hogbucks' "Your cloud"
// shelf, core/hogbucks/sky.ts): the plain cloud everyone gets, a storm cloud
// that rumbles when they cheer, a bubbling hot tub, a little blimp with their
// name on the side, a UFO and a floating throne. Each is drawn in two layers
// round the watcher's figure (watch-cloud.ts): what's behind it (the throne's
// back, the UFO's dome) and what's in front (the cloud's puffs, the tub's
// water and staves, the saucer), so their head and shoulders still pop out of
// it. Every ride is the cloud's height (CLOUD_H), so it fits the sky's band
// wherever a cloud does; some are wider. Pure, in the avatar's packed pixels,
// so the Pixel Road's sky, the map's and 3D's and the watcher's own screen all
// draw the same ride. Nothing pink, nothing that blinks faster than about once
// a second, and under Reduce Motion (`still`) nothing moves.
import { Art } from '../avatar/art'
import { alpha, hex, pack, type Pixel } from '../pixel-road/color'
import { drawText, hasGlyph, textWidth } from '../pixel-road/font'
import { Raster } from '../pixel-road/raster'

export type SkyRide = 'storm' | 'tub' | 'blimp' | 'ufo' | 'throne' | 'chair'
export const SKY_RIDE_KINDS: readonly SkyRide[] = ['storm', 'tub', 'blimp', 'ufo', 'throne', 'chair']

/** Every ride's height, art px: the plain cloud's. */
export const RIDE_H = 52
/** Each ride's width, art px (the plain cloud is 52 across). */
const WIDTH: Readonly<Record<SkyRide, number>> = { storm: 52, tub: 60, blimp: 72, ufo: 60, throne: 60, chair: 70 }
export const rideW = (ride: SkyRide | null | undefined): number => (ride ? WIDTH[ride] : 52)

/** What a ride is drawn from this frame, besides the watcher. */
export interface RideFrame {
  ride: SkyRide
  /** s, the ride's own clock (bubbles, the lights going round, the throne's glint). */
  t: number
  /** Reduce Motion: nothing moves or changes. */
  still: boolean
  /** A storm cloud's rumble, 0 to 1 through it (a cheer just went up), or null. */
  rumble: number | null
  /** The blimp's name: capitals the Pixel Road's font draws (skyName), or null to leave the side blank. */
  name: string | null
  /** The watcher's colour (their jersey), for the blimp's stripe and fins. */
  colour: string
}

const NIGHT = pack(30, 27, 41)
const WHITE = hex('#ffffff')

// ---------- the cloud's puffs, plain or stormy ----------

/** The cloud's puffs: centre x, centre y, radius, over a flat bottom. */
const PUFFS: readonly (readonly [number, number, number])[] = [
  [10, 42, 8],
  [20, 36, 10],
  [32, 35, 11],
  [43, 41, 8],
]
const CLOUD_TOP = 24
const CLOUD_BOTTOM = 48

interface Puffs {
  light: Pixel
  mid: Pixel
  shade: Pixel
}
export const CLOUD_PUFFS: Puffs = { light: pack(251, 253, 255), mid: pack(228, 238, 250), shade: pack(201, 220, 242) }
const STORM: Puffs = { light: hex('#a5adbd'), mid: hex('#8c94a6'), shade: hex('#6f7789') }
const STORM_DARK: Puffs = { light: hex('#8b93a5'), mid: hex('#737b8e'), shade: hex('#585f72') }

function inCloud(x: number, y: number, bob: number, dx: number): boolean {
  if (y < CLOUD_TOP + bob || y > CLOUD_BOTTOM + bob) return false
  return PUFFS.some(([cx, cy, r]) => (x - cx - dx) ** 2 + (y - cy - bob) ** 2 <= r * r)
}

/** The cloud's puffs into `out`, `dx` across (a storm's shake). */
export function drawPuffs(out: Art, bob: number, p: Puffs, dx = 0): void {
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      if (inCloud(x, y, bob, dx)) out.dot(x, y, y > 44 + bob ? p.shade : y > 40 + bob ? p.mid : p.light)
      else if (inCloud(x - 1, y, bob, dx) || inCloud(x + 1, y, bob, dx) || inCloud(x, y - 1, bob, dx) || inCloud(x, y + 1, bob, dx)) out.dot(x, y, NIGHT)
    }
}

/** A small puff of cloud under a ride, so it reads as floating: `cx` its middle, `y` its top. */
function littleCloud(out: Art, cx: number, y: number, half: number): void {
  // puffs along it, bigger at either end where they peek out beside what sits on it, over a flat bottom
  const ends = half - 7
  const puffs: [number, number, number][] = []
  for (let k = 0; k <= 5; k++) puffs.push([cx - ends + (k * ends * 2) / 5 + (k === 0 ? 1 : k === 5 ? -1 : 0), y + (k === 0 || k === 5 ? 0.5 : 2.5), k === 0 || k === 5 ? 7 : 5])
  const inside = (x: number, yy: number) => yy <= y + 7 && ((yy >= y + 3 && x >= cx - ends && x <= cx + ends) || puffs.some(([px, py, r]) => (x - px) ** 2 + (yy - py) ** 2 <= r * r))
  for (let yy = y - 7; yy <= y + 8; yy++)
    for (let x = Math.floor(cx - half - 1); x <= Math.ceil(cx + half + 1); x++) {
      if (inside(x, yy)) out.dot(x, yy, yy > y + 5 ? CLOUD_PUFFS.shade : yy > y + 3 ? CLOUD_PUFFS.mid : CLOUD_PUFFS.light)
      else if (inside(x - 1, yy) || inside(x + 1, yy) || inside(x, yy - 1) || inside(x, yy + 1)) out.dot(x, yy, NIGHT)
    }
}

/** Rings what's been drawn into `layer` (opaque pixels) in Night, then lays it over `out`. */
function stamp(out: Art, layer: Art): void {
  layer.outline(NIGHT)
  out.paste(layer)
}

const pictures = new Map<string, Art>()
/**
 * Lays a ride's still part over `out`, drawn once by `draw` and kept by `key` (what it depends on: the bob, the
 * colour, the name), so a frame only adds what moves.
 */
function kept(out: Art, key: string, draw: (a: Art) => void): void {
  let a = pictures.get(key)
  if (!a || a.w !== out.w || a.h !== out.h) {
    if (pictures.size >= 96) pictures.clear()
    a = new Art(out.w, out.h)
    draw(a)
    pictures.set(key, a)
  }
  out.paste(a)
}

const scratch = new Map<number, Art>()
/** A cleared layer the size of `out` (one kept per width, so nothing new is made each frame). */
function layerFor(out: Art): Art {
  let a = scratch.get(out.w)
  if (!a || a.h !== out.h) {
    a = new Art(out.w, out.h)
    scratch.set(out.w, a)
  }
  a.px.fill(0)
  return a
}

// ---------- the storm cloud ----------

/** How long a storm cloud rumbles after a cheer or an emote, ms. */
export const RUMBLE_MS = 1_400

function stormFront(out: Art, bob: number, f: RideFrame): void {
  const u = f.rumble
  // darker while it rumbles, with a little shake through the first half (none under Reduce Motion)
  const shake = u !== null && !f.still && u < 0.5 ? [1, 0, -1, 0][Math.floor((u * RUMBLE_MS) / 60) % 4]! : 0
  const p = u !== null ? STORM_DARK : STORM
  kept(out, `storm:${bob}:${u !== null}:${shake}`, (a) => {
    drawPuffs(a, bob, p, shake)
    // a darker belly
    for (let x = 4; x < 48; x++) {
      const y = 44 + bob
      if (alpha(a.get(x, y)) && a.get(x, y) !== NIGHT && a.get(x, y + 1) !== 0) a.dot(x, y, p.shade)
    }
  })
}

// ---------- the hot tub ----------

const WOOD = hex('#8a5a33')
const WOOD_DARK = hex('#6a4226')
const WOOD_LIGHT = hex('#a87444')
const HOOP = hex('#5b616b')
const WATER = hex('#77c3ff')
const WATER_DEEP = hex('#3a8fd6')
const FOAM = hex('#e9f6ff')

/** The tub's opening, as an ellipse: middle, half width, half height. */
const TUB = { cx: 30, cy: 30, rx: 19, ry: 3.5 }

function tubBack(out: Art, bob: number): void {
  const y0 = TUB.cy + bob
  // the far half of the rim, behind the watcher
  kept(out, `tub:back:${bob}`, (a) => {
    a.ellipse(TUB.cx, y0, TUB.rx + 1, TUB.ry + 1, WOOD_LIGHT, (_x, y) => y < y0 - 1)
    a.ellipse(TUB.cx, y0, TUB.rx + 1, TUB.ry + 1, NIGHT, (_x, y) => y < y0 - TUB.ry - 0.5)
  })
}

function tubFront(out: Art, bob: number, f: RideFrame): void {
  const y0 = TUB.cy + bob
  kept(out, `tub:front:${bob}`, (a) => {
    const layer = layerFor(a)
    // a little cloud under it, so it floats
    littleCloud(a, TUB.cx, 43 + bob, 27)
    // the staves, two hoops, and the near rim
    layer.rect(TUB.cx - TUB.rx, y0, TUB.rx * 2 + 1, 14, WOOD)
    for (let x = TUB.cx - TUB.rx + 3; x < TUB.cx + TUB.rx; x += 4) layer.rect(x, y0 + 2, 1, 12, WOOD_DARK)
    layer.rect(TUB.cx - TUB.rx, y0 + 4, TUB.rx * 2 + 1, 1, HOOP)
    layer.rect(TUB.cx - TUB.rx, y0 + 10, TUB.rx * 2 + 1, 1, HOOP)
    layer.ellipse(TUB.cx, y0, TUB.rx + 1, TUB.ry + 1, WOOD_LIGHT, (_x, y) => y >= y0)
    // the water, up to the watcher's shoulders, with foam where it meets them
    layer.ellipse(TUB.cx, y0, TUB.rx - 1, TUB.ry, WATER, (_x, y) => y >= y0 - 2)
    layer.rect(TUB.cx - TUB.rx + 3, y0 + 1, TUB.rx * 2 - 5, 1, WATER_DEEP)
    stamp(a, layer)
    for (let k = 0; k < 4; k++) a.dot(TUB.cx - 7 + k * 5, y0 - 1, FOAM)
  })
  // bubbles rising off the water either side, slowly (still: two held)
  const bubbles = f.still ? 2 : 6
  for (let k = 0; k < bubbles; k++) {
    const side = k % 2 === 0 ? -1 : 1
    const u = f.still ? 0.35 + k * 0.2 : (f.t * 0.45 + k / bubbles) % 1
    const x = TUB.cx + side * (13 + ((k * 5) % 6)) + (f.still ? 0 : Math.round(Math.sin(f.t * 2 + k) * 0.6))
    const y = y0 - 1 - u * 9
    const a = Math.round(255 * (1 - u * 0.7))
    if (u < 0.5) out.dot(x, y, pack(233, 246, 255, a))
    else {
      out.dot(x - 1, y, pack(233, 246, 255, a))
      out.dot(x + 1, y, pack(233, 246, 255, a))
      out.dot(x, y - 1, pack(233, 246, 255, a))
      out.dot(x, y + 1, pack(233, 246, 255, a))
    }
  }
  // steam drifting up off the far corners (soft, see-through)
  for (let k = 0; k < 3; k++) {
    const u = f.still ? 0.4 : (f.t * 0.22 + k / 3) % 1
    const x = TUB.cx + (k === 1 ? 18 : -18) + Math.round(Math.sin((f.still ? 1 : f.t) * 0.9 + k * 2) * 2)
    const y = y0 - 4 - u * 16
    const a = Math.round(110 * Math.sin(u * Math.PI))
    for (const [dx, dy] of [
      [0, 0],
      [1, -1],
      [-1, -2],
    ] as const)
      if (!alpha(out.get(x + dx, y + dy))) out.dot(x + dx, y + dy, pack(255, 255, 255, a))
  }
}

// ---------- the blimp ----------

const ENVELOPE = hex('#d4d7dc')
const ENVELOPE_LIGHT = hex('#eef0f3')
const ENVELOPE_SHADE = hex('#a9afb9')
const GONDOLA = hex('#5b616b')
const WINDOW = hex('#77c3ff')

/** The blimp's envelope: middle, half length, half height. Its nose points the way the riders ride. */
const BLIMP = { cx: 38, cy: 35, rx: 31, ry: 10 }
/** The most letters on its side. */
export const BLIMP_NAME_MAX = 8

const luminance = (h: string): number => {
  const n = parseInt(h.slice(1), 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

function blimpFront(out: Art, bob: number, f: RideFrame): void {
  kept(out, `blimp:${bob}:${f.colour}:${f.name ?? ''}:${f.still}`, (a) => blimpPicture(a, bob, f))
}

function blimpPicture(out: Art, bob: number, f: RideFrame): void {
  const cy = BLIMP.cy + bob
  const stripe = /^#[0-9a-f]{6}$/i.test(f.colour) ? hex(f.colour) : hex('#2f6fd6')
  const layer = layerFor(out)
  // the fins at its tail, in their colour, then the gondola under it
  layer.poly(
    [
      [4, cy - 11],
      [15, cy - 4],
      [15, cy],
      [5, cy - 2],
    ],
    stripe,
  )
  layer.poly(
    [
      [4, cy + 11],
      [15, cy + 4],
      [15, cy],
      [5, cy + 2],
    ],
    stripe,
  )
  layer.rect(BLIMP.cx - 6, cy + BLIMP.ry - 1, 13, 4, GONDOLA)
  // the envelope, shaded underneath and lit along the top
  layer.ellipse(BLIMP.cx, cy, BLIMP.rx, BLIMP.ry, ENVELOPE)
  layer.ellipse(BLIMP.cx, cy, BLIMP.rx, BLIMP.ry, ENVELOPE_SHADE, (_x, y) => y > cy + BLIMP.ry - 3)
  layer.ellipse(BLIMP.cx + 2, cy - 5, BLIMP.rx - 12, 2, ENVELOPE_LIGHT)
  // the hatch they look out of, on top
  layer.ellipse(36, cy - BLIMP.ry + 1, 9, 1.6, GONDOLA)
  // their colour along the side, for the name
  layer.ellipse(BLIMP.cx, cy, BLIMP.rx, BLIMP.ry, stripe, (_x, y) => y >= cy && y <= cy + 6)
  stamp(out, layer)
  for (let k = 0; k < 3; k++) out.dot(BLIMP.cx - 3 + k * 3, cy + BLIMP.ry + 1, WINDOW)
  // the propeller at the tail: a soft blur, never a flicker
  for (let y = -3; y <= 3; y++) out.dot(2, cy + y, pack(58, 61, 68, f.still ? 255 : 120))
  out.dot(3, cy, GONDOLA)
  const name = f.name
  if (name) {
    const ink = luminance(f.colour) > 0.55 ? NIGHT : WHITE
    const w = textWidth(name)
    drawText(new Raster(out.w, out.h, out.px), name, Math.round(BLIMP.cx + 2 - w / 2), cy + 1, ink)
  }
}

// ---------- the UFO ----------

const SAUCER = hex('#c9ccd1')
const SAUCER_LIGHT = hex('#e9eef5')
const SAUCER_DARK = hex('#6b7383')
const DOME_EDGE = hex('#bfe9ff')
const LIGHT_ON = hex('#f2c230')
const LIGHT_BRIGHT = hex('#fff3b0')
/** How long one rim light stays the bright one before the next takes over, s: never faster than once a second. */
export const UFO_LIGHT_S = 2.5

const UFO = { cx: 30, cy: 34, rx: 28, ry: 4 }

function ufoBack(out: Art, bob: number): void {
  kept(out, `ufo:back:${bob}`, (a) => ufoDome(a, bob))
}

function ufoDome(out: Art, bob: number): void {
  const cy = 18 + bob
  // the glass dome over them, tinted and see-through, with its edge
  out.ellipse(UFO.cx, cy, 18, 17, pack(191, 233, 255, 70), (_x, y) => y < UFO.cy + bob - 1)
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      if (y >= UFO.cy + bob - 1) continue
      const d = ((x - UFO.cx) / 18.5) ** 2 + ((y - cy) / 17.5) ** 2
      if (d <= 1 && d > 0.86) out.dot(x, y, DOME_EDGE)
    }
}

function ufoFront(out: Art, bob: number, f: RideFrame): void {
  const cy = UFO.cy + bob
  kept(out, `ufo:front:${bob}`, (a) => {
    const layer = layerFor(a)
    layer.ellipse(UFO.cx, cy + 4, 17, 3, SAUCER_DARK)
    layer.ellipse(UFO.cx, cy, UFO.rx, UFO.ry, SAUCER)
    layer.ellipse(UFO.cx, cy - 1.5, 20, 1.6, SAUCER_LIGHT)
    stamp(a, layer)
    // a glint on the glass
    a.dot(UFO.cx - 11, 8 + bob, WHITE)
    a.dot(UFO.cx - 12, 9 + bob, WHITE)
    a.dot(UFO.cx - 12, 10 + bob, WHITE)
  })
  // the rim lights: steady, one a little brighter moving round every UFO_LIGHT_S (none under Reduce Motion)
  const lit = f.still ? -1 : Math.floor(f.t / UFO_LIGHT_S) % 7
  for (let i = 0; i < 7; i++) {
    const x = UFO.cx - 18 + i * 6
    out.rect(x, cy + 1, 2, 1, i === lit ? LIGHT_BRIGHT : LIGHT_ON)
  }
}

// ---------- the throne ----------

const GOLD = hex('#f2c230')
const GOLD_LIGHT = hex('#fff3b0')
const GOLD_EDGE = hex('#b8862b')
const VELVET = hex('#2c4aa8')
const VELVET_LIGHT = hex('#4566d1')
const JEWEL = hex('#2fb3a8')
/** The throne's glint runs along its back once every this many s, for half a second. */
export const THRONE_GLINT_S = 4

const THRONE = { cx: 30, x0: 10, x1: 50, top: 5, seat: 31 }

function throneBack(out: Art, bob: number): void {
  kept(out, `throne:back:${bob}`, (a) => thronePicture(a, bob))
}

function thronePicture(out: Art, bob: number): void {
  const layer = layerFor(out)
  const t = THRONE.top + bob
  // the crest: three points and a jewel
  layer.poly(
    [
      [THRONE.cx - 7, t + 2],
      [THRONE.cx - 5, t - 3],
      [THRONE.cx - 2, t + 1],
      [THRONE.cx, t - 5],
      [THRONE.cx + 2, t + 1],
      [THRONE.cx + 5, t - 3],
      [THRONE.cx + 7, t + 2],
    ],
    GOLD,
  )
  // the tall back, gold round velvet
  layer.rect(THRONE.x0, t + 2, THRONE.x1 - THRONE.x0 + 1, THRONE.seat - t, GOLD)
  layer.ellipse(THRONE.cx, t + 3, (THRONE.x1 - THRONE.x0) / 2, 3, GOLD)
  layer.rect(THRONE.x0 + 3, t + 5, THRONE.x1 - THRONE.x0 - 5, THRONE.seat - t - 4, VELVET)
  layer.rect(THRONE.x0 + 4, t + 6, 2, THRONE.seat - t - 6, VELVET_LIGHT)
  layer.rect(THRONE.x0, t + 2, 1, THRONE.seat - t, GOLD_EDGE)
  layer.rect(THRONE.x1, t + 2, 1, THRONE.seat - t, GOLD_EDGE)
  stamp(out, layer)
  out.dot(THRONE.cx, t - 2, JEWEL)
  out.dot(THRONE.cx, t - 1, JEWEL)
}

function throneSeat(out: Art, bob: number): void {
  const s = THRONE.seat + bob
  littleCloud(out, THRONE.cx, 43 + bob, 27)
  const layer = layerFor(out)
  // curled legs, the seat's cushion and its gold trim, and the arms
  layer.rect(THRONE.x0 + 3, s + 7, 3, 7, GOLD)
  layer.rect(THRONE.x1 - 5, s + 7, 3, 7, GOLD)
  layer.rect(THRONE.x0 + 1, s + 12, 3, 2, GOLD)
  layer.rect(THRONE.x1 - 3, s + 12, 3, 2, GOLD)
  layer.rect(THRONE.x0, s, THRONE.x1 - THRONE.x0 + 1, 6, VELVET)
  layer.rect(THRONE.x0, s + 6, THRONE.x1 - THRONE.x0 + 1, 2, GOLD)
  layer.rect(THRONE.x0 + 2, s + 1, THRONE.x1 - THRONE.x0 - 3, 1, VELVET_LIGHT)
  for (const side of [-1, 1] as const) {
    const x = side < 0 ? THRONE.x0 - 6 : THRONE.x1 - 4
    layer.rect(x, s - 4, 11, 4, GOLD)
    layer.ellipse(side < 0 ? x + 1 : x + 9, s - 2, 2, 2.4, GOLD)
    layer.rect(side < 0 ? x + 3 : x + 6, s, 2, 6, GOLD_EDGE)
  }
  stamp(out, layer)
  for (const side of [-1, 1] as const) out.rect(side < 0 ? THRONE.x0 - 5 : THRONE.x1 - 3, s - 4, 9, 1, GOLD_LIGHT)
}

function throneFront(out: Art, bob: number, f: RideFrame): void {
  kept(out, `throne:front:${bob}`, (a) => throneSeat(a, bob))
  // a glint running down the back's edge once every few seconds (none under Reduce Motion)
  if (!f.still) {
    const g = (f.t % THRONE_GLINT_S) / 0.5
    if (g < 1) {
      const y = Math.round(THRONE.top + bob + 4 + g * (THRONE.seat - THRONE.top - 6))
      for (const x of [THRONE.x0 + 1, THRONE.x1 - 1]) {
        out.dot(x, y, WHITE)
        out.dot(x, y + 1, GOLD_LIGHT)
      }
    }
  }
}

// ---------- the chair in the corner ----------

const LEATHER = hex('#7a2e2a')
const LEATHER_LIGHT = hex('#94403a')
const LEATHER_DARK = hex('#5a2020')
const BUTTON = hex('#43171a')
const BRASS = hex('#c9a14a')
const LEG = hex('#4a2f1e')
const LAMP_SHADE = hex('#e8d9b0')
const LAMP_SHADE_DARK = hex('#c9b78a')
const LAMP_POLE = hex('#3a3d44')

/** The wingback: its middle (the watcher's), the back's top, the seat, and the lamp's pole beside it. */
const CHAIR = { cx: 35, top: 7, seat: 31, pole: 65 }

function chairBack(out: Art, bob: number): void {
  kept(out, `chair:back:${bob}`, (a) => {
    const layer = layerFor(a)
    const t = CHAIR.top + bob
    const s = CHAIR.seat + bob
    // the wings either side, darker, then the tall back between them, its top rounded
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? CHAIR.cx - 23 : CHAIR.cx + 17
      layer.rect(x, t + 9, 7, s - t - 9, LEATHER_DARK)
      layer.ellipse(x + 3, t + 9, 3.5, 3, LEATHER_DARK)
    }
    layer.rect(CHAIR.cx - 17, t + 5, 35, s - t - 5, LEATHER)
    layer.ellipse(CHAIR.cx, t + 5, 17.5, 5, LEATHER)
    layer.ellipse(CHAIR.cx, t + 3, 12, 1.5, LEATHER_LIGHT)
    stamp(a, layer)
    // the buttons, tufted in a diamond pattern (mostly behind them)
    for (let row = 0; row < 3; row++)
      for (let k = -2; k <= 2; k++) {
        const x = CHAIR.cx + k * 7 + (row % 2 ? 3 : 0)
        if (x > CHAIR.cx - 16 && x < CHAIR.cx + 17) a.dot(x, t + 7 + row * 6, BUTTON)
      }
  })
}

function chairFront(out: Art, bob: number): void {
  kept(out, `chair:front:${bob}`, (a) => {
    const s = CHAIR.seat + bob
    // a little cloud under it, so it floats, and its short legs standing on it
    littleCloud(a, CHAIR.cx, 44 + bob, 29)
    const layer = layerFor(a)
    for (const x of [CHAIR.cx - 20, CHAIR.cx + 19]) layer.rect(x, s + 11, 2, 4, LEG)
    // the skirt, the seat's cushion over it, and the rolled arms either side
    layer.rect(CHAIR.cx - 21, s + 4, 43, 7, LEATHER_DARK)
    layer.rect(CHAIR.cx - 17, s, 35, 5, LEATHER_LIGHT)
    layer.rect(CHAIR.cx - 16, s + 1, 33, 1, LEATHER)
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? CHAIR.cx - 25 : CHAIR.cx + 17
      layer.rect(x, s - 4, 9, 15, LEATHER)
      layer.ellipse(x + 4, s - 4, 5, 3, LEATHER_LIGHT)
    }
    stamp(a, layer)
    // the arms' scrolls, and brass nailheads along the skirt
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? CHAIR.cx - 21 : CHAIR.cx + 21
      a.dot(x, s - 4, LEATHER_DARK)
      a.dot(x + side, s - 4, LEATHER_DARK)
      a.dot(x, s - 3, LEATHER_DARK)
    }
    for (let x = CHAIR.cx - 19; x <= CHAIR.cx + 19; x += 3) a.dot(x, s + 9, BRASS)
    // the floor lamp beside it: a pole, a foot, a shade, and a soft warm light under it
    const lamp = layerFor(a)
    lamp.rect(CHAIR.pole, 16 + bob, 1, 28, LAMP_POLE)
    lamp.ellipse(CHAIR.pole, 44 + bob, 3, 1, LAMP_POLE)
    lamp.poly(
      [
        [CHAIR.pole - 4, 16 + bob],
        [CHAIR.pole - 2, 9 + bob],
        [CHAIR.pole + 2, 9 + bob],
        [CHAIR.pole + 4, 16 + bob],
      ],
      LAMP_SHADE,
    )
    lamp.rect(CHAIR.pole - 4, 15 + bob, 9, 1, LAMP_SHADE_DARK)
    stamp(a, lamp)
    for (let y = 18; y < 26; y++) {
      const half = 2 + ((y - 18) >> 1)
      for (let x = CHAIR.pole - half; x <= CHAIR.pole + half; x++) if (!alpha(a.get(x, y + bob))) a.dot(x, y + bob, pack(255, 236, 170, 60 - (y - 18) * 6))
    }
  })
}

// ---------- the layers ----------

/** What goes behind the watcher's figure on their ride (nothing, for a cloud). */
export function drawRideBack(out: Art, bob: number, f: RideFrame): void {
  switch (f.ride) {
    case 'tub':
      tubBack(out, bob)
      break
    case 'ufo':
      ufoBack(out, bob)
      break
    case 'throne':
      throneBack(out, bob)
      break
    case 'chair':
      chairBack(out, bob)
      break
    default:
      break
  }
}

/** What goes in front of the watcher's figure on their ride: it hides their figure below the shoulders. */
export function drawRideFront(out: Art, bob: number, f: RideFrame): void {
  switch (f.ride) {
    case 'storm':
      stormFront(out, bob, f)
      break
    case 'tub':
      tubFront(out, bob, f)
      break
    case 'blimp':
      blimpFront(out, bob, f)
      break
    case 'ufo':
      ufoFront(out, bob, f)
      break
    case 'throne':
      throneFront(out, bob, f)
      break
    case 'chair':
      chairFront(out, bob)
      break
  }
}

/**
 * The name on a blimp's side: the first name in the Pixel Road font's capitals (accents dropped, anything it can't draw
 * left out), at most BLIMP_NAME_MAX letters; null for one the word filter refuses (`blocked`) or that's too short.
 */
export function skyName(name: string | null | undefined, blocked: (s: string) => boolean): string | null {
  if (!name || blocked(name)) return null
  const first = name.trim().split(/\s+/)[0] ?? ''
  const plain = [
    ...first
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toUpperCase(),
  ]
    .filter((ch) => ch !== ' ' && hasGlyph(ch))
    .join('')
    .slice(0, BLIMP_NAME_MAX)
  return plain.length >= 2 && !blocked(plain) ? plain : null
}
