// The Hogbucks shop's costumes on the Pixel Road: their props, drawn round the
// rider's sprite in the extras' layers (the sprite paints the costume itself,
// costumes-shop.ts). A costume's headgear (a hat, a hood, a helmet, a stalk)
// gives way to a hat worn from the hat slot (core/wardrobe costumeHat). Drawn
// on the seated skeleton the mockups used: what's on the head moves with the
// head; what's on the body turns with the torso wherever a bike puts it (a
// rider standing, lying back on a recumbent, sat up on a unicycle), though what
// streams or hangs (the tie, the tether, the tail, mustard) still streams and
// hangs the world's way; and what's on the bike (the briefcase, the whisk) goes
// only on a bike built like the road bike's, with a rack and a bottle cage.
import { carriesBikeKit, COSTUME_INK, type BikeLook, type ShopCostume } from '../../wardrobe'
import { bez, lerp, rad, type Pen, type Vec } from './pen'
import { BACK_N, BACK_U, backAt, HIP, overFtp, SHOULDER, type Moment } from './shared'

/** Where a costume's props go on this rider. */
export interface PropsAt {
  /** The head's offset from the seated rider's (the hat, the hood, the nose). */
  head: Vec
  /** A point on the seated rider's body to the same point on this rider's, turned and stretched with the torso. */
  body: (p: Vec) => Vec
  /** The hips' offset from the seated rider's (the apron, which hangs from them). */
  hip: Vec
  /** The bike, for what's carried on it. */
  bike: BikeLook['frame']
}
type Props = (g: Pen, m: Moment, at: PropsAt, hat: boolean) => void

const same = (a: Vec, b: Vec): boolean => a[0] === b[0] && a[1] === b[1]
/**
 * The map from the seated rider's body to one with its hips and shoulders here: along the spine stretched to its
 * length, across it as it is (as `costume` maps a pixel the other way), so a prop worn on the body turns with it.
 */
export function bodyMap(hip: Vec, shoulder: Vec): (p: Vec) => Vec {
  if (same(hip, HIP) && same(shoulder, SHOULDER)) return (p) => p
  const sl = Math.hypot(SHOULDER[0] - HIP[0], SHOULDER[1] - HIP[1])
  const su: Vec = [(SHOULDER[0] - HIP[0]) / sl, (SHOULDER[1] - HIP[1]) / sl]
  const al = Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1])
  const au: Vec = [(shoulder[0] - hip[0]) / al, (shoulder[1] - hip[1]) / al]
  return (p) => {
    const dx = p[0] - HIP[0]
    const dy = p[1] - HIP[1]
    const along = ((dx * su[0] + dy * su[1]) * al) / sl
    const across = dx * -su[1] + dy * su[0]
    return [hip[0] + along * au[0] - across * au[1], hip[1] + along * au[1] + across * au[0]]
  }
}

/** What streams or hangs from a point worn on the body: its root taken with the body, the rest laid off it the world's way. */
const offRoot = (B: (p: Vec) => Vec, pts: readonly Vec[]): Vec[] => {
  const r = B(pts[0]!)
  return pts.map((p) => [r[0] + p[0] - pts[0]![0], r[1] + p[1] - pts[0]![1]])
}

const TAU = Math.PI * 2
/** -1..1 through each pedal stroke, still under Reduce Motion: what swings and bobs with the pedals. */
const stroke = (m: Moment, phase = 0): number => (m.still ? 0 : Math.sin((m.stroke / 8) * TAU + phase))
/** How hard the wind blows on what flaps, from the speed (on the Wardrobe, a steady breeze). */
const wind = (m: Moment): number => (m.preview ? 1 : Math.max(0.35, Math.min(1.5, m.speedKmh / 25)))
/** Whether what streams in the wind streams now (stopped, it hangs). */
const streaming = (m: Moment): boolean => m.preview || m.moving

