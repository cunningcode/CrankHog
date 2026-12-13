// The rider's wardrobe in pixels: the same look the 3D rider wears (core/wardrobe),
// drawn on the Pixel Road's skeleton. sprites.ts draws the rider as always and
// calls in here where a look changes something; the default outfit changes
// nothing, so the rider in it is pixel for pixel the one the road always drew.
//
// Everything is in the rider's own space (x forward, y up the screen negative,
// the road contact at 0) through `pen.P`, which tilts it with the road, except
// the helmet, which is drawn round the head's pixel like the head itself.
import { BONE, COACH_INK, COSTUME_PATTERNS, darken, HIDE, HIDE_DARK, HOOF, LONG_SLEEVES, riderOf, shopCostume, SNOUT, SNOUT_DISC, SUIT, TUSK, type BikeLook, type BodyLook, type CostumePattern, type EyewearLook, type HelmetLook, type JerseyLook, type Look, type PantsLook, type RiderPattern } from '../wardrobe'
import { CLAV_ROAD } from './clav-head'
import { mhash } from './extras/pen'
import { shopCostumeColour } from './costumes-shop'
import { hex, mix, type Pixel } from './color'
import { bayer, mod } from './noise'
import { BRAND } from './palettes'
import { H, PART, W, type Canvas, type Kit } from './sprite-parts'

type Vec = readonly [number, number]

/** What the wardrobe draws with: the body canvas, the road's tilt, and a line in the rider's space. */
export interface Pen {
  body: Canvas
  P: (x: number, y: number) => Vec
  L: (a: Vec, b: Vec, c: Pixel, th?: number) => void
}

const NIGHT = hex(BRAND.night)
/** The Pixel Road rider's own shades, so the default outfit is drawn exactly as before; anything else is darkened toward Night. */
const SHADES: Record<string, string> = { '#1e59cd': '#153f99', '#2e3a5c': '#1f2842', '#efb98f': '#c9906a', '#dfe5ee': '#9aa6b8' }
const shade = (c: string): Pixel => (SHADES[c] ? hex(SHADES[c]) : mix(hex(c), NIGHT, 0.32))
/** The same, for where `shade` is a stand-in's name. */
const shadeOf = shade
const STEEL = hex('#c9ccd1')
const RIM = hex('#3b4252')
const DISC = hex('#2a2f3c')
/** The Roman set's red, wherever a piece doesn't name its own. */
const ROMAN_RED = '#a8212b'

const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

const keys = new WeakMap<Look, string>()

/** A key for the sprite cache: two looks that draw alike share sprites. Kept per look object, as the cache asks every frame. */
export function lookKey(look: Look): string {
  let key = keys.get(look)
  if (key === undefined) {
    key = JSON.stringify(look)
    keys.set(look, key)
  }
  return key
}

/** The rider's colours in a look. */
export function lookKit(look: Look): Kit {
  const { jersey: j, pants: p, bike: b, helmet: h } = look
  return {
    jersey: hex(j.base),
    jerseyShade: shade(j.base),
    shorts: hex(p.base),
    shortsFar: shade(p.base),
    skin: hex(look.body.skin),
    skinFar: shade(look.body.skin),
    shoe: hex(p.shoes ?? '#1a2034'),
    frame: hex(b.colour),
    frameFar: shade(b.colour),
    tire: hex('#171b26'),
    spoke: hex(b.spokes ?? '#8a94a8'),
    hub: hex('#c8cfdb'),
    helmet: hex(h.shell),
    stripe: hex(h.trim),
    head: 'human',
  }
}

/** Fills a polygon in the rider's space, row by row with 2 px lines so a tilt leaves no gaps. */
function fill(pen: Pen, pts: readonly Vec[], c: Pixel): void {
  const ys = pts.map((p) => p[1])
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const xs: number[] = []
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]!
      const [x1, y1] = pts[(i + 1) % pts.length]!
      if ((y0 <= y && y < y1) || (y1 <= y && y < y0)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0))
    }
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) pen.L([xs[i]!, y], [xs[i + 1]!, y], c, 2)
  }
}

// ---------- the bike ----------

/** Draws what a look changes about a wheel at (cx, cy); returns whether the spokes are hidden (a disc). */
export function wheelExtras(wheels: Canvas, cx: number, cy: number, r: number, b: BikeLook, rear: boolean, tire: Pixel, spin = 0): boolean {
  if (b.frame === 'gravel' || b.frame === 'mtb') wheels.circle(cx, cy, r + 1, tire, PART.wheel)
  if (b.frame === 'mtb') {
    // a fat tyre: thicker inward too, and knobs round the tread that turn with the spokes (none under the
    // wheel, so it still sits on the road and doesn't sink into it)
    wheels.circle(cx, cy, r - 2, tire, PART.wheel)
    for (let k = 0; k < 8; k++) {
      const a = spin + (k * Math.PI) / 4
      if (Math.sin(a) > 0.6) continue
      wheels.dot(cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2), tire, PART.wheel)
    }
  }
  if (b.wheels === 'disc' && rear) {
    wheels.disc(cx, cy, r - 2, DISC, PART.wheel)
    for (const a of [-2.2, -1.8, -1.4]) wheels.dot(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3), hex(b.trim), PART.wheel)
    return true
  }
  if (b.wheels === 'deep' || b.wheels === 'disc') {
    wheels.circle(cx, cy, r - 2, RIM, PART.wheel)
    wheels.dot(cx + r - 2, cy, hex(b.trim), PART.wheel)
  }
  return false
}

