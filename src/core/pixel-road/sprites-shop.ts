// The Hogbucks shop's bikes in pixels (core/hogbucks/shop.ts; how each is
// ridden is wardrobe/bike-kinds.ts). Each draws its own frame and wheels and
// seats the rider on it, from a skeleton of its own: perched over a
// penny-farthing's big wheel, knees up on a BMX, lying back on a recumbent,
// sat in a trolley. sprites.ts draws the head and helmet where the skeleton
// says, and paints a costume over the torso it was given.
//
// Rider space as in sprites.ts: x forward, y up the screen negative, the road
// contact at 0, everything through `P`, which tilts it with the road. What
// moves with time rather than the pedals (the basket's bounce, the flag, the
// unicycle's arms, the trolley's shimmy, the Big Wheel's blur) comes in as
// the sprite's `phase` (extras/bikes.ts works it out from the ride).
import { petRides, riderOf, type BikeLook, type Look } from '../wardrobe'
import { hex, mix, type Pixel } from './color'
import { RIDING_PET_PICTURES } from './extras/world'
import { PET_HAT_ART, petHeadIn } from './extras/pet-acts'
import { BRAND } from './palettes'
import { Canvas, PART, type Kit } from './sprite-parts'
import { PEDAL_FRAMES, SPOKE_FRAMES, solveKnee, type SpriteKey } from './sprites'
import * as Wd from './sprites-wardrobe'
import { ROAD_WHEELS, type WheelSpot } from './extras/rider'
import { moreShopLamps, moreShopSprites, moreSkeleton, moreWheelSpots, turnOf } from './sprites-shop-more'

type Vec = readonly [number, number]

export interface ShopSpriteCtx {
  key: SpriteKey
  look: Look
  K: Kit
  P: (x: number, y: number) => Vec
  body: Canvas
  wheels: Canvas
}

/** Where the rider's hips, shoulders and head are on a shop bike this frame (the head is where the helmet goes). */
export interface Skeleton {
  hip: Vec
  shoulder: Vec
  head: Vec
  /** Drawn after the outline, so it stays crisp (Sir Loin's face in the rickshaw). */
  details?: (body: Canvas) => void
  /** The whole sprite turned round a vertical line at `axis` (rider x) by `angle` radians (the office chair's spin). */
  turn?: { axis: number; angle: number }
}

export type ShopSprite = (c: ShopSpriteCtx) => Skeleton

const NIGHT = hex(BRAND.night)
const STEEL = hex('#c9ccd1')
const DARK = hex('#2a2f3c')
const LEATHER = hex('#5a3a1e')
const BREAD = hex('#d9a44a')
const CRUST = hex('#a8702e')
const WICKER = hex('#b98a4e')
const WICKER_D = hex('#8a6236')

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]]
const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const crankAngle = (k: SpriteKey): number => (k.frame / PEDAL_FRAMES) * Math.PI * 2
const spokeAngle = (k: SpriteKey): number => (k.spoke / SPOKE_FRAMES) * (Math.PI / 2)
const round = (p: Vec): Vec => [Math.round(p[0]), Math.round(p[1])]

/** The tandem's captain sits this far forward of the road bike's rider (the stoker's seat is behind them). */
const TANDEM_DX = 5

/** Where the rider is on each shop bike: seated (and standing, on the bikes that can), on pedal frame `frame`. */
export function shopSkeleton(frame: BikeLook['frame'], standing: boolean, pedal: number): Skeleton | null {
  switch (frame) {
    case 'penny': {
      // perched high over the big wheel's hub, bobbing on the strokes, the head kept low enough that the crested helm's
      // plume stays under CAST_REACH (layout.test.ts tries every helmet on every bike)
      const bob = pedal % 4 < 2 ? -1 : 0
      return { hip: [-1, -25 + bob], shoulder: [5, -35 + bob], head: [8, -38 + bob] }
    }
    case 'tandem':
      // the captain, a road bike's rider up front
      return standing
        ? { hip: [TANDEM_DX, -26], shoulder: [TANDEM_DX + 8, -31], head: [TANDEM_DX + 12, -34] }
        : { hip: [TANDEM_DX - 5, -23], shoulder: [TANDEM_DX + 5, -31], head: [TANDEM_DX + 9, -34] }
    case 'bmx':
      // low over a tiny bike, knees up; standing, right up over the pedals
      return standing ? { hip: [0, -22], shoulder: [8, -28], head: [12, -31] } : { hip: [-5, -17], shoulder: [3, -25], head: [7, -28] }
    case 'cruiser':
      // sat up straight
      return { hip: [-6, -21], shoulder: [-3, -33], head: [0, -36] }
    case 'recumbent':
      // lying back on the seat, head up to see the road
      return { hip: [-4, -10], shoulder: [-11, -20], head: [-9, -24] }
    case 'unicycle':
      return { hip: [0, -24], shoulder: [2, -36], head: [4, -40] }
    case 'cart':
      // sat in the trolley's basket, back against its back
      return { hip: [-7, -12], shoulder: [-7, -24], head: [-5, -28] }
    case 'bigwheel':
      // sat low in the trike's bucket seat, leaning back
      return { hip: [-5, -9], shoulder: [-4, -21], head: [-1, -25] }
    default:
      // the second shelf (sprites-shop-more.ts): the office chair, the mower, the horse and the rest
      return moreSkeleton(frame, standing, pedal)
  }
}