/** A hump along the back from `s0` to `s1`, `h` proud of it at its middle: the banana's curve, the hot dog's bun. Seated points, mapped by `B`. */
function hump(g: Pen, B: (p: Vec) => Vec, s0: number, s1: number, h: number, c: string): Vec[] {
  const outer: Vec[] = []
  const inner: Vec[] = []
  for (let i = 0; i <= 12; i++) {
    const s = s0 + ((s1 - s0) * i) / 12
    outer.push(backAt(s, 1.6 + Math.sin((i / 12) * Math.PI) * h))
    inner.push(backAt(s, 0))
  }
  g.poly([...outer, ...inner.reverse()].map(B), c)
  return outer
}
/** A strap across the back, `s` up it. */
function strap(g: Pen, B: (p: Vec) => Vec, s: number, c: string): void {
  g.use('fx')
  const a = B(backAt(s, 2.2))
  const b = B(backAt(s, -2.2))
  g.line(a[0], a[1], b[0], b[1], c, 1)
}

const BUCKET = ['...hhhhhhh...', '..hhhhhhhhh..', '..hhhhhhhhh..', '..bbbbbbbbb..', '.hhhhhhhhhhh.', 'hhs.......shh']
const STRAW = ['.....sssssss.....', '....sssssssss....', '....sssssssss....', '....rrrrrrrrr....', 'sssssssssssssssss', '.ddddddddddddddd.']
const TOQUE = ['..wwwwwww..', '.wwwwwwwww.', '.wwwwwwwww.', '..wswswsw..', '..wswswsw..', '..wswswsw..', '..wswswsw..', '..wswswsw..', '..wswswsw..', '..sssssss..', '..wwwwwww..']
const CURL = ['.bbb', 'b..b', 'b.b.', '.b..']