/** How thick the main tubes are, px. */
export const tubeWidth = (b: BikeLook): number => (b.frame === 'aero' || b.frame === 'tt' ? 3 : 2)

/** The bars beyond the stem, from (9, -20): drops, flared drops, bullhorns, or bullhorns with TT extensions. */
export function bars(pen: Pen, b: BikeLook, c: Pixel): void {
  const { L } = pen
  if (b.frame === 'track') {
    L([9, -20], [13, -21], c, 1)
    L([13, -21], [14, -23], c, 1)
  } else if (b.frame === 'tt') {
    L([9, -20], [12, -21], c, 1)
    L([9, -21], [16, -21], c, 1)
    L([10, -22], [12, -22], c, 1)
  } else if (b.frame === 'mtb') {
    // a flat bar seen end on is just its riser and the grip, with a brake lever down off the front: no drop
    L([9, -20], [12, -21], c, 1)
    L([12, -21], [13, -19], c, 1)
  } else {
    L([9, -20], [12, -20], c, 1)
    L([12, -20], b.frame === 'gravel' ? [13, -17] : [12, -17], c, 1)
  }
}

/** A suspension fork over the plain one, from the head tube's foot to the axle: thin steel stanchions into fat lower legs in the trim. */
export function fork(pen: Pen, b: BikeLook, top: Vec, axle: Vec): void {
  if (b.frame !== 'mtb') return
  pen.L(top, lerp(top, axle, 0.45), STEEL, 2)
  pen.L(lerp(top, axle, 0.4), axle, hex(b.trim), 3)
}

/** A steel frame's lugs, in its trim, at the joints. */
export function lugs(pen: Pen, b: BikeLook, joints: readonly Vec[]): void {
  if (b.frame !== 'steel') return
  for (const [x, y] of joints) {
    const [X, Y] = pen.P(x, y)
    pen.body.dot(X, Y, hex(b.trim))
  }
}

/** The chariot round the back wheel (axle at (-11, -7)): bronze sides, a red rail, a scrolled front, a scythe off the hub. */
export function chariot(pen: Pen, b: BikeLook): void {
  const bronze = hex(b.trim)
  const red = hex(b.spokes ?? ROMAN_RED)
  fill(
    pen,
    [
      [-19, -8],
      [-19, -13],
      [-16, -16],
      [-10, -17],
      [-4, -17],
      [-4, -8],
    ],
    bronze,
  )
  pen.L([-4, -17], [-2, -20], bronze, 2)
  pen.L([-17, -15], [-5, -16], red, 1)
  pen.L([-11, -7], [-21, -8], STEEL, 1)
  pen.L([-21, -8], [-23, -11], STEEL, 1)
}

/** The horse's head up on the stem, looking down the road, with a red mane. */
export function horse(pen: Pen, b: BikeLook): void {
  const bronze = hex(b.trim)
  pen.L([10, -19], [13, -26], bronze, 2)
  pen.L([13, -26], [17, -23], bronze, 2)
  pen.L([12, -28], [13, -27], bronze, 1)
  pen.L([9, -21], [11, -27], hex(b.spokes ?? ROMAN_RED), 1)
}

/** The horse's eye, after the outline so it stays sharp. */
export function horseEye(pen: Pen): void {
  const [X, Y] = pen.P(15, -25)
  pen.body.dot(X, Y, NIGHT)
}

// ---------- the rider ----------

/** A cape pinned at the shoulders and streaming back over the bike, drawn first so the rider stands in front of it. */
export function cape(pen: Pen, j: JerseyLook, shoulder: Vec): void {
  if (!j.cape) return
  const [sx, sy] = [shoulder[0] - 5, shoulder[1] + 31]
  const at = (x: number, y: number): Vec => [x + sx, y + sy]
  fill(pen, [at(6, -32), at(-6, -33), at(-18, -30), at(-25, -24), at(-21, -23), at(-23, -19), at(-16, -21), at(-12, -18), at(-6, -24), at(3, -28)], hex(j.cape))
}

/**
 * The jersey's pattern, over the torso's jersey pixels only (from `hip` to `shoulder`, 4 px thick): along the
 * spine from the hip and across it, negative at the back. `pen.body` holds the torso alone (and its shade line, which
 * keeps its own colour), so nothing else in the jersey's colour, like a white frame, takes the pattern.
 */
