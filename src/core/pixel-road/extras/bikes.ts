// What the Hogbucks shop's bikes do on the Pixel Road besides being ridden
// (core/hogbucks/shop.ts, wardrobe/bike-kinds.ts): the cruiser's basket
// bounces on the bumps, the recumbent's flag whips in the wind of riding, the
// unicycle's arms wobble and windmill on a climb, the trolley's front wheel
// shimmies, the Big Wheel's front wheel blurs over 100 rpm, the BMX hops at
// the top of every climb and a glint runs slowly along the gold bike. The
// second shelf: the office chair spins a full turn at the top of a climb, the
// horse's mane and the war hog's banner stream, Sir Loin waves from the
// rickshaw, the hoverboard bobs over a shadow that pulses and a faint glow,
// the rocket's flame grows with the watts and smokes over FTP, the mower
// sprays clippings and leaves a cut stripe, and the tub trails bubbles. Off
// the bike (the Wardrobe) each shows off on a loop; under Reduce Motion
// nothing moves and the trails are off. Most of it is the sprite's `phase`
// (sprites-shop.ts and sprites-shop-more.ts draw it); the glint, the glow,
// the flame and the trails are drawn over and behind the sprite, and the hop
// and the hover lift the whole rider.
import { flameAt, hopAt, previewHop, previewSpin, spinAt, type BikeLook } from '../../wardrobe'
import { ROCKET_NOZZLE } from '../sprites-shop-more'
import { fade, mhash, type Pen, type Vec } from './pen'
import { overFtp, type Moment } from './shared'

type Frame = BikeLook['frame']

/** How high the BMX's bunny hop goes, art px. */
export const HOP_PX = 6

/** The basket's height off its rest, px, a few steps after each bump in the road (one every eight metres or so). */
function basketBounce(m: Moment): number {
  if (!m.moving && !m.preview) return 0
  for (let k = 0; k < 4; k++) if (mhash(m.step - k, 31) < 0.14) return [2, 0, 1, 0][k]!
  return 0
}

/** The flag: how hard it streams (0 hanging, 1 flying, 2 straight out) times four, plus its flutter frame. */
function flagPhase(m: Moment): number {
  const level = m.preview ? 2 : m.speedKmh < 8 ? 0 : m.speedKmh < 25 ? 1 : 2
  const rate = [0.25, 0.5, 1][level]!
  return level * 4 + (Math.floor(m.t * rate) % 4)
}

/** The unicycle's arms: wobbling for balance (0 to 7), or windmilling on a climb (8 and on, a step each two ticks). */
function armsPhase(m: Moment): number {
  const climbing = m.preview ? m.t % 80 < 40 : m.gradePct >= 3
  return climbing ? 8 + (Math.floor(m.t / 2) % 8) : Math.floor(m.t / 3) % 8
}

/** The office chair's spin, in eighths of a turn: over each crest a climb leads up to, on a loop off the bike. */
function spinPhase(m: Moment, metres: number, grade: ((m: number) => number) | undefined): number {
  const u = m.preview ? previewSpin(m.t * 0.11) : grade ? spinAt(metres, grade) : 0
  return Math.round(u * 8) % 8
}

/** A mane, a tail or a banner: 0 hanging at a stop, else 1 to 4, a flutter frame, quicker the faster the wind of riding. */
function streamPhase(m: Moment): number {
  if (!m.moving && !m.preview) return 0
  const rate = m.preview ? 0.5 : m.speedKmh < 12 ? 0.34 : m.speedKmh < 28 ? 0.5 : 1
  return 1 + (Math.floor(m.t * rate) % 4)
}

/** Sir Loin's wave from the rickshaw: a step every few ticks, about a wave a second; his arm rests at a stop. */
function wavePhase(m: Moment): number {
  if (!m.moving && !m.preview) return 0
  return 1 + (Math.floor(m.t / 3) % 4)
}

/**
 * The sprite's phase for a shop bike at this moment (0 at rest, and always under Reduce Motion); the office chair's spin
 * needs where the rider is (`metres`) and the road's pose grade at a distance (`grade`).
 */
export function bikePhase(frame: Frame, m: Moment, metres = 0, grade?: (m: number) => number): number {
  if (m.still) return 0
  switch (frame) {
    case 'chair':
      return spinPhase(m, metres, grade)
    case 'horse':
    case 'warhog':
      return streamPhase(m)
    case 'rickshaw':
      return wavePhase(m)
    case 'cruiser':
      return basketBounce(m)
    case 'recumbent':
      return flagPhase(m)
    case 'unicycle':
      return armsPhase(m)
    case 'cart':
      return m.moving || m.preview ? m.t % 4 : 0
    case 'bigwheel':
      // over 100 rpm, latched so a cadence hovering there never flickers it; on the Wardrobe for three seconds in six
      return (m.preview ? m.t % 54 < 27 : m.spinning) ? 1 : 0
    default:
      return 0
  }
}