/** An elbow for an arm from `s` to `h`, bent down and back where the hand is nearer than a straight arm. */
function elbowFor(s: Vec, h: Vec, l1 = 6, l2 = 6.5): Vec {
  const dx = h[0] - s[0]
  const dy = h[1] - s[1]
  const d = Math.hypot(dx, dy)
  if (d >= l1 + l2 - 0.01) return lerp(s, h, l1 / (l1 + l2))
  const th = Math.atan2(dy, dx)
  const al = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
  return [s[0] + Math.cos(th + al) * l1, s[1] + Math.sin(th + al) * l1]
}

/** What every shop bike draws with. */
export function tools(c: ShopSpriteCtx) {
  const { body, wheels, P, K, look } = c
  const L = (a: Vec, b: Vec, col: Pixel, th = 2): void => {
    const A = P(a[0], a[1])
    const B = P(b[0], b[1])
    body.line(A[0], A[1], B[0], B[1], col, th)
  }
  const D = (p: Vec, col: Pixel): void => {
    const [X, Y] = P(p[0], p[1])
    body.dot(X, Y, col)
  }
  const pen: Wd.Pen = { body, P, L }
  const path = (pts: readonly Vec[], col: Pixel, th = 2): void => {
    for (let i = 1; i < pts.length; i++) L(pts[i - 1]!, pts[i]!, col, th)
  }
  /** A polygon, filled row by row in the rider's space. */
  const fill = (pts: readonly Vec[], col: Pixel): void => {
    const ys = pts.map((p) => p[1])
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const xs: number[] = []
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i]!
        const [x1, y1] = pts[(i + 1) % pts.length]!
        if ((y0 <= y && y < y1) || (y1 <= y && y < y0)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0))
      }
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2) L([xs[i]!, y], [xs[i + 1]!, y], col, 2)
    }
  }
  /** A wheel on the wheels' canvas: a tyre two pixels thick (one on the small ones), `n` spokes across, a hub. */
  const wheel = (at: Vec, r: number, a: number, n: number, opts: { tire?: Pixel; spoke?: Pixel; hub?: Pixel; wall?: Pixel } = {}): void => {
    const [cx, cy] = P(at[0], at[1])
    const tire = opts.tire ?? K.tire
    wheels.circle(cx, cy, r, tire, PART.wheel)
    if (r >= 5) wheels.circle(cx, cy, r - 1, tire, PART.wheel)
    if (opts.wall) wheels.circle(cx, cy, r - 2, opts.wall, PART.wheel)
    const reach = r - (r >= 5 ? 1.5 : 0.8) - (opts.wall ? 1 : 0)
    for (let i = 0; i < n; i++) {
      const s = a + (i * Math.PI) / n
      const dx = Math.cos(s) * reach
      const dy = Math.sin(s) * reach
      wheels.line(cx - dx, cy - dy, cx + dx, cy + dy, opts.spoke ?? K.spoke, 1, PART.wheel)
    }
    wheels.dot(cx, cy, opts.hub ?? K.hub, PART.wheel)
  }
  /** The pedals round `bb`, `r` long, at crank angle `a`: the near one, then the far one half a turn on. */
  const pedals = (bb: Vec, r: number, a: number): [Vec, Vec] => [
    [bb[0] + Math.cos(a) * r, bb[1] + Math.sin(a) * r],
    [bb[0] + Math.cos(a + Math.PI) * r, bb[1] + Math.sin(a + Math.PI) * r],
  ]
  const rider = riderOf(look.jersey)
  const leg = (hip: Vec, pedal: Vec, far: boolean, foot?: Vec): void => Wd.leg(pen, look.pants, K, { hip, knee: solveKnee(hip, pedal, 10, 10), pedal, far, foot, rider })
  /** The torso on a canvas of its own, as sprites.ts draws it, so the jersey's pattern reaches only its pixels. */
  const torso = (hip: Vec, shoulder: Vec, scratch: Canvas): void => {
    const T = (a: Vec, b: Vec, col: Pixel, th: number) => {
      const A = P(a[0], a[1])
      const B = P(b[0], b[1])
      scratch.line(A[0], A[1], B[0], B[1], col, th)
    }
    T(hip, shoulder, K.jersey, 4)
    T([hip[0] + 1, hip[1] + 2], [shoulder[0] + 1, shoulder[1] + 2], K.jerseyShade, 1)
    Wd.jerseyPattern({ ...pen, body: scratch }, look.jersey, K, hip, shoulder)
    body.paste(scratch)
  }
  const arm = (shoulder: Vec, hand: Vec): void => Wd.arm(pen, look.jersey, K, shoulder, elbowFor(shoulder, hand), hand)
  /** The far arm, behind the body, in the shade of the sleeve (a costume's own) and the skin. */
  const farArm = (shoulder: Vec, elbow: Vec, hand: Vec): void => Wd.farArm(pen, look.jersey, K, shoulder, elbow, hand)
  /** A saddle, `w` across, its top at `at`'s row. */
  const saddle = (at: Vec, w: number, col: Pixel = DARK): void => L([at[0] - w / 2, at[1]], [at[0] + w / 2, at[1]], col, 2)
  /** Pixel art (a pet's picture) with its anchor at `at`, square to the screen like the head; rows below `clipY` (rider space) left out. */
  const art = (rows: readonly string[], pal: Readonly<Record<string, string>>, at: Vec, ax: number, ay: number, clipY = Infinity): void => {
    const [X, Y] = P(at[0], at[1])
    for (let j = 0; j < rows.length; j++) {
      if (at[1] + (j - ay) > clipY) continue
      const row = rows[j]!
      for (let i = 0; i < row.length; i++) {
        const col = pal[row[i]!]
        if (col === undefined) continue
        body.dot(Math.round(X) + i - ax, Math.round(Y) + j - ay, hex(col))
      }
    }
  }
  return { L, D, pen, path, fill, wheel, pedals, leg, torso, arm, farArm, saddle, art }
}