export function jerseyPattern(pen: Pen, j: JerseyLook, kit: Kit, hip: Vec, shoulder: Vec): void {
  if (j.pattern === 'plain') return
  const A = pen.P(hip[0], hip[1])
  const B = pen.P(shoulder[0], shoulder[1])
  const len = Math.hypot(B[0] - A[0], B[1] - A[1])
  const d = [(B[0] - A[0]) / len, (B[1] - A[1]) / len] as const
  const n = [-d[1], d[0]] as const
  const trim = j.trim.map(hex)
  const at = (along: number, across: number, x: number, y: number): Pixel | null => {
    const u = along / len
    switch (j.pattern) {
      case 'stripes':
        // thin lines up and down, on the screen's columns: lines along the leaning spine, 2 px apart, alias into a checker
        return mod(x, 3) === 0 ? trim[0]! : null
      case 'chevron': {
        // a V pointing down to the waist, its arms out to the back and the chest
        const v = along - len * 0.3 - Math.abs(across - 0.5) * 1.2
        return v >= 0 && v < 2.2 ? trim[0]! : null
      }
      case 'halves':
        // seen from the side, the back half in the trim and the chest half the base
        return across < 0.5 ? trim[0]! : null
      // the secret rider's brainrot kit is the deep-fried fade
      case 'clav':
      case 'fade': {
        // the base at the waist turning to the trim at the shoulders, dithered on the screen's grid so it holds still
        const t = (u - 0.2) / 0.6
        return t > bayer(x, y) ? trim[0]! : null
      }
      case 'checker':
        // 2 px squares on the screen's grid: any finer greys out, and squares turned with the torso break up
        return ((x >> 1) + (y >> 1)) % 2 === 1 ? trim[0]! : null
      case 'flames': {
        // tongues up from the hem, uneven across the jersey, each with a hot middle
        const tip = len * 0.55 + 3 * Math.sin(across * 1.9 + 0.6)
        return along < tip - 3 ? (trim[1] ?? trim[0]!) : along < tip ? trim[0]! : null
      }
      case 'band':
        return u > 0.5 && u < 0.75 ? trim[0]! : null
      case 'hoops':
        return Math.floor(along / 2) % 2 === 1 ? trim[0]! : null
      case 'sash':
        return Math.abs(along - len * 0.5 + across * 1.6) < 1.1 ? trim[0]! : null
      case 'dots':
        return (Math.round(along) + 3 * Math.round(across)) % 4 === 0 ? trim[0]! : null
      case 'lanes': {
        if (u < 0.4) return null
        const row = Math.min(3, Math.max(0, Math.floor(across + 2)))
        return trim[row] ?? null
      }
      case 'cuirass':
        // a shine down the back, the shadow under the chest
        return across < -1.2 ? (trim[1] ?? null) : across > 1.2 && u > 0.3 ? (trim[0] ?? null) : null
      case 'hog-rider':
        // the hog's hide: a darker stripe down its back, its belly paler, and bristles all over the rest
        if (across < -1.2) return trim[0] ?? null
        if (across > 0.9 && u > 0.1 && u < 0.85) return trim[1] ?? null
        return mhash(x + 7, y + 3) < 0.16 ? (trim[0] ?? null) : null
      default:
        return null
    }
  }
  const box = { x0: Math.floor(Math.min(A[0], B[0]) - 3), x1: Math.ceil(Math.max(A[0], B[0]) + 3), y0: Math.floor(Math.min(A[1], B[1]) - 3), y1: Math.ceil(Math.max(A[1], B[1]) + 3) }
  const { body } = pen
  for (let y = Math.max(0, box.y0); y <= Math.min(H - 1, box.y1); y++)
    for (let x = Math.max(0, box.x0); x <= Math.min(W - 1, box.x1); x++) {
      if (body.px[y * W + x] !== kit.jersey >>> 0) continue
      const vx = x - A[0]
      const vy = y - A[1]
      const c = at(vx * d[0] + vy * d[1], vx * n[0] + vy * n[1], x, y)
      if (c !== null) body.dot(x, y, c)
    }
}

/** The arm: the sleeve, or a bare arm with a bronze bracer under a cuirass (or the skeleton's bones, the hog's foreleg). */
export function arm(pen: Pen, j: JerseyLook, kit: Kit, shoulder: Vec, elbow: Vec, hand: Vec): void {
  const shop = shopCostume(j)
  if (shop) {
    // a shop costume's sleeve in its own stand-in, painted over by `costume`: to the wrist, short, or a vest's bare arm
    const sleeve = shop === 'lifeguard' ? kit.skin : COSTUME_STAND_IN.sleeve
    pen.L(shoulder, elbow, sleeve)
    pen.L(elbow, hand, LONG_SLEEVES.has(shop) ? sleeve : kit.skin)
    return
  }
  if (j.pattern === 'hog-rider') {
    // a foreleg in its hide, a trotter on the bars
    pen.L(shoulder, elbow, kit.jersey)
    pen.L(elbow, hand, kit.skin)
    pen.L(lerp(elbow, hand, 0.72), hand, hex(HOOF))
    return
  }
  const bare = j.pattern === 'cuirass' || j.pattern === 'skeleton'
  pen.L(shoulder, elbow, bare ? kit.skin : kit.jersey)
  if (j.pattern === 'skeleton') {
    // the elbow's knob, the bones either side of it
    pen.L(elbow, hand, kit.skin)
    const [X, Y] = pen.P(...elbow)
    pen.body.dot(X, Y + 1, kit.skin)
    return
  }
  pen.L(elbow, hand, kit.skin)
  if (bare) pen.L(lerp(elbow, hand, 0.25), lerp(elbow, hand, 0.8), hex(j.base))
}

/**
 * The far arm, behind the body (a unicycle's, out for balance), in the shade of the sleeve and the skin. A shop
 * costume's far sleeve has a stand-in of its own, painted over by `costume` a shade darker than the near one; the
 * skeleton's is bone, as its near arm is.
 */