/**
 * How high the BMX is off the road, art px: over each crest a climb leads up to (`grade` is the road's pose grade at a
 * distance, `metres` where the rider is), on a loop off the bike, never under Reduce Motion.
 */
export function bikeLift(frame: Frame, m: Pick<Moment, 'still' | 'preview' | 't'>, metres: number, grade: (m: number) => number): number {
  if (m.still) return 0
  // the hoverboard bobs a pixel up and down, slowly, the rider and all
  if (frame === 'hover') return hoverBob(m.t)
  if (frame !== 'bmx') return 0
  const u = m.preview ? previewHop(m.t * 0.11) : hopAt(metres, grade)
  return Math.round(u * HOP_PX)
}

/** The hoverboard's bob at tick `t`: up a pixel for about a second and a half, then down for as long. */
export function hoverBob(t: number): number {
  return Math.sin(t * 0.11 * 2.1) > 0 ? 1 : 0
}

/** The gold bike's main triangle, the way the glint runs round it. */
const GLINT_PATH: readonly Vec[] = [
  [-5, -19],
  [7, -18],
  [8, -14],
  [-1, -6],
  [-5, -19],
]
/** Each side of it, and all of them, px: worked out once. */
const GLINT_LENS = GLINT_PATH.slice(1).map((p, i) => Math.hypot(p[0] - GLINT_PATH[i]![0], p[1] - GLINT_PATH[i]![1]))
const GLINT_ROUND = GLINT_LENS.reduce((a, b) => a + b, 0)
/** The glint goes round in this many ticks, once every `GLINT_EVERY` (about two seconds in six). */
const GLINT_TICKS = 18
const GLINT_EVERY = 54

/** Where the glint is along its path at tick `t`, or null between runs. */
export function glintAt(t: number): Vec | null {
  const k = t % GLINT_EVERY
  if (k >= GLINT_TICKS) return null
  let d = (k / GLINT_TICKS) * GLINT_ROUND
  for (let i = 0; i < GLINT_LENS.length; i++) {
    const len = GLINT_LENS[i]!
    if (d <= len || i === GLINT_LENS.length - 1) {
      const s = Math.min(1, d / len)
      const a = GLINT_PATH[i]!
      const b = GLINT_PATH[i + 1]!
      return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]
    }
    d -= len
  }
  return null
}

/** A soft gleam sliding round the gold frame now and then: steady, never a flash, and none under Reduce Motion. */
export function goldGlint(g: Pen, m: Moment): void {
  if (m.still) return
  const at = glintAt(m.t)
  if (!at) return
  // eased in and out at the ends of its run, so it never pops on or off
  const k = m.t % GLINT_EVERY
  const ease = Math.min(1, k / 3, (GLINT_TICKS - k) / 3)
  g.attach()
  g.use('fx')
  g.glow(at[0], at[1], 3.2, '#fff6cf', 0.75 * ease)
  g.soft(at[0], at[1], '#ffffff', 0.9 * ease)
}

/**
 * How far back a trail starts on a bike longer than the road bike, px: behind the tandem's back wheel, the rickshaw's
 * cab (no trail ever goes under Sir Loin), the horse's tail and the war hog's, the recumbent's back wheel.
 */
export function trailShift(frame: Frame): number {
  switch (frame) {
    case 'tandem':
      return -14
    case 'rickshaw':
      return -12
    case 'horse':
      return -8
    case 'warhog':
      return -6
    case 'recumbent':
      return -4
    default:
      return 0
  }
}

// ---------------- the second shelf's effects ----------------

/** The shop bikes with something drawn round the sprite: a glint, a glow and shadow, a flame, clippings and a stripe, bubbles. */
export const bikeHasExtras = (frame: Frame): boolean => frame === 'gold' || frame === 'hover' || frame === 'rocket' || frame === 'mower' || frame === 'tub'

/** The road's y (rider space) at x behind or ahead of the rider. */
const floor = (g: Pen, x: number): number => -g.ground(x)
/** The flame's flicker by tick, px; and its colour along it, from the nozzle out. */
const FLICKER = [0, 1, 0, -1] as const
const flameInk = (q: number): string => (q < 0.3 ? '#fff3c4' : q < 0.6 ? '#ffd04a' : q < 0.85 ? '#ff8a2a' : '#e8501a')

/** The rocket's flame, px: from a pilot light coasting to its longest at 130 % of FTP; on the Wardrobe it grows and dies back on a loop. */
export function flameLength(m: Moment): number {
  const effort = m.preview ? 0.65 + 0.65 * Math.sin(m.t * 0.11 * 0.9) : m.effort
  return Math.round(2 + 16 * flameAt(effort))
}

/**
 * The rocket bike's flame out of the nozzle, its length following the watts, flickering (steady under Reduce Motion);
 * and over FTP, latched so it never flickers at FTP in ERG, a trail of smoke along the road behind while rolling.
 */