/** The near crank arm and the chainring round the bottom bracket, over the near leg, as sprites.ts draws them. */
export function crankFront(t: ReturnType<typeof tools>, c: ShopSpriteCtx, bb: Vec, near: Vec, ring = 2): void {
  const [X, Y] = c.P(bb[0], bb[1])
  if (ring > 0) c.body.circle(X, Y, ring, c.K.frameFar)
  t.L(bb, near, c.K.hub, 1)
}

/** A pet riding on the bike, standing on `at` (its feet), facing down the road; only what's above `clipY` shows. */
function ridingPet(t: ReturnType<typeof tools>, look: Look, at: Vec, clipY = Infinity): boolean {
  if (!petRides(look)) return false
  const pic = RIDING_PET_PICTURES[look.pet.kind]
  if (!pic) return false
  t.art(pic.rows, pic.pal, at, pic.ax, pic.ay, clipY)
  // a hat from the shop on its head (extras/pet-acts.ts)
  const head = look.pet.hat ? petHeadIn(pic.rows) : null
  if (head && look.pet.hat) {
    const hat = PET_HAT_ART[look.pet.hat]
    t.art(hat.rows, hat.pal, [at[0] + Math.round(head[0] - pic.ax), at[1] + head[1] - pic.ay], Math.floor(hat.rows[0]!.length / 2), hat.rows.length)
  }
  return true
}

const penny: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const sk = shopSkeleton('penny', false, key.frame)!
  const a = crankAngle(key)
  const HUB: Vec = [2, -12]
  const R = 12
  // the big wheel turns with the cranks (once round each stroke: ten spokes, so it reads as turning at eight frames
  // a turn), the tiny one with the road
  t.wheel(HUB, R, a, 5)
  t.wheel([-15, -3], 3, spokeAngle(key), 1)
  const [near, far] = t.pedals(HUB, 3, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  t.L(HUB, far, K.frameFar, 1)
  // the fork up to the head, and the backbone curving down behind the big wheel to the little one
  const head: Vec = [1, -25]
  t.L(HUB, head, K.frame, 2)
  const bone: Vec[] = [head, [-3, -25], [-7, -24], [-11, -20], [-13, -15], [-15, -8], [-15, -3]]
  t.path(bone, K.frame, 2)
  // the nickel catching the light along its top, and up the fork
  const shine = hex(look.bike.trim)
  t.path(bone.slice(0, 5), shine, 1)
  t.L(HUB, head, shine, 1)
  // the mounting step, low on the backbone
  t.L([-14, -11], [-12, -11], STEEL, 1)
  // a leather saddle on the backbone, over the hub; the bars out front, the grips curling back down
  t.saddle([sk.hip[0] - 1, -25], 5, LEATHER)
  t.L(head, [4, -27], K.frameFar, 1)
  t.L([4, -27], [5, -25], K.frameFar, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, HUB, near, 1)
  t.arm(sk.shoulder, [5, -25])
  return sk
}