export function farArm(pen: Pen, j: JerseyLook, kit: Kit, shoulder: Vec, elbow: Vec, hand: Vec): void {
  const shop = shopCostume(j)
  if (shop) {
    const sleeve = shop === 'lifeguard' ? kit.skinFar : COSTUME_STAND_IN.farSleeve
    pen.L(shoulder, elbow, sleeve)
    pen.L(elbow, hand, LONG_SLEEVES.has(shop) ? sleeve : kit.skinFar)
    return
  }
  const bare = j.pattern === 'cuirass' || j.pattern === 'skeleton'
  pen.L(shoulder, elbow, bare ? kit.skinFar : kit.jerseyShade)
  pen.L(elbow, hand, kit.skinFar)
}

/**
 * Where a leg goes: hip, knee and pedal, the far leg or the near one, and the shoe from the pedal (forward and flat unless
 * the pedals are out in front); `rider`, a body of its own from the shop (the skeleton's suit, bones and all).
 */
export interface LegAt {
  hip: Vec
  knee: Vec
  pedal: Vec
  far: boolean
  foot?: Vec
  rider?: RiderPattern | null
}

/** A leg from the hip through the knee to the pedal, in the pants' pattern (or a rider's own body). */
export function leg(pen: Pen, p: PantsLook, kit: Kit, at: LegAt): void {
  const { hip, knee, pedal, far: isFar, foot = [3, 0], rider = null } = at
  const { L } = pen
  const tone = (c: string): Pixel => (isFar ? shade(c) : hex(c))
  const shorts = isFar ? kit.shortsFar : kit.shorts
  const skin = isFar ? kit.skinFar : kit.skin
  if (rider === 'hog-rider') {
    // a hind leg in the hide all the way down, a bristle or two, and a trotter on the pedal in place of a shoe
    L(hip, knee, shorts, 3)
    L(knee, pedal, skin, 2)
    const [X, Y] = pen.P(...lerp(hip, knee, 0.5))
    pen.body.dot(X, Y, tone(HIDE_DARK))
    L(lerp(knee, pedal, 0.8), pedal, tone(HOOF), 2)
    L(pedal, [pedal[0] + 2, pedal[1]], tone(HOOF), 2)
    return
  }
  if (rider === 'skeleton') {
    // the black suit, the thigh bone and the shin bone printed down it, the kneecap between
    L(hip, knee, shorts, 3)
    L(knee, pedal, shorts, 2)
    L(lerp(hip, knee, 0.15), lerp(hip, knee, 0.85), skin, 1)
    L(lerp(knee, pedal, 0.15), lerp(knee, pedal, 0.85), skin, 1)
    const [X, Y] = pen.P(...knee)
    pen.body.dot(X, Y, skin)
  } else if (p.pattern === 'greaves') {
    // bare legs under the tunic, and bronze down the shin with a guard on the knee
    L(hip, lerp(hip, knee, 0.45), shorts, 3)
    L(lerp(hip, knee, 0.45), knee, skin, 3)
    L(knee, pedal, skin, 2)
    L(lerp(knee, pedal, 0.82), lerp(knee, pedal, 0.98), tone(p.socks), 2)
    L(lerp(knee, pedal, 0.08), lerp(knee, pedal, 0.78), tone(p.trim), 3)
    L(knee, lerp(knee, pedal, 0.12), tone(p.trim), 3)
  } else if (p.pattern === 'baggies') {
    // a pixel wider than bibs all the way down, past the knee, with a pocket on the side of the thigh
    L(knee, pedal, skin, 2)
    L(hip, knee, shorts, 4)
    L(knee, lerp(knee, pedal, 0.25), shorts, 3)
    L(lerp(hip, knee, 0.45), lerp(hip, knee, 0.7), tone(p.trim), 2)
  } else if (p.pattern === 'jeans') {
    // denim to the ankle, the cuff rolled up thick over a strip of sock
    L(hip, knee, shorts, 3)
    L(knee, lerp(knee, pedal, 0.66), shorts, 2)
    L(lerp(knee, pedal, 0.66), lerp(knee, pedal, 0.8), tone(p.trim), 3)
    L(lerp(knee, pedal, 0.86), pedal, tone(p.socks), 2)
  } else {
    L(hip, knee, shorts, 3)
    if (p.pattern === 'panel') L(lerp(hip, knee, 0.1), lerp(hip, knee, 0.9), tone(p.trim), 1)
    // a shop costume's knickers (socks in the trim's colour) cover the shin: no skin peeks out between the two
    L(knee, pedal, p.pattern === 'knickers' && p.trim === p.socks ? tone(p.socks) : skin, 2)
    const cover = p.pattern === 'tights' ? 0.85 : p.pattern === 'warmers' ? 0.5 : p.pattern === 'knickers' ? 0.3 : 0
    if (cover) L(knee, lerp(knee, pedal, cover), shorts, 2)
    if (p.pattern === 'knickers') {
      L(lerp(knee, pedal, 0.3), pedal, tone(p.socks), 2)
      for (const t of [0.5, 0.75]) {
        const [X, Y] = pen.P(...lerp(knee, pedal, t))
        pen.body.dot(X, Y, tone(p.trim))
      }
    }
  }
  L(pedal, [pedal[0] + foot[0], pedal[1] + foot[1]], p.pattern === 'greaves' ? tone(p.socks) : kit.shoe, 2)
}

