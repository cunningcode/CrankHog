// The Hogbucks shop's second shelf of bikes in pixels (core/hogbucks/shop.ts;
// how each is ridden is wardrobe/bike-kinds.ts), drawn the way sprites-shop.ts
// draws the first: an office chair pushed along by the feet, a ride-on mower
// with pedals in its footwell, a horse and a war hog galloping a stride to
// each turn of the cranks, a hoverboard whose rider pedals thin air, a bathtub
// on wheels, and a rickshaw with Sir Loin in the back. The rocket bike is a
// road bike with a rocket on a rack (`rocketPack`, which sprites.ts draws on
// it); its flame and smoke, the mower's clippings and stripe, the tub's
// bubbles and the hoverboard's glow and shadow are extras (extras/bikes.ts).
//
// Everything here is a function declaration: sprites.ts and sprites-shop.ts
// read this module while it's still loading, and only hoisted functions are
// there for them at that point.
import type { BikeLook } from '../wardrobe'
import { hex, mix, type Pixel } from './color'
import { BRAND } from './palettes'
import { Canvas } from './sprite-parts'
import { hogFace, hogHead, hogKit, PEDAL_FRAMES, SPOKE_FRAMES } from './sprites'
import { crankFront, tools, type ShopSprite, type ShopSpriteCtx, type Skeleton } from './sprites-shop'
import * as Wd from './sprites-wardrobe'

type Vec = readonly [number, number]
type Tools = ReturnType<typeof tools>

const TAU = Math.PI * 2

function ink(c: string): Pixel {
  return hex(c)
}
const NIGHT = (): Pixel => hex(BRAND.night)
const STEEL = (): Pixel => ink('#c9ccd1')
const DARK = (): Pixel => ink('#2a2f3c')
const LEATHER = (): Pixel => ink('#5a3a1e')

function crankAngle(key: ShopSpriteCtx['key']): number {
  return (key.frame / PEDAL_FRAMES) * TAU
}
function spokeAngle(key: ShopSpriteCtx['key']): number {
  return (key.spoke / SPOKE_FRAMES) * (Math.PI / 2)
}

/** Points round an ellipse, for filling. */
function ell(c: Vec, rx: number, ry: number, n = 20): Vec[] {
  const out: Vec[] = []
  for (let i = 0; i < n; i++) out.push([c[0] + Math.cos((i / n) * TAU) * rx, c[1] + Math.sin((i / n) * TAU) * ry])
  return out
}

/** A two-bone limb's middle joint: bending forward (a horse's knee, a rider's), or back (a hock). */
function kneeOf(hip: Vec, foot: Vec, l1: number, l2: number, back: boolean): Vec {
  const dx = foot[0] - hip[0]
  const dy = foot[1] - hip[1]
  const d = Math.max(1e-3, Math.min(Math.hypot(dx, dy), l1 + l2 - 1e-6))
  const th = Math.atan2(dy, dx)
  const al = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
  const a = back ? th + al : th - al
  return [hip[0] + Math.cos(a) * l1, hip[1] + Math.sin(a) * l1]
}

// ---------------- the gallop, for the horse and the war hog ----------------

/**
 * The pedal frame each hoof lands on: the far hind, the near hind, the far fore, the near fore, two frames apart, each
 * on the ground for three of the eight. A four-beat gallop, a stride to every turn of the cranks, with a hoof always
 * down (so the mount never leaves the road the way the bikes never do).
 */
function landsOn(leg: 'farHind' | 'nearHind' | 'farFore' | 'nearFore'): number {
  return { farHind: 0, nearHind: 2, farFore: 4, nearFore: 6 }[leg]
}

/** A mane's, a tail's or a banner's flutter, by frame. */
const FLUTTER = [0, -1, 0, 1] as const

/** How far a mount's body rises on pedal frame `f`, px: up a pixel on the frames only one hoof carries it. */
function gallopRise(f: number): number {
  return f % 2
}

/** Where a hoof is on frame `f`, from where its leg hangs: going back along the road while it's down, lifted coming forward. */
function hoofAt(joint: Vec, lands: number, f: number, reach: number, lift: number): Vec {
  const k = (f - lands + PEDAL_FRAMES) % PEDAL_FRAMES
  // (a hoof down sits a row up, so its outline is what meets the road, as a tyre does)
  if (k < 3) return [joint[0] + reach * (1 - k), -2]
  const s = (k - 2) / 6
  return [joint[0] - reach + 2 * reach * s, -3 - lift * Math.sin(Math.PI * s)]
}