const tandem: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const st = key.standing
  const sk = shopSkeleton('tandem', st, key.frame)!
  const a = crankAngle(key)
  const dx = TANDEM_DX
  const sa = spokeAngle(key)
  const FRONT: Vec = [11 + dx, -7]
  const REAR: Vec = [-23, -7]
  for (const w of [REAR, FRONT]) t.wheel(w, 7, sa, 2)
  const BB: Vec = [-1 + dx, -6]
  const BB2: Vec = [-14, -6]
  const [near, far] = t.pedals(BB, 4, a)
  // the stoker's cranks, in step with the captain's
  const [near2, far2] = t.pedals(BB2, 4, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  t.L(BB, far, K.frameFar, 1)
  t.L(BB2, far2, K.frameFar, 1)
  t.L(far2, [far2[0] + 3, far2[1]], K.frameFar, 1)
  // the timing chain between the two bottom brackets, on the far side
  t.L([BB2[0], BB2[1] - 2], [BB[0], BB[1] - 2], DARK, 1)
  t.L([BB2[0], BB2[1] + 2], [BB[0], BB[1] + 2], DARK, 1)
  const seatTop: Vec = [-5 + dx, -19]
  const headTop: Vec = [7 + dx, -18]
  const headBot: Vec = [8 + dx, -14]
  const seat2: Vec = [-18, -19]
  // the captain's half, as the road bike's
  t.L(BB, seatTop, K.frame)
  t.L(seatTop, headTop, K.frame)
  t.L(BB, headBot, K.frame)
  t.L(headTop, headBot, K.frame)
  t.L(headBot, FRONT, K.frame)
  // the stoker's: their seat tube, the long top tube and the tube down to the captain's bottom bracket, the stays
  t.L(BB2, seat2, K.frame)
  t.L(seat2, seatTop, K.frame)
  t.L(seat2, BB, K.frame, 1)
  t.L(BB2, BB, K.frame)
  t.L(BB2, REAR, K.frame, 1)
  t.L(seat2, REAR, K.frame, 1)
  // the captain's saddle under them, the stoker's bars off the captain's seat post, the stoker's saddle
  t.L([-8 + dx, -21], [-3 + dx, -21], K.shorts)
  t.L([seatTop[0] - 1, seatTop[1] - 1], [seatTop[0] - 4, seatTop[1] - 2], K.frameFar, 1)
  t.L([seatTop[0] - 4, seatTop[1] - 2], [seatTop[0] - 4, seatTop[1]], K.frameFar, 1)
  t.saddle([seat2[0] - 2, -21], 5)
  t.L(headTop, [9 + dx, -20], K.frameFar, 1)
  t.L([9 + dx, -20], [12 + dx, -20], K.frameFar, 1)
  t.L([12 + dx, -20], [12 + dx, -17], K.frameFar, 1)
  // the pet on the back seat, if it rides
  ridingPet(t, look, [seat2[0] - 1, -22])
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near)
  // the stoker's near crank and pedal, nobody's foot on it
  crankFront(t, c, BB2, near2)
  t.L(near2, [near2[0] + 3, near2[1]], K.frameFar, 1)
  t.arm(sk.shoulder, [11 + dx, -20])
  return sk
}

const bmx: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const st = key.standing
  const sk = shopSkeleton('bmx', st, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const REAR: Vec = [-9, -5]
  const FRONT: Vec = [9, -5]
  for (const w of [REAR, FRONT]) t.wheel(w, 5, sa, 2)
  const BB: Vec = [0, -6]
  const [near, far] = t.pedals(BB, 4, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  t.L(BB, far, K.frameFar, 1)
  const seatTop: Vec = [-4, -13]
  const headTop: Vec = [6, -14]
  const headBot: Vec = [7, -10]
  t.L(BB, seatTop, K.frame)
  t.L(seatTop, headTop, K.frame)
  t.L(BB, headBot, K.frame)
  t.L(headTop, headBot, K.frame)
  t.L(headBot, FRONT, K.frame)
  t.L(BB, REAR, K.frame, 1)
  t.L(seatTop, REAR, K.frame, 1)
  // the pegs on the axles, chrome
  for (const w of [REAR, FRONT]) t.L([w[0] - 1, w[1]], [w[0] + 1, w[1]], STEEL, 2)
  // a low saddle on a short post, the tall riser bars with their crossbar and pads
  t.L(seatTop, [-5, -15], DARK, 1)
  t.saddle([-6, -16], 5)
  t.L(headTop, [6, -20], K.frameFar, 1)
  t.L([6, -20], [8, -21], K.frameFar, 1)
  t.L([5, -17], [7, -17], K.frameFar, 1)
  t.D([6, -15], hex(look.bike.trim))
  t.D([6, -16], hex(look.bike.trim))
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near)
  t.arm(sk.shoulder, [7, -20])
  return sk
}