/** The tunic's skirt flaring over the near thigh, drawn after it. */
export function tunic(pen: Pen, p: PantsLook, hip: Vec): void {
  if (p.pattern !== 'greaves') return
  const at = (x: number, y: number): Vec => [hip[0] + x, hip[1] + y]
  fill(pen, [at(-3, -1), at(3, -1), at(7, 3), at(5, 5), at(1, 4), at(-3, 5), at(-4, 2)], hex(p.base))
}

// ---------- the costumes ----------

/**
 * Stand-in colours a costume's jersey is drawn in (torso, its shade line, and a shop costume's near and far sleeves),
 * so `costume` can find exactly those pixels afterwards and paint the costume over them, the way the mockups were made.
 * Nothing else on the rider is ever these colours.
 */
export const COSTUME_STAND_IN = { jersey: hex('#010203'), shade: hex('#010204'), sleeve: hex('#010205'), farSleeve: hex('#010206') } as const

/** Which stand-in a costume is painting: the torso, its shade line, or a sleeve, near or far. */
export type CostumePart = 'torso' | 'shade' | 'sleeve' | 'far-sleeve'

export const isCostume = (j: JerseyLook): j is JerseyLook & { pattern: CostumePattern } => (COSTUME_PATTERNS as readonly string[]).includes(j.pattern)

/** What's painted over the stand-in colours: a costume, or the skeleton's ribcage on its suit. */
export type Painted = CostumePattern | 'skeleton'
export const paintedOver = (j: JerseyLook): Painted | null => (isCostume(j) ? j.pattern : j.pattern === 'skeleton' ? 'skeleton' : null)

const SEATED_HIP: Vec = [-5, -23]
const SEATED_SHOULDER: Vec = [5, -31]

/**
 * A costume's colour at a pixel of the seated rider (rider space), on the shade line or not: the mockups' own rules. A
 * shop costume's sleeves have stand-ins of their own, as its sleeves can differ from the torso.
 */
export function costumeColour(pattern: Painted, x: number, y: number, part: CostumePart = 'torso', skin = '#efb98f'): string {
  const sh = part === 'shade'
  const d = (x - SEATED_HIP[0]) * 0.62 + (y - SEATED_HIP[1]) * 0.78
  switch (pattern) {
    case 'skeleton': {
      // the black suit: the spine down the back in knuckles, ribs across the chest every other pixel, the pelvis's rim
      const u = (x - SEATED_HIP[0]) * 0.78 - (y - SEATED_HIP[1]) * 0.625
      const bone = sh ? '#b9b2a0' : BONE
      const suit = sh ? '#0b0c0f' : SUIT
      if (d < -1.1) return u > 1 && u < 12.5 && Math.round(u) % 2 === 0 ? bone : suit
      if (u < 1.4) return bone
      return u > 4 && u < 11 && Math.round(u) % 2 === 1 ? bone : suit
    }
    case 'hivis':
      // two silver bands (and the hem's), the vest's yellow-green round them
      return y === -27 || y === -30 || y === -24 ? (sh ? '#b9c0c8' : '#e8ecf0') : sh ? '#9bbd1c' : '#c8f02a'
    case 'hawaiian': {
      const h = mhash(x + 50, y + 80)
      if (h < 0.14) return '#f2c230'
      if (h < 0.24) return '#f4f4f0'
      if (h < 0.32) return '#e0383b'
      if (h < 0.42) return '#2fa35a'
      return sh ? '#0c5d62' : '#127f86'
    }
    case 'muscles':
      // painted on, in the rider's own skin
      if (sh) return darken(skin, 0.84)
      if (y <= -29 && x >= 2) return darken(skin, 0.91)
      if ((x + y) % 3 === 0 && d > 0) return darken(skin, 0.91)
      return skin
    case 'tux':
      if ((x === 4 || x === 5) && (y === -30 || y === -29)) return x === 4 ? '#1b1d22' : '#c8102e'
      if (d > 0.9 && y < -24 && x > -3) return '#f4f4f0'
      return sh ? '#0b0c0f' : '#15161a'
    case 'surcoat': {
      const u = (x - SEATED_HIP[0]) * 0.78 - (y - SEATED_HIP[1]) * 0.625
      if (x >= 6 && y > -30) return (x + y) % 2 ? '#8d949c' : '#b9c0c8'
      // a gold chevron, point down at the chest, rising round the side to the back (never a cross: Ray's call)
      if (Math.abs(u - (5.5 - d * 1.2)) < 0.9) return sh ? '#c9a227' : '#f2c230'
      return sh ? '#5c1723' : '#7a1f2e'
    }
    // the Hogbucks shop's coach outfits (core/wardrobe/costumes.ts COACH_INK), side on: `along` from the hip to the
    // shoulder, `d` across the body (the chest positive, the back negative)
    case 'tracksuit': {
      const k = COACH_INK.tracksuit
      const along = (x - SEATED_HIP[0]) * 0.78 - (y - SEATED_HIP[1]) * 0.625
      // ribbing at the hem and the collar, the white stripe down the side
      if (along < 1.2 || along > 11.6) return k.dark
      if (Math.abs(d) < 0.7) return k.stripe
      return sh ? k.dark : k.base
    }
    case 'toga': {
      const k = COACH_INK.toga
      const along = (x - SEATED_HIP[0]) * 0.78 - (y - SEATED_HIP[1]) * 0.625
      // a gold belt, and the drape's purple border across the body from the front at the hip to the back at the shoulder
      if (along > 2.4 && along < 3.6) return k.belt
      if (Math.abs(d - (3 - along * 0.5)) < 0.8) return k.border
      return sh ? k.fold : k.cloth
    }
    case 'guard': {
      const k = COACH_INK.guard
      const along = (x - SEATED_HIP[0]) * 0.78 - (y - SEATED_HIP[1]) * 0.625
      // a yellow vest, deep red at the neck, the whistle on the chest; bare arms
      if (part === 'sleeve' || part === 'far-sleeve') return skin
      if (along >= 11.8) return k.red
      if (d > 1.8 && along > 7 && along < 8.6) return k.whistle
      return sh ? k.topD : k.top
    }
    case 'santa': {
      const k = COACH_INK.santa
      const along = (x - SEATED_HIP[0]) * 0.78 - (y - SEATED_HIP[1]) * 0.625
      // white fur at the hem and the collar, a black belt with its buckle at the front
      if (along < 1.6 || along > 11.4) return k.fur
      if (along > 3 && along < 4.4) return d > 1.5 ? k.buckle : k.belt
      return sh ? k.dark : k.red
    }
    default:
      return shopCostumeColour(pattern, x, y, part, skin)
  }
}