export const COSTUME_PROPS: Readonly<Record<ShopCostume, Props>> = {
  tourist(g, m, at, hat) {
    const k = COSTUME_INK.tourist
    const B = at.body
    g.attach()
    // the bum bag at the front of the waist, its strap round to the back
    g.use('fx')
    g.line(...B([-2.6, -23.4]), ...B([-6, -25]), k.strap, 1)
    g.use('front')
    g.ell(...B([-2.4, -22]), 2.2, 1.5, k.bag)
    g.use('fx')
    g.line(...B([-4, -22.4]), ...B([-1, -22.4]), k.bagD, 1)
    // the camera hanging from the neck, swinging a little with each stroke
    const sw = Math.round(stroke(m) * 0.6)
    const cam = B([2, -25])
    const cx = Math.round(cam[0]) + sw
    const cy = Math.round(cam[1])
    g.use('front')
    g.rect(cx, cy, 4, 3, k.camera)
    g.use('fx')
    g.line(...B([6.5, -31]), cx + 2, cy - 0.5, k.strap, 1)
    g.dot(cx + 3, cy + 1, k.lens)
    g.dot(cx, cy, k.silver)
    if (!hat) return
    g.attach(at.head[0], at.head[1])
    g.use('front')
    g.art(BUCKET, { h: k.hat, s: k.hatD, b: k.band }, 9, -37, 6, 3)
  },

  farmer(g, m, at, hat) {
    const k = COSTUME_INK.farmer
    // the pitchfork strapped across the back, its tines up behind the head
    const B = at.body
    g.attach()
    const foot = B([-8, -17])
    const T = B([0, -41])
    const len = Math.hypot(T[0] - foot[0], T[1] - foot[1])
    const d: Vec = [(T[0] - foot[0]) / len, (T[1] - foot[1]) / len]
    const n: Vec = [-d[1], d[0]]
    g.use('back')
    g.line(foot[0], foot[1], T[0], T[1], k.wood, 1)
    g.line(T[0] - n[0] * 2.6, T[1] - n[1] * 2.6, T[0] + n[0] * 2.6, T[1] + n[1] * 2.6, k.tine, 1)
    for (const o of [-2.6, 0, 2.6]) g.line(T[0] + n[0] * o, T[1] + n[1] * o, T[0] + n[0] * o + d[0] * 5, T[1] + n[1] * o + d[1] * 5, k.tine, 1)
    g.use('backfx')
    g.dot(foot[0], foot[1], k.woodD)
    strap(g, B, 0.3, '#5a3a1e')
    strap(g, B, 0.72, '#5a3a1e')
    if (!hat) return
    g.attach(at.head[0], at.head[1])
    g.use('front')
    g.art(STRAW, { s: k.straw, d: k.strawD, r: k.band }, 9, -38, 8, 4)
    g.use('fx')
    for (const [x, y] of [[7, -41], [10, -40], [12, -41], [6, -38], [13, -38]] as const) g.dot(x, y, k.strawD)
  },

  suit(g, m, at) {
    const k = COSTUME_INK.suit
    const B = at.body
    // the briefcase on a rack over the back wheel, on a bike that has the place for one
    g.attach()
    if (carriesBikeKit(at.bike)) {
      g.use('front')
      g.line(-20, -16, -8, -16, k.rack, 1)
      g.line(-16, -16, -11, -7, k.rack, 1)
      g.rect(-19, -22, 10, 6, k.case)
      g.rect(-19, -17, 10, 1, k.caseD)
      g.path([[-16, -22], [-16, -23], [-12, -23], [-12, -22]], k.caseD, 1)
      g.use('fx')
      g.dot(-17, -21, k.clasp)
      g.dot(-11, -21, k.clasp)
    }
    // the tie, from the knot at the collar: over the shoulder and streaming back in the wind, flapping harder the faster
    // the rider goes, or hanging down the shirt when they stop; narrow at the knot, widening to the blade and its point
    const knot = B([7, -31])
    let pts: Vec[]
    if (streaming(m)) {
      const a = wind(m)
      const w = (i: number) => (m.still ? 0 : Math.sin(m.t * (0.7 + a * 0.5) - i * 1.3) * a * (i / 3))
      pts = [knot, ...offRoot(B, [[3.5, -34], [-1.5, -34 + w(1)], [-5.5, -33.4 + w(2)], [-8.5, -32.8 + w(3)]])]
    } else pts = offRoot(B, [[7, -31], [7.3, -28.5], [7, -25.5]])
    g.use('front')
    g.taper(pts.slice(0, -1), k.tie, 1, 2)
    const [q, e] = [pts[pts.length - 2]!, pts[pts.length - 1]!]
    g.line(q[0], q[1], e[0], e[1], k.tie, 1)
    g.use('fx')
    const mid = lerp(pts[1]!, pts[2]!, 0.6)
    g.dot(mid[0], mid[1], k.stripe)
    g.dot(knot[0], knot[1], k.tieD)
  },

  banana(g, m, at, hat) {
    const k = COSTUME_INK.banana
    // the peel's curve along the back, its dark end at the bottom
    const B = at.body
    g.attach()
    g.use('back')
    const outer = hump(g, B, -0.25, 1.05, 2.6, k.peel)
    g.disc(...B(backAt(-0.27, 1.2)), 1.3, k.tip)
    g.use('backfx')
    for (let i = 2; i <= 10; i++) {
      const p = B(lerp(outer[i]!, backAt(-0.25 + (1.3 * i) / 12, 0), 0.45))
      g.dot(p[0], p[1], k.ridge)
    }
    if (!hat) return
    // the stalk, out of the top of the helmet
    g.attach(at.head[0], at.head[1])
    g.use('front')
    // the banana's neck out of the top of the helmet, then its stalk and the stalk's dark end
    g.taper([[9, -38.5], [8.8, -41], [7.8, -43]], k.peel, 3.4, 2.4)
    g.taper([[7.8, -43], [7, -45], [6.2, -46.4]], k.stalk, 2, 1.6)
    g.use('fx')
    g.dot(6, -46.6, k.stalkD)
    g.dot(9.6, -40, k.ridge)
  },

  hotdog(g, m, at) {
    const k = COSTUME_INK.hotdog
    const B = at.body
    g.attach()
    // the sausage, long enough to poke out of the bun over the head and under the saddle, then the bun round the back
    g.use('back')
    const top = B([4.6, -41.6])
    g.taper(([backAt(-0.62, 0.8), backAt(0.5, 1.4), backAt(1.15, 1.6), [4.6, -41.6]] as Vec[]).map(B), k.sausage, 4.8, 4.6)
    g.disc(top[0], top[1], 2.4, k.sausage)
    const outer = hump(g, B, -0.42, 1.08, 5, k.bun)
    g.use('backfx')
    for (let i = 1; i <= 11; i++) {
      const p = B(lerp(outer[i]!, backAt(-0.42 + (1.5 * i) / 12, 1.6), 0.22))
      g.dot(p[0], p[1], k.bunL)
      const q = B(lerp(outer[i]!, backAt(-0.42 + (1.5 * i) / 12, 1.6), 0.8))
      g.dot(q[0], q[1], k.bunD)
    }
    // a shine along the sausage's top end, and the mustard squiggle down its front
    g.use('fx')
    g.path(([backAt(1.12, 3.4), [3.4, -40.6], [4.4, -42.6]] as Vec[]).map(B), k.sausageL, 1)
    const zig: Vec[] = []
    for (let i = 0; i <= 7; i++) zig.push(B(backAt(0.12 + i * 0.12, i % 2 ? -0.7 : -1.7)))
    g.path(zig, k.mustard, 1)
    // over FTP it drips: drops swell at the squiggle and fall (one hangs still under Reduce Motion)
    if (!overFtp(m)) return
    for (const [i, s] of [0.36, 0.6, 0.84].entries()) {
      const o = B(backAt(s, -2.4))
      const age = m.still ? 1.5 : (m.t * 0.55 + i * 2.3) % 7
      g.line(o[0], o[1], o[0], o[1] + Math.min(age, 1.5), k.mustard, 1)
      if (age > 2) g.dot(o[0], o[1] + age, age > 5 ? k.mustardD : k.mustard)
    }
  },

  dino(g, m, at, hat) {
    const k = COSTUME_INK.dino
    const B = at.body
    g.attach()
    // the tail off the lower back, trailing behind and swaying; spines along the back
    const sw = m.still ? 0 : Math.sin(m.t * 0.45) * 1.2
    g.use('back')
    g.taper(offRoot(B, [backAt(0.05, 1.4), [-12, -21 + sw * 0.5], [-21, -16 + sw]]), k.green, 4.2, 1)
    for (const s of [0.18, 0.42, 0.66, 0.9]) g.poly([backAt(s - 0.07, 1.6), backAt(s, 4), backAt(s + 0.07, 1.6)].map(B), k.greenD)
    g.use('backfx')
    g.path(offRoot(B, [backAt(0.05, 1.4), [-8, -20], [-13, -19 + sw * 0.5], [-18, -16.5 + sw]]).slice(1), k.belly, 1)
    // the tiny arms at the chest, flapping: they can't reach the bars
    g.use('front')
    for (const [i, at0] of ([[3, -27.6], [3.8, -26.8]] as const).entries()) {
      const j = B(at0)
      const a = rad(35) + Math.sin(m.still ? 0 : m.t * 1.3 + i * 1.6) * 0.9
      const e: Vec = [j[0] + Math.cos(a) * 3, j[1] + Math.sin(a) * 3]
      g.line(j[0], j[1], e[0], e[1], i ? k.green : k.greenD, 2)
      g.dot(e[0] + Math.cos(a), e[1] + Math.sin(a), k.claw)
    }
    if (!hat) return
    // the head, a hood over the helmet: the snout over the rider's brow, teeth along the jaw, an eye on top
    g.attach(at.head[0], at.head[1])
    g.use('front')
    g.poly([[4, -32], [3, -37], [4, -41], [7, -43.5], [12, -43.5], [15, -42.2], [19, -41.2], [20.5, -39.4], [19.6, -37.2], [13, -36.3], [12, -35], [6, -35], [5, -32]], k.green)
    g.use('fx')
    for (const x of [13, 15, 17, 19]) g.dot(x, -36.4, k.teeth)
    g.dot(11, -41, k.eye)
    g.dot(12, -41, k.pupil)
    g.dot(18.5, -40.2, k.greenD)
    g.line(6, -37, 12, -37.5, k.greenD, 1)
  },

  astro(g, m, at, hat) {
    const k = COSTUME_INK.astro
    const B = at.body
    g.attach()
    // the backpack (life support) on the back
    const c = backAt(0.5, 4.4)
    const P = (u: number, v: number): Vec => B([c[0] + BACK_U[0] * u + BACK_N[0] * v, c[1] + BACK_U[1] * u + BACK_N[1] * v])
    g.use('front')
    g.poly([P(-5.5, -2.4), P(5.5, -2.4), P(5.5, 2.6), P(-5.5, 2.6)], k.suitD)
    g.poly([P(-4.5, -1.6), P(4.5, -1.6), P(4.5, 1.6), P(-4.5, 1.6)], k.suit)
    g.use('fx')
    g.line(...P(-3.5, 0), ...P(3.5, 0), k.seam, 1)
    g.dot(...P(2.5, 1), k.light)
    // the tether out of its foot, trailing behind while rolling, looped down when stopped
    const seat = [c[0] - BACK_U[0] * 5.5, c[1] - BACK_U[1] * 5.5] as const
    const w = (i: number) => (m.still ? 0 : Math.sin(m.t * 0.35 + i * 1.7) * 1.6)
    const cord = offRoot(B, streaming(m) ? [...bez(seat, [-16, -18 + w(1)], [-27, -26 + w(2)], 10), ...bez([-27, -26 + w(2)], [-34, -30 + w(3)], [-40, -25 + w(3)], 8).slice(1)] : bez(seat, [-12, -6], [-17, -19], 12))
    g.use('backfx')
    g.path(cord.map(([x, y]): Vec => [x, y + 1]), k.seam, 1)
    g.path(cord, '#eef1f5', 1)
    const end = cord[cord.length - 1]!
    g.disc(end[0], end[1], 1, k.seam)
    if (!hat) return
    // the helmet over the head, its gold visor down over the face
    g.attach(at.head[0], at.head[1])
    g.use('front')
    g.disc(9, -35.4, 5.7, k.suit)
    g.ell(11.6, -34.6, 2.7, 2.5, k.visor)
    g.use('fx')
    g.dot(10.6, -35.6, k.visorL)
    g.dot(11.4, -36.4, k.visorL)
    g.line(5, -30.5, 9, -30.5, k.seam, 1)
  },

  jester(g, m, at, hat) {
    const k = COSTUME_INK.jester
    // the collar's points round the neck, a bell on each, bobbing with the pedals
    const B = at.body
    g.attach()
    g.use('front')
    for (const [i, x] of [3.5, 6, 8.5].entries()) {
      const b = stroke(m, i * 2.1) * 0.8
      const tip = B([x, -29])
      g.poly([B([x - 1.6, -32]), B([x + 1.6, -32]), [tip[0], tip[1] + b]], i % 2 ? k.gold : k.red)
      g.use('fx')
      g.dot(tip[0], tip[1] + 0.6 + b, k.bell)
      g.use('front')
    }
    if (!hat) return
    // the cap over the helmet, three floppy points with a bell at each tip, bobbing with the pedal stroke
    g.attach(at.head[0], at.head[1])
    g.use('front')
    g.poly([[4, -35], [4, -38], [6, -40.5], [12, -40.5], [14, -38], [14, -35]], (x) => (x < 9 ? k.red : k.gold))
    const tips: [Vec, Vec, Vec, string][] = [
      [[6, -40], [0, -44], [-1.5, -39.5], k.gold],
      [[9, -40.5], [9, -48], [12.5, -48], k.red],
      [[12, -40], [18, -44], [18.5, -39.5], k.gold],
    ]
    tips.forEach(([a, b, c, col], i) => {
      const bob = stroke(m, i * 2.1) * 1.2
      const tip: Vec = [c[0], c[1] + bob]
      g.use('front')
      g.taper(bez(a, b, tip, 8), col, 3, 1.2)
      g.disc(tip[0], tip[1] + 1, 1.3, k.bell)
      g.use('fx')
      g.dot(tip[0], tip[1] + 2, k.bellD)
    })
  },

  hogsuit(g, m, at, hat) {
    const k = COSTUME_INK.hogsuit
    // the curly tail at the bottom of the back
    g.attach()
    g.use('back')
    const t = at.body(backAt(-0.02, 2.2))
    g.art(CURL, { b: k.brownD }, t[0], t[1], 3, 3)
    if (!hat) return
    // the hood over the helmet: floppy ears, the snout out over the brow, little eyes
    g.attach(at.head[0], at.head[1])
    g.use('front')
    // the far ear peeking up behind, then the hood and the near ear, flopped forward as a pig's are
    g.poly([[5.5, -40.5], [8, -44.5], [9, -40.5]], k.brownD)
    g.poly([[3.5, -34.5], [3.5, -38], [6, -41], [12, -41], [14.5, -38.5], [14.5, -35.5]], k.brown)
    g.poly([[8.5, -40.8], [14, -44.2], [12.8, -40.2]], k.brownD)
    // the snout: a flat disc out front, end on, two nostrils
    g.rect(14.5, -39.5, 2, 4, k.snout)
    g.rect(16.5, -39.5, 1, 4, k.snoutEnd)
    g.use('fx')
    g.dot(16.5, -38.5, k.nostril)
    g.dot(16.5, -36.5, k.nostril)
    g.dot(12, -38.5, k.nostril)
  },

  chef(g, m, at, hat) {
    const k = COSTUME_INK.chef
    // the whisk in the bottle cage up the down tube, its wires sticking up toward the bars, on a bike that has one
    g.attach()
    if (carriesBikeKit(at.bike)) {
      g.use('front')
      g.line(3, -10.6, 5.6, -12.8, k.cage, 1)
      g.line(3.4, -11.6, 5.4, -13.4, k.handle, 1)
      g.path(bez([5.6, -13.6], [4.8, -15.8], [6.6, -17.2], 6), k.whisk, 1)
      g.path(bez([5.6, -13.6], [7.8, -14.6], [6.6, -17.2], 6), k.whisk, 1)
      g.use('fx')
      g.line(5.6, -13.6, 6.6, -17.2, k.whisk, 1)
    }
    // the apron, hanging from the hips over the lap, its strings round the waist
    g.attach(at.hip[0], at.hip[1])
    g.use('front')
    g.poly([[-3.6, -23.4], [-1, -22.8], [3.6, -20.8], [4.8, -18.6], [3, -17.2], [-1.2, -17.8], [-3.4, -19.6]], k.white)
    g.use('fx')
    g.line(-1.6, -18.6, 3, -18, k.whiteD, 1)
    if (!hat) return
    // the tall pleated hat
    g.attach(at.head[0], at.head[1])
    g.use('front')
    g.art(TOQUE, { w: k.white, s: k.whiteD }, 9, -37, 5, 10)
  },

  lifeguard(g, m, at) {
    const k = COSTUME_INK.lifeguard
    // the whistle hanging on its lanyard, swinging with the pedals
    g.attach()
    const sw = Math.round(stroke(m) * 0.7)
    const cord = offRoot(at.body, [[7, -32], [6.6, -28.5], [5.5 + sw, -25.4]])
    g.use('fx')
    g.path(cord, k.cord, 1)
    const wx = Math.round(cord[2]![0]) - 1
    const wy = Math.round(cord[2]![1])
    g.use('front')
    g.rect(wx, wy, 3, 2, k.whistle)
    g.use('fx')
    g.dot(wx, wy + 1, '#5b616b')
    // zinc on the nose, hat or not
    g.attach(at.head[0], at.head[1])
    g.rect(12, -33, 2, 1, k.zinc)
    g.dot(12, -32, k.zinc)
  },
}