function rocketFx(g: Pen, m: Moment): void {
  const [nx, ny] = ROCKET_NOZZLE
  const len = flameLength(m) + (m.still ? 0 : FLICKER[m.t % 4]!)
  g.attach()
  g.use('backfx')
  for (let i = 0; i <= len; i++) {
    const q = i / Math.max(1, len)
    const half = (1 - q) * 1.8 + 0.3
    const col = flameInk(q)
    for (let dy = -Math.ceil(half); dy <= Math.ceil(half); dy++) {
      if (Math.abs(dy) > half + 0.2) continue
      g.soft(nx - i, ny + dy, col, (1 - q * 0.55) * (1 - Math.abs(dy) / (half + 1)))
    }
  }
  g.glow(nx - 1, ny, 3.5, '#ffd04a', 0.45)
  if (!overFtp(m) || m.still || !(m.moving || m.preview)) return
  g.world()
  for (let i = 0; i < 9; i++) {
    const age = (m.t * 0.9 + i * 4) % 36
    const x = nx - 4 - age * 2.4
    const y = Math.min(floor(g, x) - 2, ny - age * 0.45 - mhash(i, 5) * 2)
    g.glow(x, y, 1.6 + age * 0.13, '#b8bec8', 0.75 - age / 46)
  }
  g.attach()
}

/** The mower's clippings sprayed out of the deck's chute, falling on the road behind, and the freshly cut stripe it leaves there. */
function mowerFx(g: Pen, m: Moment): void {
  if (m.still || !(m.moving || m.preview)) return
  g.world()
  g.use('backfx')
  // the stripe along the road behind, mown in light and dark bands, fading out behind
  for (let x = -12; x > -96; x--) {
    const a = Math.min(1, (x + 96) / 40) * 0.85
    const band = Math.floor((x + (m.preview ? 0 : m.step * 3)) / 6) % 2 === 0
    const y0 = floor(g, x)
    g.soft(x, y0, band ? '#9be07a' : '#6fc25a', a)
    g.soft(x, y0 + 1, band ? '#86d067' : '#5fae4c', a * 0.9)
  }
  // clippings arcing out of the chute and back
  for (let i = 0; i < 14; i++) {
    const age = (m.t * 1.4 + i * (24 / 14)) % 24
    const x = 4 - age * 1.9 - mhash(i, 2) * 3
    const y = Math.min(floor(g, x), -3 - Math.sin((age / 24) * Math.PI) * (4 + mhash(i, 3) * 5))
    g.soft(x, y, i % 3 ? '#8fd16a' : '#c6f09a', 0.95 - age / 30)
  }
  g.attach()
}

/** Bubbles off the bathtub, drifting up and back over the road. */
function tubFx(g: Pen, m: Moment): void {
  if (m.still) return
  g.world()
  g.use('backfx')
  const drift = m.moving || m.preview ? 1.6 : 0.3
  for (let i = 0; i < 10; i++) {
    const age = (m.t * 0.7 + i * 3.6) % 36
    const x = -8 + mhash(i, 4) * 12 - age * drift
    const y = -20 - age * 0.9 + Math.sin(age * 0.45 + i) * 1.5
    const r = 1.2 + mhash(i, 9) * 1.4
    g.ring(x, y, r, r, fade('#cfefff', 0.9 - age / 42))
    g.soft(x - r * 0.4, y - r * 0.4, '#ffffff', 0.85 - age / 42)
  }
  g.attach()
}

/** The hoverboard's faint glow under the deck, and its shadow on the road pulsing as it bobs (steady under Reduce Motion). */
function hoverFx(g: Pen, m: Moment, glow: string): void {
  const up = m.still ? 0 : hoverBob(m.t)
  g.world()
  g.use('backfx')
  const y0 = floor(g, 0)
  const w = up ? 9 : 11
  for (let x = -w; x <= w; x++) {
    const k = 1 - Math.abs(x) / (w + 1)
    g.soft(x, y0, '#1b1d22', (up ? 0.3 : 0.42) * k)
    if (Math.abs(x) < w - 2) g.soft(x, y0 - 1, '#1b1d22', (up ? 0.12 : 0.2) * k)
  }
  // the glow in front of the outline under the deck, faint, steady
  g.attach()
  g.use('fx')
  for (let x = -11; x <= 9; x += 2) g.glow(x, -3, 2.6, glow, 0.38)
}

/** Whatever a shop bike draws round its sprite (the gold bike's glint, the second shelf's effects). */
export function bikeExtras(g: Pen, look: { bike: BikeLook }, m: Moment): void {
  switch (look.bike.frame) {
    case 'gold':
      return goldGlint(g, m)
    case 'rocket':
      return rocketFx(g, m)
    case 'mower':
      return mowerFx(g, m)
    case 'tub':
      return tubFx(g, m)
    case 'hover':
      return hoverFx(g, m, look.bike.trim)
    default:
      return
  }
}