/**
 * Paints a costume over the stand-in pixels. `toRider` takes a canvas pixel to rider space; a rider standing on the
 * pedals is mapped onto the seated torso the costumes were drawn on, so the bands and the bow tie stay where they go.
 */
export function costume(body: Canvas, pattern: Painted, toRider: (px: number, py: number) => Vec, hip: Vec, shoulder: Vec, skin?: string): void {
  const len = Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1])
  const u: Vec = [(shoulder[0] - hip[0]) / len, (shoulder[1] - hip[1]) / len]
  const n: Vec = [-u[1], u[0]]
  const sLen = Math.hypot(SEATED_SHOULDER[0] - SEATED_HIP[0], SEATED_SHOULDER[1] - SEATED_HIP[1])
  const su: Vec = [(SEATED_SHOULDER[0] - SEATED_HIP[0]) / sLen, (SEATED_SHOULDER[1] - SEATED_HIP[1]) / sLen]
  const sn: Vec = [-su[1], su[0]]
  const seated = hip[0] === SEATED_HIP[0] && hip[1] === SEATED_HIP[1] && shoulder[0] === SEATED_SHOULDER[0] && shoulder[1] === SEATED_SHOULDER[1]
  const jersey = COSTUME_STAND_IN.jersey >>> 0
  const shade = COSTUME_STAND_IN.shade >>> 0
  const sleeve = COSTUME_STAND_IN.sleeve >>> 0
  const farSleeve = COSTUME_STAND_IN.farSleeve >>> 0
  for (let i = 0; i < W * H; i++) {
    const v = body.px[i]
    if (v !== jersey && v !== shade && v !== sleeve && v !== farSleeve) continue
    let [x, y] = toRider(i % W, Math.floor(i / W))
    // a shop costume's sleeves are painted in the arm's own place, whatever the pose; the far one a shade darker
    if (v === sleeve || v === farSleeve) {
      const c = costumeColour(pattern, Math.round(x), Math.round(y), v === sleeve ? 'sleeve' : 'far-sleeve', skin)
      body.px[i] = (v === sleeve ? hex(c) : shadeOf(c)) >>> 0
      continue
    }
    if (!seated) {
      const ax = x - hip[0]
      const ay = y - hip[1]
      const along = ((ax * u[0] + ay * u[1]) * sLen) / len
      const across = ax * n[0] + ay * n[1]
      x = SEATED_HIP[0] + along * su[0] + across * sn[0]
      y = SEATED_HIP[1] + along * su[1] + across * sn[1]
    }
    body.px[i] = hex(costumeColour(pattern, Math.round(x), Math.round(y), v === shade ? 'shade' : 'torso', skin)) >>> 0
  }
}

// ---------- the shop's riders' heads, round the head's pixel (X, Y) ----------

/**
 * The hog rider's head round the head's own disc (under the helmet): a deep jowl, a long snout jutting out in front at
 * mouth height to a brown disc, and an ear standing up behind the helmet. Before the outline, so it's all one shape.
 */
export function hogHead(body: Canvas, X: number, Y: number): void {
  const hide = hex(HIDE)
  // the jowl, a pixel deeper than a face, down to the chin
  body.rect(X - 2, Y + 3, 6, 2, hide)
  // the snout: five pixels out past the face, the lower jaw under it, then the disc on the end
  const snout = hex(SNOUT)
  body.rect(X + 3, Y + 1, 5, 2, snout)
  body.rect(X + 2, Y + 3, 6, 1, shade(SNOUT))
  // the disc on the end, a pixel taller than the snout above and below, flat as a pig's
  body.rect(X + 8, Y, 2, 4, hex(SNOUT_DISC))
  // the ear, standing up behind the helmet's back, its inside darker
  const ear = hex(HIDE_DARK)
  body.rect(X - 6, Y - 6, 3, 2, hide)
  body.rect(X - 6, Y - 7, 2, 1, hide)
  body.dot(X - 6, Y - 8, hide)
  body.dot(X - 7, Y - 9, hide)
  body.dot(X - 5, Y - 6, ear)
  body.dot(X - 5, Y - 7, ear)
}