const cruiser: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const sk = shopSkeleton('cruiser', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const trim = hex(look.bike.trim)
  const REAR: Vec = [-12, -7]
  const FRONT: Vec = [12, -7]
  // fat balloon tyres with cream whitewalls
  for (const w of [REAR, FRONT]) t.wheel(w, 7, sa, 2, { wall: trim })
  const BB: Vec = [-2, -6]
  const [near, far] = t.pedals(BB, 4, a)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.leg(sk.hip, far, true)
  t.L(BB, far, K.frameFar, 1)
  // cream fenders over both wheels
  for (const w of [REAR, FRONT]) {
    const pts: Vec[] = []
    for (let s = -2.9; s <= -0.25; s += 0.35) pts.push([w[0] + Math.cos(s) * 8.5, w[1] + Math.sin(s) * 8.5])
    t.path(pts, trim, 1)
  }
  // the cantilever frame: two swooping tubes from the head down past the bottom bracket and back to the rear axle
  const headTop: Vec = [8, -19]
  const headBot: Vec = [9, -15]
  const seatTop: Vec = [-6, -18]
  t.L(BB, seatTop, K.frame)
  t.L(headTop, headBot, K.frame)
  t.L(headBot, FRONT, K.frame)
  t.path([headTop, [3, -16], [-1, -12], [-5, -10], [-9, -9], REAR], K.frame, 2)
  t.path([headBot, [4, -11], [1, -8], BB], K.frame, 2)
  t.L(BB, REAR, K.frame, 1)
  t.L(seatTop, REAR, K.frame, 1)
  // a wide sprung saddle, the stem up high and the bars swept right back to the grips
  t.saddle([sk.hip[0] - 1, -20], 6, LEATHER)
  t.D([sk.hip[0] - 3, -18], STEEL)
  t.D([sk.hip[0], -18], STEEL)
  t.L(headTop, [8, -24], K.frameFar, 1)
  t.path([[8, -24], [6, -24], [3, -23]], K.frameFar, 1)
  // the basket on the front, its pet or a baguette, bouncing on the bumps (phase is how high, px)
  const lift = -(c.key.phase ?? 0)
  const b0: Vec = [10, -21 + lift]
  t.L(headTop, [10, -20 + lift], K.frameFar, 1)
  if (!ridingPet(t, look, [14, -17 + lift], -19 + lift)) {
    t.L([12, -18 + lift], [17, -27 + lift], BREAD, 2)
    t.D([14, -22 + lift], CRUST)
    t.D([15, -24 + lift], CRUST)
  }
  t.fill([b0, [18, -21 + lift], [17, -15 + lift], [11, -15 + lift]], WICKER)
  for (let x = 11; x <= 17; x += 2) t.L([x, -20 + lift], [x, -16 + lift], WICKER_D, 1)
  t.L([10, -21 + lift], [18, -21 + lift], WICKER_D, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near)
  t.arm(sk.shoulder, [3, -23])
  return sk
}