/** A mount's leg on frame `f`: thigh, shank and hoof (a hind leg's hock bends back). */
function mountLeg(t: Tools, joint: Vec, lands: number, f: number, o: { l1: number; l2: number; reach: number; lift: number; back: boolean; col: Pixel; hoof: Pixel; th: [number, number] }): void {
  const hoof = hoofAt(joint, lands, f, o.reach, o.lift)
  const knee = kneeOf(joint, hoof, o.l1, o.l2, o.back)
  t.L(joint, knee, o.col, o.th[0])
  t.L(knee, hoof, o.col, o.th[1])
  t.L([hoof[0] - 1, hoof[1]], [hoof[0] + 1, hoof[1]], o.hoof, 2)
}

// ---------------- where the rider is ----------------

/** Where the rider is on the second shelf's bikes, on pedal frame `pedal` (none of them can be stood on). */
export function moreSkeleton(frame: BikeLook['frame'], _standing: boolean, pedal: number): Skeleton | null {
  switch (frame) {
    case 'chair':
      // sat up on the seat, a touch back against the backrest
      return { hip: [-2, -14], shoulder: [-1, -26], head: [1, -30] }
    case 'mower':
      // sat on the high-backed seat over the back wheels
      return { hip: [-7, -16], shoulder: [-5, -28], head: [-2, -32] }
    case 'horse': {
      // astride in the saddle, rising with the horse
      const r = gallopRise(pedal)
      return { hip: [-2, -23 - r], shoulder: [2, -34 - r], head: [5, -38 - r] }
    }
    case 'hover':
      // on the seat post over the board, pedalling nothing
      return { hip: [-5, -26], shoulder: [5, -34], head: [9, -37] }
    case 'tub':
      // sat in the bath, the foam up to the chest
      return { hip: [-2, -13], shoulder: [1, -25], head: [4, -29] }
    case 'rickshaw':
      // sat up on the puller's saddle, out in front of the cab
      return { hip: [7, -22], shoulder: [10, -33], head: [13, -37] }
    case 'warhog': {
      const r = gallopRise(pedal)
      return { hip: [-3, -23 - r], shoulder: [1, -34 - r], head: [4, -38 - r] }
    }
    default:
      return null
  }
}

/** The office chair spun round (its sprite's phase is how far, in eighths of a turn); nothing else turns. */
export function turnOf(frame: BikeLook['frame'], phase: number): Skeleton['turn'] {
  if (frame !== 'chair' || phase % 8 === 0) return undefined
  return { axis: 0, angle: ((phase % 8) / 8) * TAU }
}

// ---------------- the office chair ----------------

/**
 * Where a foot is through a push, at crank angle `a`: planted ahead and pulled back under the seat, then lifted forward
 * again (planted a row up, so the shoe's outline is what meets the road).
 */
export function chairFoot(a: number): Vec {
  const u = ((a % TAU) + TAU) % TAU
  if (u < Math.PI) return [12 - 10 * (u / Math.PI), -2]
  const s = (u - Math.PI) / Math.PI
  return [2 + 10 * s, -2 - 4 * Math.sin(Math.PI * s)]
}