/** The secret rider's pixel head's box on the canvas, its chin over the neck at the head's point (X, Y): where the photo goes over it. */
export function clavHeadBox(X: number, Y: number): { x: number; y: number; w: number; h: number } {
  const { rows, chin } = CLAV_ROAD
  return { x: X - chin, y: Y + 4 - rows.length + 1, w: rows[0]!.length, h: rows.length }
}

/** The secret rider's pixel head (clav-head.ts), its chin on the neck, in place of the head and the helmet: the photo's fallback. */
export function clavHead(body: Canvas, X: number, Y: number): void {
  const { rows, pal } = CLAV_ROAD
  const { x: left, y: top } = clavHeadBox(X, Y)
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]!]
      if (c) body.dot(left + i, top + j, hex(c))
    }
  })
}

/** The face under the helmet: the rider's eye, the skull's socket and grin, the hog's small eye and nostrils, or none (a photo). */
export type FaceStyle = 'human' | 'skull' | 'hog' | 'none'
export const faceStyle = (j: JerseyLook): FaceStyle => {
  const r = riderOf(j)
  return r === 'skeleton' ? 'skull' : r === 'hog-rider' ? 'hog' : r === 'clav' ? 'none' : 'human'
}

/** The eye (or the skull's socket and teeth, the hog's eye and snout), after the outline so it stays sharp. */
function face(body: Canvas, X: number, Y: number, style: FaceStyle): void {
  if (style === 'skull') {
    body.rect(X + 1, Y, 2, 2, NIGHT)
    body.dot(X + 3, Y + 1, NIGHT)
    body.dot(X + 1, Y + 2, NIGHT)
    body.dot(X + 3, Y + 2, NIGHT)
    return
  }
  if (style === 'hog') {
    // a small eye set back from the snout, clear of the helmet's rim; the nostril in the disc; the mouth under the
    // snout and a small tusk curling up out of it
    body.dot(X + 1, Y + 1, NIGHT)
    body.dot(X + 9, Y + 1, NIGHT)
    body.dot(X + 9, Y + 2, hex(darken(SNOUT_DISC, 0.75)))
    body.rect(X + 3, Y + 4, 3, 1, hex(darken(HIDE, 0.6)))
    body.dot(X + 6, Y + 4, hex(TUSK))
    body.dot(X + 7, Y + 3, hex(TUSK))
    return
  }
  body.rect(X + 1, Y, 3, 1, NIGHT)
}

/** The sleeve's colour, for an arm drawn off the sprite (the one holding the foam finger up). */
export function sleeveColour(look: Look): string {
  const j = look.jersey
  if (j.pattern === 'cuirass' || j.pattern === 'skeleton') return look.body.skin
  if (j.pattern === 'clav') return j.trim[0] ?? j.base
  const shop = shopCostume(j)
  if (shop === 'lifeguard') return look.body.skin
  const painted = paintedOver(j)
  if (painted) return costumeColour(painted, 7, -28, shop ? 'sleeve' : 'torso', look.body.skin)
  return j.base
}

// ---------- the helmet, round the head's pixel (X, Y), radius 3.6 ----------

/** A ponytail out the back, drawn before the helmet so its back edge sits over where it's tied. Male riders draw no hair: it's all under the helmet. */
export function hair(body: Canvas, b: BodyLook, X: number, Y: number): void {
  if (b.sex !== 'female') return
  const c = hex(b.hair)
  for (const [dx, dy] of PONYTAIL) body.dot(X + dx, Y + dy, c)
}
const PONYTAIL = [[-5, -1], [-5, 0], [-6, 0], [-6, 1], [-7, 1]] as const

/**
 * A cotton cap or a beanie, drawn in place of the helmet's dome: snug on the head, no brim. Returns false for a
 * helmet, whose dome sprites.ts draws as it always has.
 */
export function dome(body: Canvas, h: HelmetLook, X: number, Y: number): boolean {
  if (h.shape !== 'cap' && h.shape !== 'propeller') return false
  const shell = hex(h.shell)
  const trim = hex(h.trim)
  // half widths from the crown down to the band, a pixel proud of the head where the helmet stands two off it
  const rows = h.shape === 'cap' ? [2, 3, 4, 4] : [2, 3, 4, 4, 4]
  rows.forEach((w, i) => body.rect(X - w, Y - rows.length + i, 2 * w + 1, 1, shell))
  if (h.shape === 'cap') {
    // the band round the bottom, and the short peak flipped up off its front
    body.rect(X - 4, Y - 1, 9, 1, trim)
    body.rect(X + 5, Y - 2, 1, 2, trim)
    body.dot(X + 6, Y - 3, trim)
  } else {
    // a stripe round the beanie
    body.rect(X - 4, Y - 3, 9, 1, trim)
  }
  return true
}