const recumbent: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const sk = shopSkeleton('recumbent', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const REAR: Vec = [-14, -7]
  const FRONT: Vec = [10, -5]
  t.wheel(REAR, 7, sa, 2)
  t.wheel(FRONT, 5, sa, 2)
  const BB: Vec = [12, -14]
  const [near, far] = t.pedals(BB, 3, a)
  const sole: Vec = [0, -3]
  t.leg(sk.hip, far, true, sole)
  t.L(BB, far, K.frameFar, 1)
  // the long boom from under the seat out to the bottom bracket, the fork down to the little front wheel, the stays
  t.L([-7, -8], [BB[0], BB[1]], K.frame, 2)
  t.L([9, -13], FRONT, K.frame, 2)
  t.L([-7, -8], REAR, K.frame, 2)
  t.L([-12, -18], REAR, K.frame, 1)
  // the chain back to the rear wheel
  t.L(BB, REAR, DARK, 1)
  // the mesh seat, its back laid right back, with the frame round its edge
  const mesh = mix(DARK, NIGHT, 0.2)
  t.L([-8, -8], [-1, -9], mesh, 3)
  t.L([-8, -8], [-14, -20], mesh, 3)
  for (const s of [0.2, 0.45, 0.7]) t.D(lerp([-9, -9], [-14, -19], s), hex('#5b616b'))
  // the flag on its pole behind the seat: hanging, flying or straight out in the wind of riding (phase), never as high as
  // a standing rider's head on any other bike
  const ph = c.key.phase ?? 0
  const level = Math.floor(ph / 4)
  // the tip and the middle ripple out of step, so each of the four frames is its own
  const tip = [0, -1, 0, 1][ph % 4]!
  const mid = [1, 0, -1, 0][ph % 4]!
  // (its tip stays a few pixels inside the sprite's left edge, tilted nose up at its most, streaming straight out)
  const top: Vec = [-15, -42]
  t.L([-14, -18], top, STEEL, 1)
  const flag = hex(look.bike.trim)
  if (level === 0) t.fill([top, [-17, -37], [-15, -36]], flag)
  else if (level === 1) t.fill([top, [-18, -41 + mid], [-20, -39 + tip], [-19, -38 + tip], [-15, -38]], flag)
  else t.fill([top, [-19, -42 + mid], [-22, -41 + tip], [-19, -40 + mid], [-15, -39]], flag)
  // the steering's riser up from the boom, and the bar the hands are on
  t.L([5, -12], [1, -16], K.frameFar, 1)
  t.L([0, -16], [2, -16], K.frameFar, 1)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false, sole)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near)
  t.arm(sk.shoulder, [1, -16])
  return sk
}

/** The unicycle's arms (shoulder to elbow to hand, from the shoulder): out for balance and wobbling, or windmilling on a climb. */
export function unicycleArms(phase: number): UnicycleArms {
  return UNICYCLE_ARMS[phase >= 8 ? 8 + ((phase - 8) % 8) : phase % 8]!
}
interface UnicycleArms {
  near: readonly [Vec, Vec]
  far: readonly [Vec, Vec]
}
/** Every pose of the unicycle's arms, worked out once: wobbling (0 to 7), then windmilling (8 to 15). */
const UNICYCLE_ARMS: readonly UnicycleArms[] = Array.from({ length: 16 }, (_, phase): UnicycleArms => {
  if (phase >= 8) {
    // windmilling, a quarter of a half turn a step, both straight
    const th = ((phase - 8) / 8) * Math.PI * 2 - Math.PI / 2
    const at = (s: number, r: number): Vec => [Math.cos(th + s) * r, Math.sin(th + s) * r]
    return { near: [at(0, 6), at(0, 12)], far: [at(Math.PI, 6), at(Math.PI, 12)] }
  }
  const w = [0, 1, 1, 0, 0, -1, -1, 0][phase]!
  return { near: [[4, 1 - w], [9, 1 - 2 * w]], far: [[-4, 1 + w], [-9, 2 + 2 * w]] }
})

const unicycle: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const sk = shopSkeleton('unicycle', false, key.frame)!
  const a = crankAngle(key)
  const HUB: Vec = [0, -7]
  // the wheel turns with the cranks: three spokes across, turned a third as far so they read as turning forward
  t.wheel(HUB, 7, a / 3, 3)
  const [near, far] = t.pedals(HUB, 3, a)
  const arms = unicycleArms(key.phase ?? 0)
  Wd.cape(t.pen, look.jersey, sk.shoulder)
  t.farArm(sk.shoulder, add(sk.shoulder, arms.far[0]), add(sk.shoulder, arms.far[1]))
  t.leg(sk.hip, far, true)
  t.L(HUB, far, K.frameFar, 1)
  // the fork's legs up from the hub to the crown, the post up to the saddle
  const crown: Vec = [0, -16]
  t.L([HUB[0] - 1, HUB[1]], [crown[0] - 1, crown[1]], K.frame, 1)
  t.L([HUB[0] + 1, HUB[1]], [crown[0] + 1, crown[1]], K.frame, 1)
  t.L(crown, [0, -21], K.frame, 2)
  t.saddle([0, -22], 6)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, HUB, near, 1)
  Wd.arm(t.pen, look.jersey, K, sk.shoulder, add(sk.shoulder, arms.near[0]), add(sk.shoulder, arms.near[1]))
  return sk
}