function chair(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const sk = moreSkeleton('chair', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const fabric = K.frame
  const fabricD = K.frameFar
  const chrome = ink(look.bike.trim)
  const castor = ink(look.bike.spokes ?? '#1b1d22')
  // the five-star base side on: three of its legs, a castor turning with the road under each
  t.L([-8, -4], [8, -4], chrome, 2)
  for (const x of [-8, 0, 8]) t.wheel([x, -2], 2, sa, 1, { tire: castor, spoke: castor, hub: chrome })
  // the gas lift: its black sleeve, the chrome piston out of the top
  t.L([0, -5], [0, -9], DARK(), 2)
  t.L([0, -10], [0, -11], chrome, 2)
  // the feet push the road away in turn, in time with the cadence
  const near = chairFoot(a)
  const far = chairFoot(a + Math.PI)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  // the backrest on its stem, then the seat
  t.L([-5, -11], [-8, -16], DARK(), 2)
  t.fill(
    [
      [-11, -15],
      [-7, -15],
      [-8, -27],
      [-12, -26],
    ],
    fabric,
  )
  t.L([-11, -17], [-12, -25], fabricD, 1)
  t.fill(
    [
      [-7, -14],
      [6, -14],
      [6, -12],
      [-7, -11],
    ],
    fabric,
  )
  t.L([-7, -11], [6, -11], fabricD, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  // the near armrest over the thigh, the hand on it
  t.L([1, -12], [1, -16], DARK(), 1)
  t.L([-2, -17], [4, -17], DARK(), 2)
  t.arm(sk.shoulder, [2, -18])
  return { ...sk, turn: turnOf('chair', key.phase ?? 0) }
}

// ---------------- the ride-on mower ----------------

function mower(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const sk = moreSkeleton('mower', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const green = K.frame
  const greenD = K.frameFar
  const yellow = ink(look.bike.trim)
  const REAR: Vec = [-10, -6]
  const FRONT: Vec = [11, -4]
  // fat lawn tyres on yellow wheels, a big one behind and a little one in front
  t.wheel(REAR, 6, sa, 2, { wall: yellow, hub: yellow })
  t.wheel(FRONT, 4, sa, 2, { wall: yellow, hub: yellow })
  // the cutting deck slung low between them, its chute out of the near side (the clippings fly from there)
  t.fill(
    [
      [-4, -6],
      [8, -6],
      [9, -3],
      [-4, -3],
    ],
    mix(greenD, DARK(), 0.35),
  )
  t.fill(
    [
      [3, -4],
      [7, -4],
      [8, -2],
      [4, -2],
    ],
    DARK(),
  )
  // pedals in the footwell, on a crank under the steering column
  const BB: Vec = [4, -9]
  const [near, far] = t.pedals(BB, 3, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  t.L(BB, far, K.frameFar, 1)
  // the high-backed seat on its post, yellow piping round the cushion; the fender round the back wheel
  t.L([-9, -12], [-9, -8], DARK(), 2)
  t.fill(
    [
      [-15, -14],
      [-12, -14],
      [-13, -25],
      [-16, -24],
    ],
    DARK(),
  )
  t.fill(
    [
      [-14, -15],
      [-4, -15],
      [-4, -13],
      [-14, -13],
    ],
    DARK(),
  )
  t.L([-14, -15], [-4, -15], yellow, 1)
  const fender: Vec[] = []
  for (let s = -2.9; s <= -0.25; s += 0.3) fender.push([REAR[0] + Math.cos(s) * 8, REAR[1] + Math.sin(s) * 8])
  t.path(fender, green, 2)
  // the floor under the feet, and the hood over the engine with its stripe and grille
  t.L([-6, -8], [2, -8], DARK(), 2)
  t.fill(
    [
      [4, -8],
      [15, -8],
      [16, -10],
      [14, -14],
      [7, -15],
      [4, -13],
    ],
    green,
  )
  t.L([6, -11], [14, -11], yellow, 1)
  for (const y of [-9, -11, -13]) t.D([15, y], DARK())
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near, 1)
  // the steering column up out of the hood, the wheel side on, both hands on it
  t.L([7, -14], [3, -19], DARK(), 1)
  t.L([0, -18], [5, -21], DARK(), 2)
  t.arm(sk.shoulder, [3, -20])
  return sk
}

// ---------------- the horse ----------------

/** The horse's shape, rider space, before it rises with the gallop: a pony's, so its rider's helmet stays under CAST_REACH. */
const HORSE = { fore: [8, -12] as Vec, hind: [-11, -12] as Vec, l1: 6.5, l2: 6.5, reach: 4, lift: 4 }

function horse(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const f = key.frame % PEDAL_FRAMES
  const r = gallopRise(f)
  const up = (p: Vec): Vec => [p[0], p[1] - r]
  const ups = (ps: readonly Vec[]): Vec[] => ps.map(up)
  const sk = moreSkeleton('horse', false, f)!
  const coat = K.frame
  const coatD = K.frameFar
  const mane = ink(look.bike.trim)
  const cloth = ink(look.bike.spokes ?? '#1f6f8b')
  const hoof = ink('#2a2420')
  const blaze = ink('#f4f1e6')
  // the mane and tail stream back in the wind of riding (the phase: 0 hanging, 1 to 4 streaming, a flutter each)
  const ph = key.phase ?? 0
  const wave = (i: number): number => (ph ? FLUTTER[(ph - 1 + i) % 4]! : 0)
  const fore = up(HORSE.fore)
  const hind = up(HORSE.hind)
  const leg = (joint: Vec, lands: number, back: boolean, col: Pixel) => mountLeg(t, joint, lands, f, { l1: HORSE.l1, l2: HORSE.l2, reach: HORSE.reach, lift: HORSE.lift, back, col, hoof, th: [3, 2] })
  // the far legs, in shade
  leg(fore, landsOn('farFore'), false, coatD)
  leg(hind, landsOn('farHind'), true, coatD)
  // the tail
  const root = up([-15, -19])
  if (ph) t.path([root, up([-20, -18 + wave(1)]), up([-24, -15 + wave(2)])], mane, 2)
  else t.path([root, up([-17, -15]), up([-18, -9])], mane, 2)
  // the rider's far leg, behind the horse: only the knee shows over its back
  const stirrup = up([1, -11])
  t.leg(sk.hip, [stirrup[0] + 1, stirrup[1]], true)
  // the body: rump, barrel and chest, a shade along the belly
  t.fill(ell(up([-1, -15]), 11.5, 5), coat)
  t.fill(ell(up([8, -16]), 4.5, 5.5), coat)
  t.fill(ell(up([-10, -16]), 5.5, 5.5), coat)
  t.L(up([-9, -11]), up([7, -11]), coatD, 1)
  // the neck up to the poll, the head down to the muzzle, an ear, the blaze, an eye and a nostril
  t.fill(
    ups([
      [4, -20],
      [12, -31],
      [15, -30],
      [16, -26],
      [12, -17],
    ]),
    coat,
  )
  t.fill(
    ups([
      [12, -31],
      [16, -31],
      [22, -25],
      [22, -22],
      [18, -21],
      [15, -24],
      [14, -28],
    ]),
    coat,
  )
  t.fill(
    ups([
      [12, -31],
      [13, -34],
      [15, -31],
    ]),
    coatD,
  )
  t.L(up([16, -30]), up([21, -24]), blaze, 1)
  t.D(up([16, -28]), NIGHT())
  t.D(up([21, -23]), coatD)
  // the mane along the crest, from the poll down to the withers
  for (let i = 0; i < 5; i++) {
    const b = up([12 - i * 1.75, -31 + i * 2.5])
    t.L(b, ph ? [b[0] - 5, b[1] + 1 + wave(i)] : [b[0] - 2, b[1] + 4], mane, 2)
  }
  t.L(up([12, -31]), up([14, -29]), mane, 1)
  // the saddle cloth, the saddle with its cantle, the girth; the bridle and its bit
  t.fill(
    ups([
      [-8, -20],
      [4, -20],
      [3, -15],
      [-7, -15],
    ]),
    cloth,
  )
  t.fill(
    ups([
      [-7, -22],
      [3, -22],
      [2, -20],
      [-6, -20],
    ]),
    LEATHER(),
  )
  t.L(up([-7, -24]), up([-6, -22]), LEATHER(), 1)
  t.L(up([-1, -15]), up([-1, -11]), LEATHER(), 1)
  t.L(up([15, -30]), up([19, -23]), LEATHER(), 1)
  t.D(up([20, -23]), STEEL())
  // the near legs, over the body
  leg(fore, landsOn('nearFore'), false, coat)
  leg(hind, landsOn('nearHind'), true, coat)
  // the rider: the near leg down the horse's side to the stirrup, the hands on the reins over the withers
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.L(up([-1, -20]), stirrup, LEATHER(), 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, stirrup, false)
  t.L([stirrup[0] - 1, stirrup[1] + 1], [stirrup[0] + 3, stirrup[1] + 1], STEEL(), 1)
  Wd.tunic(t.pen, look.pants, sk.hip)
  const hand = up([9, -26])
  t.L(hand, up([20, -23]), LEATHER(), 1)
  t.arm(sk.shoulder, hand)
  return sk
}

// ---------------- the war hog ----------------

/** The war hog's shape, rider space, before it rises with the gallop: a wild boar's, scaled up, on short thick legs. */
const HOG = { fore: [9, -10] as Vec, hind: [-12, -10] as Vec, l1: 5.5, l2: 5.5, reach: 3, lift: 3 }
/** Its body's ellipses (centre, radii): the rump, the barrel and the shoulders' hump. */
const HOG_BODY: readonly (readonly [number, number, number, number])[] = [
  [-12, -14, 7.5, 6],
  [-2, -14, 12.5, 6.5],
  [8, -16, 8, 7.5],
]
/** The top of the hog's back at x, rider space, for the bristles. */
function hogTop(x: number): number {
  let top = 0
  for (const [cx, cy, rx, ry] of HOG_BODY) {
    const u = (x - cx) / rx
    if (Math.abs(u) < 1) top = Math.min(top, cy - ry * Math.sqrt(1 - u * u))
  }
  return top
}

function warhog(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const f = key.frame % PEDAL_FRAMES
  const r = gallopRise(f)
  const up = (p: Vec): Vec => [p[0], p[1] - r]
  const ups = (ps: readonly Vec[]): Vec[] => ps.map(up)
  const sk = moreSkeleton('warhog', false, f)!
  // brown, never pink: a wild boar's hide
  const hide = K.frame
  const hideD = K.frameFar
  const belly = mix(hide, ink('#d9c7a0'), 0.25)
  const bristle = ink('#2e2018')
  const snout = ink('#3e302a')
  const hoof = ink('#211812')
  const tusk = ink('#f2ecd8')
  const banner = ink(look.bike.trim)
  const gold = ink('#f2c230')
  const steel = ink(look.bike.spokes ?? '#9aa3ad')
  const steelHi = mix(steel, ink('#ffffff'), 0.45)
  const steelD = mix(steel, NIGHT(), 0.35)
  const ph = key.phase ?? 0
  const wave = (i: number): number => (ph ? FLUTTER[(ph - 1 + i) % 4]! : 0)
  const fore = up(HOG.fore)
  const hind = up(HOG.hind)
  const leg = (joint: Vec, lands: number, back: boolean, col: Pixel) => mountLeg(t, joint, lands, f, { l1: HOG.l1, l2: HOG.l2, reach: HOG.reach, lift: HOG.lift, back, col, hoof, th: [4, 3] })
  leg(fore, landsOn('farFore'), false, hideD)
  leg(hind, landsOn('farHind'), true, hideD)
  // the banner on its pole behind the saddle: hanging at a stop, flying in the wind of riding
  const top = up([-11, -42])
  t.L(up([-8, -22]), top, ink('#7a5230'), 1)
  t.D([top[0], top[1] - 1], gold)
  if (ph) {
    t.fill([top, up([-19, -41 + wave(0)]), up([-16, -38 + wave(1)]), up([-19, -35 + wave(2)]), up([-11, -36])], banner)
    t.L(up([-12, -39]), up([-16, -39 + wave(1)]), gold, 1)
  } else t.fill([top, up([-14, -34]), up([-12, -35]), up([-11, -36])], banner)
  // the curly tail, then the far stirrup leg of the rider, behind the hog
  t.path(ups([[-19, -16], [-21, -18], [-22, -16], [-21, -15]]), hideD, 1)
  const stirrup = up([-1, -11])
  t.leg(sk.hip, [stirrup[0] + 1, stirrup[1]], true)
  // the body: rump, barrel and the shoulders' hump, paler underneath
  for (const [cx, cy, rx, ry] of HOG_BODY) t.fill(ell(up([cx, cy]), rx, ry), hide)
  t.L(up([-13, -9]), up([9, -9]), belly, 2)
  // the head: a heavy wedge to a flat snout, a cheek where it meets the hump, a little eye, an ear laid back
  t.fill(
    ups([
      [12, -21],
      [18, -18],
      [25, -13],
      [27, -12],
      [27, -8],
      [23, -7],
      [16, -6],
      [12, -9],
    ]),
    hide,
  )
  t.L(up([13, -9]), up([15, -18]), hideD, 1)
  t.L(up([27, -12]), up([27, -9]), snout, 2)
  t.D(up([28, -10]), NIGHT())
  t.fill(
    ups([
      [11, -22],
      [12, -26],
      [15, -22],
    ]),
    hideD,
  )
  t.D(up([18, -15]), NIGHT())
  // bristles down the spine, a mane over the shoulders
  for (let x = 13; x >= -18; x -= 3) {
    const y = hogTop(x)
    t.L(up([x, y + 1]), up([x - 2, y - 2]), bristle, 1)
  }
  // the armour: a plate over the flank with its rivets, a collar where the head meets the hump, a chanfron down the face
  // with a spike
  t.fill(
    ups([
      [-8, -17],
      [4, -18],
      [5, -11],
      [-7, -10],
    ]),
    steel,
  )
  t.L(up([-7, -17]), up([4, -18]), steelHi, 1)
  t.L(up([-7, -10]), up([5, -11]), steelD, 1)
  for (const p of [up([-6, -15]), up([3, -16]), up([3, -12]), up([-5, -11])]) t.D(p, steelD)
  t.L(up([12, -21]), up([13, -8]), steel, 2)
  t.L(up([12, -21]), up([12, -14]), steelHi, 1)
  t.fill(
    ups([
      [15, -19],
      [19, -17],
      [23, -13],
      [22, -12],
      [17, -15],
      [15, -17],
    ]),
    steel,
  )
  t.L(up([17, -18]), up([17, -21]), steelHi, 1)
  // the saddle on a red cloth edged in gold
  t.fill(
    ups([
      [-9, -21],
      [3, -22],
      [2, -16],
      [-8, -15],
    ]),
    banner,
  )
  t.L(up([-8, -15]), up([2, -16]), gold, 1)
  t.fill(
    ups([
      [-8, -23],
      [2, -23],
      [1, -21],
      [-7, -21],
    ]),
    LEATHER(),
  )
  t.L(up([-8, -25]), up([-7, -23]), LEATHER(), 1)
  // the tusk, up out of the jaw
  t.L(up([23, -8]), up([24, -11]), tusk, 1)
  t.D(up([25, -12]), tusk)
  leg(fore, landsOn('nearFore'), false, hide)
  leg(hind, landsOn('nearHind'), true, hide)
  // the rider astride, a foot in the stirrup on the hog's flank, the reins down to its jaw
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.L(up([-2, -20]), stirrup, LEATHER(), 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, stirrup, false)
  t.L([stirrup[0] - 1, stirrup[1] + 1], [stirrup[0] + 3, stirrup[1] + 1], STEEL(), 1)
  Wd.tunic(t.pen, look.pants, sk.hip)
  const hand = up([7, -26])
  t.L(hand, up([21, -9]), LEATHER(), 1)
  t.arm(sk.shoulder, hand)
  return sk
}

// ---------------- the hoverboard ----------------

function hover(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const sk = moreSkeleton('hover', false, key.frame)!
  const a = crankAngle(key)
  const deck = K.frame
  const glow = ink(look.bike.trim)
  const post = ink(look.bike.spokes ?? '#2a2f3c')
  // the legs pump round a crank that isn't there, clear of the deck
  const BB: Vec = [0, -12]
  const [near, far] = t.pedals(BB, 3, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  // the seat post and the T-bar up off the deck
  t.L([-4, -7], [-6, -23], post, 1)
  t.saddle([-6, -24], 5, post)
  t.L([9, -7], [11, -25], post, 1)
  t.L([10, -25], [13, -25], post, 2)
  // the deck, its nose and tail kicked up a little, a shine along its top and the glow strip along its underside
  t.fill(
    [
      [-16, -7],
      [-13, -8],
      [12, -8],
      [15, -7],
      [13, -6],
      [-14, -6],
    ],
    deck,
  )
  t.L([-12, -8], [11, -8], mix(deck, ink('#ffffff'), 0.45), 1)
  t.L([-12, -5], [10, -5], glow, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  t.arm(sk.shoulder, [12, -25])
  return sk
}

// ---------------- the rocket bike: a road bike with a rocket on a rack over the back wheel ----------------

function fillPen(pen: Wd.Pen, pts: readonly Vec[], col: Pixel): void {
  const ys = pts.map((p) => p[1])
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const xs: number[] = []
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]!
      const [x1, y1] = pts[(i + 1) % pts.length]!
      if ((y0 <= y && y < y1) || (y1 <= y && y < y0)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0))
    }
    xs.sort((p, q) => p - q)
    for (let i = 0; i + 1 < xs.length; i += 2) pen.L([xs[i]!, y], [xs[i + 1]!, y], col, 1)
  }
}

/** Where the rocket's nozzle is, rider space: the flame and the smoke come out of it (extras/bikes.ts). */
export const ROCKET_NOZZLE: Vec = [-22, -17]

/** The rocket on the road bike: a white body on struts over the back wheel, a red nose under the saddle, fins and a nozzle. */
export function rocketPack(pen: Wd.Pen, b: BikeLook): void {
  const white = ink(b.trim)
  const whiteD = mix(white, NIGHT(), 0.22)
  const red = ink(b.colour)
  const redD = mix(red, NIGHT(), 0.3)
  // the rack's struts down to the back axle and the seat stays
  pen.L([-15, -15], [-12, -8], STEEL(), 1)
  pen.L([-8, -15], [-8, -12], STEEL(), 1)
  fillPen(
    pen,
    [
      [-19, -18],
      [-6, -18],
      [-6, -15],
      [-19, -15],
    ],
    white,
  )
  pen.L([-19, -15], [-6, -15], whiteD, 1)
  pen.L([-12, -18], [-12, -16], red, 1)
  fillPen(
    pen,
    [
      [-6, -18],
      [-2, -16.5],
      [-6, -15],
    ],
    red,
  )
  fillPen(
    pen,
    [
      [-19, -18],
      [-23, -21],
      [-16, -18],
    ],
    red,
  )
  fillPen(
    pen,
    [
      [-19, -15],
      [-23, -12],
      [-16, -15],
    ],
    redD,
  )
  fillPen(
    pen,
    [
      [-20, -18],
      [-22, -19],
      [-22, -14],
      [-20, -15],
    ],
    DARK(),
  )
}

// ---------------- the bathtub on wheels ----------------

/** A rubber duck, seen side on facing down the road: yellow, an orange beak, a black eye. */
const DUCK = ['..yy.', '.yyko', 'yyyy.', '.yyy.']
const DUCK_PAL = { y: '#ffd23a', k: '#1b1d22', o: '#ec7a1c' }

function tub(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const sk = moreSkeleton('tub', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const enamel = K.frame
  const enamelD = mix(enamel, ink('#8a94a8'), 0.45)
  const gold = ink(look.bike.trim)
  const chrome = ink(look.bike.spokes ?? '#c9ccd1')
  const foam = ink('#ffffff')
  const foamD = ink('#cfe6f7')
  // little wheels under the claw feet
  for (const x of [-11, 6]) t.wheel([x, -4], 4, sa, 2, { spoke: chrome })
  // the crank on a bracket off the front end of the tub, the legs up over the rim to it
  const BB: Vec = [13, -19]
  const [near, far] = t.pedals(BB, 3, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  t.L(BB, far, K.frameFar, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  // the tub's near side over the rider's middle, shaded under its belly; claw feet in gold down to the axles
  t.fill(
    [
      [-17, -17],
      [10, -17],
      [9, -13],
      [6, -10],
      [2, -9],
      [-11, -9],
      [-15, -11],
      [-17, -14],
    ],
    enamel,
  )
  t.fill(
    [
      [-16, -12],
      [8, -12],
      [6, -10],
      [2, -9],
      [-11, -9],
      [-15, -11],
    ],
    enamelD,
  )
  for (const x of [-11, 6]) {
    t.L([x, -9], [x, -5], gold, 2)
    t.D([x - 1, -9], gold)
    t.D([x + 2, -9], gold)
  }
  t.L([9, -15], BB, chrome, 2)
  // the rolled rim, and the foam heaped up over it round the rider
  t.L([-18, -18], [11, -18], enamel, 2)
  t.L([-17, -16], [10, -16], enamelD, 1)
  for (let i = 0; i < 9; i++) {
    const x = -15 + i * 3
    const y = -19 - (i % 2)
    const [X, Y] = c.P(x, y)
    c.body.disc(X, Y, i % 3 === 1 ? 2.2 : 1.8, foam)
    c.body.dot(X + 1, Y + 1, foamD)
  }
  crankFront(t, c, BB, near, 1)
  // the duck on the rim at the back
  t.art(DUCK, DUCK_PAL, [-14, -19], 2, 3)
  t.arm(sk.shoulder, [7, -19])
  return sk
}

// ---------------- the rickshaw, with Sir Loin in the back ----------------

/** Sir Loin's wave, from his shoulder: his far arm out behind him and up against the hood, the hand going to and fro. */
const WAVE_HANDS: readonly Vec[] = [
  [-10, -9],
  [-9, -10],
  [-7, -10],
  [-9, -10],
]
/** Where his elbow and waving hand are from his shoulder on a step of the wave (1 to 4), or null with the arm resting. */
export function sirLoinWave(phase: number): { elbow: Vec; hand: Vec } | null {
  if (!phase) return null
  return { elbow: [-7, -2], hand: WAVE_HANDS[(phase - 1) % 4]! }
}

function rickshaw(c: ShopSpriteCtx): Skeleton {
  const t = tools(c)
  const { key, K, look } = c
  const sk = moreSkeleton('rickshaw', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const body = K.frame
  const bodyD = K.frameFar
  const hood = ink(look.bike.trim)
  const hoodD = mix(hood, NIGHT(), 0.4)
  const FRONT: Vec = [19, -7]
  const REAR: Vec = [-12, -7]
  for (const w of [REAR, FRONT]) t.wheel(w, 7, sa, 2)
  const BB: Vec = [10, -7]
  const [near, far] = t.pedals(BB, 4, a)
  // a cape flies back behind the puller, never over Sir Loin
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  // the hood folded right back behind the bench: its bow curling over at the top, a rib down it
  t.fill(
    [
      [-24, -18],
      [-24, -27],
      [-22, -31],
      [-18, -32],
      [-18, -30],
      [-21, -27],
      [-21, -18],
    ],
    hood,
  )
  t.L([-23, -19], [-23, -27], hoodD, 1)
  // the chassis back from the bottom bracket to the cab, the chain to its axle
  t.L([-21, -10], [1, -10], bodyD, 2)
  t.L(BB, [1, -10], K.frame, 2)
  t.L(BB, REAR, DARK(), 1)
  // Sir Loin (his own sprite's colours and head: sprites.ts), sat on the bench, his far arm waving up behind his head
  const HK = hogKit()
  const hip: Vec = [-13, -15]
  const shoulder: Vec = [-11, -24]
  const wave = sirLoinWave(key.phase ?? 0)
  if (wave) {
    const e: Vec = [shoulder[0] + wave.elbow[0], shoulder[1] + wave.elbow[1]]
    const h: Vec = [shoulder[0] + wave.hand[0], shoulder[1] + wave.hand[1]]
    t.L(shoulder, e, HK.jerseyShade, 2)
    t.L(e, h, HK.skinFar, 2)
  } else {
    t.L(shoulder, [-8, -20], HK.jerseyShade, 2)
    t.L([-8, -20], [-5, -19], HK.skinFar, 2)
  }
  t.L(hip, shoulder, HK.jersey, 4)
  t.L([hip[0] + 1, hip[1] + 2], [shoulder[0] + 1, shoulder[1] + 2], HK.jerseyShade, 1)
  const [hx, hy] = c.P(-8, -29)
  const X = Math.round(hx)
  const Y = Math.round(hy)
  hogHead(c.body, X, Y, HK)
  // the cab's box over his middle, a trim line along it; his trotters on the footboard
  t.fill(
    [
      [-21, -18],
      [-3, -18],
      [-3, -10],
      [-21, -10],
    ],
    body,
  )
  t.L([-20, -17], [-4, -17], mix(body, ink('#ffffff'), 0.35), 1)
  t.L([-20, -12], [-4, -12], bodyD, 1)
  t.L([-3, -16], [-1, -11], HK.jersey, 2)
  t.L([-2, -10], [1, -10], HK.shoe, 2)
  // his near arm along the cab's side
  t.L(shoulder, [-9, -20], HK.jersey, 2)
  t.L([-9, -20], [-5, -19], HK.skin, 2)
  // the puller's bike: seat tube, top tube, the head tube and fork, the saddle, the bars swept back
  const seatTop: Vec = [6, -20]
  const headTop: Vec = [16, -20]
  const headBot: Vec = [17, -15]
  t.leg(sk.hip, far, true)
  t.L(BB, far, K.frameFar, 1)
  t.L(BB, seatTop, K.frame)
  t.L(seatTop, headTop, K.frame)
  t.L(BB, headBot, K.frame)
  t.L(headTop, headBot, K.frame)
  t.L(headBot, FRONT, K.frame)
  t.saddle([5, -21], 5)
  t.L(headTop, [16, -24], K.frameFar, 1)
  t.L([16, -24], [14, -24], K.frameFar, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near)
  t.arm(sk.shoulder, [14, -24])
  return { ...sk, details: (b) => hogFace(b, X, Y) }
}

/** The second shelf's bikes that draw their own frame (the rocket bike is a road bike, drawn as one, with its rocket). */
export function moreShopSprites(): Partial<Record<BikeLook['frame'], ShopSprite>> {
  return { chair, mower, horse, hover, tub, rickshaw, warhog }
}

/**
 * The wheels the wheels extras ring on them (rider space, radius px): only real wheels 4 px across or more, so none on
 * the chair's castors, and none on the horse, the war hog or the hoverboard; the rocket bike's are the road bike's.
 */
export function moreWheelSpots(): Partial<Record<BikeLook['frame'], readonly { at: Vec; r: number }[]>> {
  return {
    chair: [],
    mower: [
      { at: [-10, -6], r: 6 },
      { at: [11, -4], r: 4 },
    ],
    horse: [],
    hover: [],
    tub: [
      { at: [-11, -4], r: 4 },
      { at: [6, -4], r: 4 },
    ],
    rickshaw: [
      { at: [-12, -7], r: 7 },
      { at: [19, -7], r: 7 },
    ],
    warhog: [],
  }
}

/** Where their lamps are (none out front on the chair, the horse or the war hog); the rocket bike's back one is on its fin. */
export function moreShopLamps(): Partial<Record<BikeLook['frame'], { front: Vec | null; rear: Vec }>> {
  return {
    chair: { front: null, rear: [-10, -21] },
    mower: { front: [16, -11], rear: [-15, -18] },
    horse: { front: null, rear: [-7, -23] },
    hover: { front: [15, -7], rear: [-16, -7] },
    rocket: { front: [12, -19], rear: [-21, -20] },
    tub: { front: [11, -19], rear: [-18, -19] },
    rickshaw: { front: [17, -23], rear: [-24, -19] },
    warhog: { front: null, rear: [-8, -24] },
  }
}