/** What the shape adds to the plain dome, before the outline. `spin` turns the propeller (a frame counter that runs with speed). */
export function helmet(body: Canvas, h: HelmetLook, X: number, Y: number, spin = 0): void {
  const shell = hex(h.shell)
  if (h.shape === 'mtb') {
    // the visor peak out over the eyes, a thin plate stepping down (any thicker and it reads as a beak), and the
    // shell down lower round the back of the head
    const trim = hex(h.trim)
    body.rect(X + 1, Y - 3, 4, 1, trim)
    body.rect(X + 5, Y - 2, 3, 1, trim)
    body.rect(X - 5, Y, 2, 1, shell)
  }
  if (h.shape === 'propeller') {
    // a button and stalk on the crown, and two blades seen from just above, a third of a half turn each frame
    const trim = hex(h.trim)
    const blade = hex(h.crest ?? h.trim)
    body.rect(X, Y - 7, 1, 2, trim)
    const hub = Y - 8
    const pose = mod(spin, 3)
    if (pose === 0) body.rect(X - 4, hub, 9, 1, blade)
    else
      for (let i = 1; i <= 3; i++) {
        const dy = i === 1 ? 0 : pose === 1 ? 1 : -1
        body.dot(X - i, hub + dy, blade)
        body.dot(X + i, hub - dy, blade)
      }
    body.dot(X, hub, trim)
  }
  if (h.shape === 'aero') {
    body.rect(X - 7, Y - 2, 3, 1, shell)
    body.rect(X - 6, Y - 3, 2, 1, shell)
    body.rect(X - 8, Y - 1, 2, 1, shell)
  }
  if (h.shape === 'crested') {
    // the bowl comes down over the face, a guard flares at the nape, and a plume stands front to back over the top
    body.disc(X, Y, 4.2, shell)
    body.rect(X - 6, Y + 1, 2, 2, shell)
    const crest = hex(h.crest ?? h.trim)
    for (let dy = -11; dy <= -4; dy++)
      for (let dx = -9; dx <= 8; dx++) {
        const r = Math.hypot(dx + 0.5, dy + 1)
        if (r >= 5.6 && r <= 9.2) body.dot(X + dx, Y + dy, crest)
      }
  }
}

/**
 * What the shape adds after the outline: the stripe or dots, the strips, the lens, the eye slot. Then the eyewear over
 * the eye, under a track visor's lens, and none behind the crested helm's face.
 */
export function helmetDetails(body: Canvas, h: HelmetLook, X: number, Y: number, kit: Kit, e?: EyewearLook, style: FaceStyle = 'human'): void {
  if (style === 'none') return
  const trim = hex(h.trim)
  const eye = () => {
    face(body, X, Y, style)
    if (e) eyewear(body, e, X, Y)
  }
  switch (h.shape) {
    case 'road':
      if (h.dots) for (const [dx, dy] of [[-3, -3], [0, -5], [2, -3], [-1, -2]] as const) body.dot(X + dx, Y + dy, trim)
      else body.rect(X - 2, Y - 4, 3, 1, kit.stripe)
      return eye()
    case 'aero':
      body.rect(X - 5, Y - 4, 5, 1, trim)
      return eye()
    case 'leather':
      body.rect(X - 3, Y - 5, 6, 1, trim)
      body.rect(X - 4, Y - 3, 8, 1, trim)
      return eye()
    case 'cap':
    case 'mtb':
    case 'propeller':
      return eye()
    case 'visor':
      if (style !== 'human') face(body, X, Y, style)
      if (e) eyewear(body, e, X, Y)
      body.rect(X + 1, Y - 1, 4, 2, trim)
      return
    case 'crested':
      // the eye slot, the opening down the face beside the nose guard, a glint on the bowl
      body.rect(X + 1, Y - 1, 4, 1, NIGHT)
      body.rect(X + 3, Y, 1, 3, NIGHT)
      body.dot(X - 1, Y - 3, hex('#e8c374'))
      return
  }
}

// ---------- eyewear, at the eye: the dark 3 px slot at (X + 1..X + 3, Y), the face's front at X + 4 ----------

/** Glasses over the eye, after the outline so they stay crisp; each has an arm back to the ear in the frame's colour. */
export function eyewear(body: Canvas, e: EyewearLook, X: number, Y: number): void {
  if (e.shape === 'none') return
  const frame = hex(e.frame)
  const lens = hex(e.lens)
  switch (e.shape) {
    case 'wrap':
      // one lens from the temple round past the front of the face, deeper at the front, with a glint so dark
      // lenses read as glass and not as a long eye
      body.rect(X - 1, Y, 2, 1, frame)
      body.rect(X + 1, Y, 5, 1, lens)
      body.rect(X + 3, Y + 1, 2, 1, lens)
      body.dot(X + 4, Y, mix(lens, hex(BRAND.board), 0.45))
      return
    case 'round':
      // a small ring round a glint of glass, the eye just behind it
      body.rect(X - 1, Y, 2, 1, frame)
      body.dot(X + 3, Y - 1, frame)
      body.dot(X + 2, Y, frame)
      body.dot(X + 4, Y, frame)
      body.dot(X + 3, Y + 1, frame)
      body.dot(X + 3, Y, lens)
      return
    case 'shield':
      // one wide lens under a rim, out past the face
      body.rect(X - 1, Y - 1, 7, 1, frame)
      body.rect(X + 1, Y, 5, 1, lens)
      body.rect(X + 1, Y + 1, 4, 1, lens)
      return
    case 'goggles':
      // a strap round the helmet to a round cup over the eye, its glass in the middle
      body.rect(X - 4, Y - 2, 5, 1, frame)
      body.rect(X + 1, Y - 1, 4, 3, frame)
      body.rect(X + 2, Y, 2, 1, lens)
      return
  }
}