const cart: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const sk = shopSkeleton('cart', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const wire = K.frame
  const wireFar = K.frameFar
  const castor = hex(look.bike.spokes ?? '#1b1d22')
  // the castors: the back one steady, the front one shimmying (phase -1, 0 or 1 px)
  const shimmy = [0, 1, 0, -1][(c.key.phase ?? 0) % 4]!
  const REAR: Vec = [-11, -2]
  const FRONT: Vec = [6 + shimmy, -2]
  for (const w of [REAR, FRONT]) t.wheel(w, 2, sa, 1, { tire: castor, spoke: castor })
  t.L([-11, -5], REAR, wireFar, 1)
  t.L([6, -5], FRONT, wireFar, 1)
  // the bodged drive: a crank bolted to the front of the trolley, a chain down to the front castor
  const BB: Vec = [10, -12]
  const [near, far] = t.pedals(BB, 3, a)
  const sole: Vec = [0, -3]
  t.leg(sk.hip, far, true, sole)
  t.L(BB, far, K.frameFar, 1)
  t.L(BB, FRONT, DARK, 1)
  t.L([7, -14], [BB[0], BB[1]], STEEL, 2)
  t.L([7, -10], [BB[0], BB[1]], STEEL, 1)
  // the basket's far side, through which the rider shows, then the base and the handle
  const top0: Vec = [-15, -21]
  const top1: Vec = [9, -19]
  const bot0: Vec = [-12, -9]
  const bot1: Vec = [7, -9]
  for (let i = 0; i <= 8; i++) t.L(lerp(top0, top1, i / 8), lerp(bot0, bot1, i / 8), wireFar, 1)
  t.L([-13, -5], [8, -5], wireFar, 2)
  t.L(bot0, [-13, -5], wireFar, 1)
  t.L(bot1, [7, -5], wireFar, 1)
  t.L(top0, [-18, -24], wire, 1)
  t.L([-20, -24], [-17, -24], hex(look.bike.trim), 2)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false, sole)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, BB, near, 1)
  // the near side's wires over the rider, a hand on its rim
  t.L(top0, top1, wire, 1)
  t.L(bot0, bot1, wire, 1)
  t.L(lerp(top0, bot0, 0.5), lerp(top1, bot1, 0.5), wire, 1)
  for (const i of [0, 8]) t.L(lerp(top0, top1, i / 8), lerp(bot0, bot1, i / 8), wire, 1)
  t.arm(sk.shoulder, [1, -20])
  return sk
}

const bigwheel: ShopSprite = (c) => {
  const t = tools(c)
  const { key, K, look } = c
  const sk = shopSkeleton('bigwheel', false, key.frame)!
  const a = crankAngle(key)
  const sa = spokeAngle(key)
  const red = K.frame
  const yellow = hex(look.bike.trim)
  const blue = hex(look.bike.spokes ?? '#2456c9')
  const HUB: Vec = [8, -8]
  const blur = (c.key.phase ?? 0) === 1
  // the big front wheel: a black plastic tyre over a blue wheel with three moulded spokes, turned by the pedals; over
  // 100 rpm it blurs into a smear with streaks round the tyre
  const [cx, cy] = c.P(HUB[0], HUB[1])
  c.wheels.disc(cx, cy, 6, blur ? mix(blue, hex('#c9d1dc'), 0.45) : blue, PART.wheel)
  t.wheel(HUB, 8, a / 3, blur ? 0 : 3, { spoke: mix(blue, NIGHT, 0.35), hub: yellow })
  if (blur) for (const s of [0.4, 2.5, 4.6]) c.wheels.line(cx + Math.cos(s) * 7, cy + Math.sin(s) * 7, cx + Math.cos(s + 0.7) * 7, cy + Math.sin(s + 0.7) * 7, hex('#8a94a8'), 1, PART.wheel)
  c.wheels.disc(cx, cy, 1.5, yellow, PART.wheel)
  // the two little back wheels (the far one hidden behind the near one)
  t.wheel([-12, -3], 3, sa, 1, { hub: yellow })
  const [near, far] = t.pedals(HUB, 3, a)
  const sole: Vec = [1, -3]
  t.leg(sk.hip, far, true, sole)
  t.L(HUB, far, K.frameFar, 1)
  // the plastic body from the fork back under the seat to the back axle, the bucket seat and its back
  t.fill([[5, -13], [7, -11], [-2, -6], [-13, -4], [-13, -6], [-4, -9]], red)
  t.L([-12, -3], [-12, -6], red, 2)
  t.L([HUB[0], HUB[1]], [6, -17], red, 2)
  t.fill([[-10, -7], [-1, -7], [-1, -5], [-10, -5]], yellow)
  t.fill([[-11, -6], [-9, -6], [-10, -15], [-12, -14]], yellow)
  // the bars, low and wide, swept back to the hands
  t.L([6, -17], [4, -19], red, 2)
  t.L([4, -19], [2, -18], blue, 2)
  t.torso(sk.hip, sk.shoulder, new Canvas())
  t.leg(sk.hip, near, false, sole)
  Wd.tunic(t.pen, look.pants, sk.hip)
  crankFront(t, c, HUB, near, 0)
  t.arm(sk.shoulder, [2, -18])
  return sk
}

/** The shop's bikes that draw their own frame (the gold-plated and the rocket bikes are road bikes, drawn as ones). */
export const SHOP_SPRITES: Readonly<Partial<Record<BikeLook['frame'], ShopSprite>>> = { penny, tandem, bmx, cruiser, recumbent, unicycle, cart, bigwheel, ...moreShopSprites() }

/**
 * Where the rider's head is on a bike, for the hats and faces (offset from the road bike's seated head at (9, -34)), and
 * the middle of the back, for what's on it; and the hips and shoulders themselves, for what's worn on the body (a
 * costume's props, which turn with the torso: lying back on a recumbent, sat up on a unicycle). `phase` is the sprite's
 * (the office chair spun round brings the head and the body with it).
 */
export function extrasOffsets(frame: BikeLook['frame'], standing: boolean, pedal: number, phase = 0): { head: Vec; back: Vec; hip: Vec; shoulder: Vec } | null {
  const sk = shopSkeleton(frame, standing, pedal)
  if (!sk) return null
  const mid = lerp(sk.hip, sk.shoulder, 0.5)
  const turn = turnOf(frame, phase)
  const k = turn ? Math.sign(Math.cos(turn.angle) || 1) * Math.max(0.2, Math.abs(Math.cos(turn.angle))) : 1
  const x = (v: number): number => (turn ? turn.axis + (v - turn.axis) * k : v)
  return { head: round([x(sk.head[0]) - 9, sk.head[1] + 34]), back: round([x(mid[0]), mid[1] + 27]), hip: [x(sk.hip[0]), sk.hip[1]], shoulder: [x(sk.shoulder[0]), sk.shoulder[1]] }
}

/**
 * The wheels a bike's wheels extras ring (neon, flames, a hover disc): where each wheel is and how big, as the sprite
 * draws it. Only real wheels 4 px across or more, so none on the shopping cart's castors, the Big Wheel's back wheels or
 * the penny-farthing's little one; the road bike's, and the gold-plated and rocket bikes', at (±11, -7).
 */
const SHOP_WHEEL_SPOTS: Readonly<Partial<Record<BikeLook['frame'], readonly WheelSpot[]>>> = {
  penny: [{ at: [2, -12], r: 12 }],
  tandem: [
    { at: [-23, -7], r: 7 },
    { at: [11 + TANDEM_DX, -7], r: 7 },
  ],
  bmx: [
    { at: [-9, -5], r: 5 },
    { at: [9, -5], r: 5 },
  ],
  cruiser: [
    { at: [-12, -7], r: 7 },
    { at: [12, -7], r: 7 },
  ],
  recumbent: [
    { at: [-14, -7], r: 7 },
    { at: [10, -5], r: 5 },
  ],
  unicycle: [{ at: [0, -7], r: 7 }],
  cart: [],
  bigwheel: [{ at: [8, -8], r: 8 }],
  ...moreWheelSpots(),
}
export function wheelSpots(frame: BikeLook['frame']): readonly WheelSpot[] {
  return SHOP_WHEEL_SPOTS[frame] ?? ROAD_WHEELS
}

/** Where a bike's lamps are, rider space: the front one (none on a unicycle) and the back one. */
export interface Lamps {
  front: Vec | null
  rear: Vec
}

/** The shop bikes' lamps, where they differ from a road bike's (the gold-plated one's are). */
export const SHOP_LAMPS: Readonly<Partial<Record<BikeLook['frame'], Lamps>>> = {
  penny: { front: [4, -28], rear: [-15, -9] },
  tandem: { front: [12 + TANDEM_DX, -19], rear: [-22, -18] },
  bmx: { front: [8, -18], rear: [-6, -13] },
  cruiser: { front: [19, -19], rear: [-12, -15] },
  recumbent: { front: [13, -15], rear: [-15, -21] },
  unicycle: { front: null, rear: [-3, -22] },
  cart: { front: [10, -18], rear: [-16, -20] },
  bigwheel: { front: [7, -18], rear: [-13, -8] },
  ...moreShopLamps(),
}
