// What the extras share: the rider's skeleton (seated, as the mockups drew
// it), the colours, the little pixel-art pictures, and the drawings more than
// one item uses (a sword, a wing, a dragon and its fire).
import { bez, lerp, mhash, rad, type Pen, type Vec } from './pen'
import type { PetAct } from './pet-acts'

/** What's happening on the bike, for the extras that react to it. */
export interface Moment {
  /** Animation ticks, about nine a second (the mockups' pace); frozen under Reduce Motion. */
  t: number
  /** The pedal stroke, 0 to 7 (the sprite's frame): for what swings with each stroke. */
  stroke: number
  /** Steps a walking pet has taken: it walks at the rider's pace. */
  step: number
  /** 0 by day, 1 by night. */
  night: number
  /** Rolling: pets walk and trails stream. */
  moving: boolean
  speedKmh: number
  /** Power over FTP, or null when that isn't known. */
  effort: number | null
  /** The road's grade under the rider, %. */
  gradePct: number
  /** Reduce Motion: nothing moves, and the trails are off. */
  still: boolean
  /** The Wardrobe's picture, off the bike: everything shows what it does on a loop, the way the mockups did. */
  preview: boolean
  /** Seconds since the egg hatched on this ride (hatch.ts), or null: the hatchling follows from then on. */
  hatchS?: number | null
  /** Over FTP, with some give (latch.ts); left out, worked out from `effort` alone. */
  overFtp?: boolean
  /** The cadence over 100 rpm, latched (latch.ts `FastCadence`): the Big Wheel's front wheel blurs. */
  spinning?: boolean
  /** Nothing burns: a dragon's breath, a phoenix's embers, a jetpack's exhaust, a burning blade go out (the rickshaw). */
  noFire?: boolean
  /** A friend's marker pen drawing the mustache on (a Hogbucks prank): how much of it is drawn so far, 0 to 1; left out or null, all of it. */
  scribble?: number | null
  /** The pet doing a trick or eating a treat (Hogbucks, pet-acts.ts), or null. */
  petAct?: PetAct | null
}

/** Over FTP now: what lasers, fire and smoke switch on at (on the Wardrobe, always). */
export const overFtp = (m: Moment): boolean => m.preview || (m.overFtp ?? (m.effort ?? 0) >= 1)

/** How long the egg takes to hatch on the road, s: it shakes, cracks, then bursts and the hatchling hops out. */
export const HATCH_S = 3

/** A moment on the Wardrobe page at tick `t`: nothing to react to, so everything shows off. */
export const previewMoment = (t: number, still = false): Moment => ({
  t,
  stroke: t % 8,
  step: t,
  night: 0,
  moving: true,
  speedKmh: 30,
  effort: null,
  gradePct: 0,
  still,
  preview: true,
})

// The rider's skeleton, seated (rider space: x forward, y up negative, the road under the wheels at 0)
export const HIP: Vec = [-5, -23]
export const SHOULDER: Vec = [5, -31]
export const BACK_N: Vec = [-0.62, -0.78]
export const BACK_U: Vec = [0.78, -0.625]
/** A point up the back, `s` from the hip (0) to the shoulder (1), `up` off it. */
export const backAt = (s: number, up: number): Vec => [HIP[0] + (SHOULDER[0] - HIP[0]) * s + BACK_N[0] * up, HIP[1] + (SHOULDER[1] - HIP[1]) * s + BACK_N[1] * up]
export const REAR: Vec = [-11, -7]
export const FRONT: Vec = [11, -7]
/** The hips and shoulders of a rider standing on the road bike's pedals (sprites.ts). */
export const STAND_HIP: Vec = [0, -26]
export const STAND_SHOULDER: Vec = [8, -31]
/** How far the head and the back move forward when the rider stands on the pedals. */
export const STAND_HEAD: Vec = [3, 0]
export const STAND_BACK: Vec = [3.5, -1]

export const C = {
  steel: '#d9dde3',
  steelD: '#9aa3ad',
  white: '#f4f4f0',
  shade: '#c9d1dc',
  grey: '#8a94a8',
  dark: '#2a2f3c',
  ink: '#1b1d22',
  gold: '#f2c230',
  goldD: '#b8862b',
  red: '#e0383b',
  redD: '#a8212b',
  orange: '#ec7a1c',
  yellow: '#ffe27a',
  blue: '#2456c9',
  azure: '#77c3ff',
  wood: '#b07a45',
  woodD: '#7a5230',
  leather: '#5a3a1e',
  green: '#37b858',
  purple: '#6b3fb3',
} as const

export const ART = {
  cone: ['....ooo....', '....ooo....', '...ooooo...', '...wwwww...', '...ooooo...', '..ooooooo..', '..wwwwwww..', '..ooooooo..', '.ooooooooo.', 'ddddddddddd'],
  chef: ['..www.www..', '.wwwwwwwww.', 'wwwwswwwsww', 'wwwwwwwwwww', '.wwwwwwwww.', '..wwwwwww..', '..wwwwwww..', '..sssssss..', '..wwwwwww..'],
  top: ['..kkkkkkk..', '..kgkkkkk..', '..kgkkkkk..', '..kgkkkkk..', '..kgkkkkk..', '..kgkkkkk..', '..kgkkkkk..', '..rrrrrrr..', '..kkkkkkk..', 'kkkkkkkkkkk'],
  crown: ['y...y...y', 'yy.yry.yy', 'yyyyyyyyy', 'ybyyryyby', 'ooooooooo'],
  foil: ['....s....', '...sws...', '..swsgs..', '..gswsw..', '.swgswgs.', '.wsgwssw.', 'sgswsgwsg'],
  devil: ['r.......r', 'rr.....rr', '.rd...dr.', '..r...r..'],
  cloud: ['.....ggg.....', '..gggwwwggg..', '.gggwwwwwggg.', 'gggggggggggg.', '.ddddddddddd.'],
  pigeon: [
    ['......gg.', '.....gogb', '.....nn..', '.ggggnn..', 'dgwwwgg..', '.dgggg...', '...f.f...'],
    ['.........', '......gg.', '.....ngob', '.ggggnn..', 'dgwwwgg..', '.dgggg...', '..f...f..'],
  ],
  /** The pigeon in the air, wings up then down: it flaps when you sprint. */
  pigeonFly: [
    ['..gg.....', '..dgg.gg.', '...dggogb', '.ggggnn..', 'dgwwwgg..', '.dgggg...', '.........'],
    ['......gg.', '.....gogb', '.....nn..', '.ggggnn..', 'dgwwwgg..', '.dggggg..', '...dgg...'],
  ],
  dog: [
    ['.............ee..', '............bbkbk', '...........ebbbb.', 'dbbbbbbbbbbbbb.t.', '.bbbbbbbbbbbbb...', '..d.d......d.d...'],
    ['..............e..', '............bbkbk', '............bbbb.', '.dbbbbbbbbbbbb.t.', 'd.bbbbbbbbbbbb...', '...d.d....d.d....'],
  ],
  goose: [
    ['..........ww..', '.........wwkw.', '.........wwwoo', '........ww....', '.......ww.....', '..sssswww.....', '.swwwwwwww....', 'swwwwwwwww....', '.sswwwwww.....', '...o...o......', '..oo..oo......'],
    ['..........ww..', '.........wwkwo', '.........www..', '........ww..oo', '.......ww.....', '..sssswww.....', '.swwwwwwww....', 'swwwwwwwww....', '.sswwwwww.....', '....o.o.......', '...oo.oo......'],
  ],
  duck: [
    ['.....bb..', '....bbkbo', '....bb...', '.bbbbbb..', 'bbdbbbb..', '.bbbbb...', '..o.o....'],
    ['.........', '.....bb..', '....bbkbo', '.bbbbbb..', 'bbdbbbb..', '.bbbbb...', '...o.o...'],
  ],
  duckling: [
    ['..yy.', '.ykyo', 'yyyy.', '.yy..', '.o.o.'],
    ['.....', '..yy.', '.ykyo', 'yyyy.', '..oo.'],
  ],
  crab: [
    ['w.......w', 'k.......k', 'rr.....rr', '.rrrrrrr.', 'rrrrrrrrr', '.d.d.d.d.', 'd.d...d.d'],
    ['w.......w', 'k.......k', 'rr.....rr', '.rrrrrrr.', 'rrrrrrrrr', 'd.d.d.d.d', '.d.d.d.d.'],
  ],
  drone: [
    ['gggg...gggg', '.g...k...g.', '...kkkkk...', '..kkcckkk..', '...kkkkk.r.', '....k.k....'],
    ['.gg.....gg.', '.g...k...g.', '...kkkkk...', '..kkcckkk..', '...kkkkk.r.', '....k.k....'],
  ],
  ghost: [
    ['...wwwww...', '..wwwwwww..', '.wwwwwkwwk.', '.wwwwwwwww.', '.wwwwwwoww.', '.wwwwwwwww.', '.wwwwwwwww.', '.w.ww.ww.w.'],
    ['...wwwww...', '..wwwwwww..', '.wwwwwkwwk.', '.wwwwwwwww.', '.wwwwwwoww.', '.wwwwwwwww.', '.wwwwwwwww.', 'w.ww.ww.ww.'],
  ],
  ufo: ['.....ccc.....', '....cwccc....', '..sssssssss..', '.sysdsysdsys.', '..ddddddddd..'],
  chicken: ['.o.o.', '.o.o.', '..y..', '.yyy.', 'yyyyy', 'yyyyy', '.yyy.', '..y..', '.ryr.', '..o..'],
  cat: ['.o...o...', '.oo.oo...', '.ooooo...', '.okook...', '.oonoo..t', '..ooo..t.', 'bbbbbbbbb', 'bwbwbwbwb', 'bbbbbbbbb', '.bwbwbwb.'],
  /** The cat with its ears back, for a descent. */
  catFlat: ['.........', 'oo...oo..', '.ooooo...', '.okook...', '.oonoo..t', '..ooo..t.', 'bbbbbbbbb', 'bwbwbwbwb', 'bbbbbbbbb', '.bwbwbwb.'],
  boombox: ['...kkkkk...', '..k.....k..', 'kkkkkkkkkkk', 'kgggkkkgggk', 'kgkgkrkgkgk', 'kgggkkkgggk', 'kkkkkkkkkkk'],
  note: ['.cc', '.c.', '.c.', 'cc.', 'cc.'],
  // the brainrot set's (a secret: core/rot/trigger.ts): a shark in three trainers, a crocodile that is also a bomber
  // (its propellers turning), and a cappuccino with a saucer
  shark: [
    ['.........b........', '........bb........', 'b......bbbb.......', 'bb...bbbbbbbbbbb..', '.bbbbbbbbbbbbbkbb.', 'bb.bbbbbbbbbbbbbbb', 'b...lllllllllllwww', '.....lllllllllll..', '.....g...g...g....', '.....g...g...g....', '....sss.sss.sss...', '....www.www.www...'],
    ['.........b........', '........bb........', 'b......bbbb.......', 'bb...bbbbbbbbbbb..', '.bbbbbbbbbbbbbkbb.', 'bb.bbbbbbbbbbbbbbb', 'b...lllllllllllwww', '.....lllllllllll..', '.....g...g...g....', '....g....g....g...', '...sss..sss..sss..', '...www..www..www..'],
  ],
  croc: [
    ['.ff.........................', '.fff.................wk.....', '.ffoooooooooooooo...gggg....', 'fffooooooooooooooggggggggg..', '.ooooooooooooooogggggggggggg', '.oooooommmmmmmmoggwgwgwgwgw.', '..ooooommmmmmmmogrrrrrrrrr..', '......mmmmmmmm.ggwgwgwgwgg..', '.......enp......gggggggg....', '........p...................'],
    ['.ff.........................', '.fff.................wk.....', '.ffoooooooooooooo...gggg....', 'fffooooooooooooooggggggggg..', '.ooooooooooooooogggggggggggg', '.oooooommmmmmmmoggwgwgwgwgw.', '..ooooommmmmmmmogrrrrrrrrr..', '......mmmmmmmm.ggwgwgwgwgg..', '.......pen......gggggggg....', '............................'],
  ],
  cup: ['....fff....', '..bfffffb..', '.hwwwwwwwd.', 'h.wwwwwwwd.', 'h.wwwwwwwd.', '.hwwwwwwd..', '...wwwwd...', '.sssssssss.', '..ddddddd..'],
  // the Hogbucks shop's rubber duck, facing down the road (its head the first four rows, which rock furthest)
  duckHat: ['.....yy...', '....yyyy..', '....ykyyoo', '.....yyy..', 'y..yyyyyy.', 'yyyyddyyy.', 'yyyyyyyyy.', '.ddddddd..'],
} as const

/** The rubber duck's yellow, its shade, the beak and the eye. */
export const DUCK = { y: '#ffd23f', d: '#e0a81e', o: '#ec7a1c', k: '#1b1d22' } as const
/** The propeller beanie: stripes from the crown down, the band round it, the button, the two blades. */
export const BEANIE = { stripes: ['#e0383b', '#f2c230', '#2456c9', '#37b858'], band: '#1b2a4a', button: '#f2c230', blades: ['#e0383b', '#2456c9'] } as const
/** The beanie's rows over the helmet, crown to band: its height and half-width, a pixel wider than the helmet all round. */
export const BEANIE_ROWS: readonly (readonly [number, number])[] = [
  [-42, 2],
  [-41, 4],
  [-40, 5],
  [-39, 5],
  [-38, 6],
  [-37, 6],
  [-36, 6],
]

/** The brainrot set's colours: the shark, the crocodile bomber, the cappuccino. */
export const SHARK = { b: '#3f7fd9', l: '#dfe9f2', k: '#1b1d22', w: '#f4f4f0', g: '#2f5fa8', s: '#2456c9' } as const
export const CROC = { f: '#5d6b3a', o: '#6b7a3e', m: '#8a94a8', g: '#3f8f3a', k: '#1b1d22', w: '#f4f4f0', r: '#7a1f2e', e: '#3a3d44', n: '#5b616b', p: '#c9ccd1' } as const
export const CUP = { f: '#f3e3c6', b: '#8a5a33', w: '#f4f4f0', h: '#e2e4e8', d: '#c9d1dc', s: '#e2e4e8' } as const

/** A strap across the back, `s` up it. */
export function strap(g: Pen, s: number): void {
  g.use('fx')
  const a = backAt(s, 2.2)
  const b = backAt(s, -2.2)
  g.line(a[0], a[1], b[0], b[1], C.leather, 1)
}

export interface SwordSpec {
  /** Where the blade meets the guard, and which way the blade points. */
  G: Vec
  dir: Vec
  len: number
  w: number
  blade: string
  edge?: string
  grip: number
  gripC: string
  gw?: number
  pommel: string
  pr?: number
  guard: number
  guardC: string
  gth?: number
  layer?: 'back' | 'front'
}

export function sword(g: Pen, o: SwordSpec): { G: Vec; T: Vec; d: Vec; n: Vec } {
  const d = o.dir
  const n: Vec = [-d[1], d[0]]
  const G = o.G
  const T: Vec = [G[0] + d[0] * o.len, G[1] + d[1] * o.len]
  g.use(o.layer ?? 'front')
  g.line(G[0], G[1], T[0], T[1], o.blade, o.w)
  const P: Vec = [G[0] - d[0] * o.grip, G[1] - d[1] * o.grip]
  g.line(G[0] - d[0], G[1] - d[1], P[0], P[1], o.gripC, o.gw ?? 1)
  g.disc(P[0] - d[0] * 0.8, P[1] - d[1] * 0.8, o.pr ?? 1, o.pommel)
  g.line(G[0] - n[0] * o.guard, G[1] - n[1] * o.guard, G[0] + n[0] * o.guard, G[1] + n[1] * o.guard, o.guardC, o.gth ?? 1)
  if (o.edge) {
    g.use('fx')
    g.line(G[0] + d[0] * 2, G[1] + d[1] * 2, T[0] - d[0] * 2, T[1] - d[1] * 2, o.edge, 1)
  }
  return { G, T, d, n }
}
export const SWORD_DIR: Vec = [-0.72, 0.69]
export const SWORD_G: Vec = [2.5, -33.5]

interface WingOpts {
  dth?: number
  scallops?: number
  feather?: boolean
}

/** A wing from its root `Aa` to the trailing root `R0`, `L` long, raised by `f` (-1 down to 1 up). */
export function wing(g: Pen, Aa: Vec, R0: Vec, L: number, f: number, mem: string, bone: string | null, th: number, opts: WingOpts = {}): { W: Vec; E: Vec } {
  const t0 = rad(-160 + 52 * f) + (opts.dth ?? 0)
  const W: Vec = [Aa[0] + L * Math.cos(t0), Aa[1] + L * Math.sin(t0)]
  const E: Vec = [Aa[0] + 0.52 * L * Math.cos(t0 + 0.42), Aa[1] + 0.52 * L * Math.sin(t0 + 0.42)]
  const pts: Vec[] = [Aa, E, W]
  const k = opts.scallops ?? 3
  const qs: Vec[] = []
  for (let i = 1; i <= k; i++) {
    const mid = lerp(W, R0, (i - 0.5) / k)
    const q = lerp(W, R0, i / k)
    pts.push(lerp(mid, Aa, opts.feather ? 0.08 : 0.28))
    pts.push(q)
    qs.push(q)
  }
  g.poly(pts, mem)
  if (bone) {
    g.line(Aa[0], Aa[1], E[0], E[1], bone, th)
    g.line(E[0], E[1], W[0], W[1], bone, 1)
    for (const q of qs.slice(0, -1)) g.line(E[0], E[1], q[0], q[1], bone, 1)
  }
  return { W, E }
}

export interface DragonColours {
  body: string
  dark: string
  belly: string
  wing: string
  far: string
  farB: string
  horn: string
  eye: string
}
export const DRAGON: DragonColours = { body: '#2f9e5a', dark: '#1d6b3f', belly: '#f2e27a', wing: '#58c27f', far: '#24744a', farB: '#174f32', horn: '#f4f1e6', eye: '#f2c230' }
export const ELDER: DragonColours = { body: '#d4a72c', dark: '#8a6a1e', belly: '#f4f1e6', wing: '#e8c374', far: '#a8822a', farB: '#6e5416', horn: '#fff8e0', eye: '#e0383b' }

interface DragonOpts {
  /** The wings' beat, -1 to 1 (from the time when left out, at `speed`). */
  flap?: number
  speed?: number
  wingK?: number
  walk?: boolean
  /** A bit of shell still on its head. */
  shell?: boolean
  /** Fire this long out of its mouth. */
  fire?: number
  smoke?: boolean
}

/** A dragon flying (or walking) facing forward, its body at (cx, cy), `s` times life size. */
export function dragon(g: Pen, cx: number, cy: number, s: number, P: DragonColours, t: number, o: DragonOpts = {}): void {
  const S = (x: number, y: number): Vec => [cx + x * s, cy + y * s]
  const f = o.flap ?? Math.sin(t * (o.speed ?? 0.6))
  const L = 13 * s * (o.wingK ?? 1)
  // the far wing, behind everything
  g.use('back')
  wing(g, S(1.2, -3.2), S(-5, -2.4), L * 0.96, f, P.far, P.farB, 1, { dth: -0.12 })
  // the tail
  g.use('front')
  const w = Math.sin(t * 0.35) * 1.4
  const tail = bez(S(-5, 0.4), S(-11, 3 + w), S(-17, -1.5 - w), 14)
  g.taper(tail, P.body, 2.8 * s, 0.9 * s)
  const e = tail[tail.length - 1]!
  g.poly(
    [
      [e[0] + 0.6 * s, e[1] - 0.2 * s],
      [e[0] - 1.8 * s, e[1] - 1.9 * s],
      [e[0] - 3 * s, e[1] + 0.2 * s],
      [e[0] - 1.4 * s, e[1] + 1.7 * s],
    ],
    P.dark,
  )
  // the legs
  const legs = (a: Vec, b: Vec, th: number) => g.line(a[0], a[1], b[0], b[1], P.dark, th)
  if (o.walk) {
    const st = [0, 1, 2, 1][t % 4]!
    legs(S(4, 2), S(4.6 + st * 0.5, 4.8), Math.max(1, Math.round(s)))
    legs(S(-3.5, 2), S(-3.2 - st * 0.5, 4.8), Math.max(1, Math.round(s)))
  } else {
    legs(S(4, 2), S(2.4, 4.3), Math.max(1, Math.round(s * 1.2)))
    legs(S(-3.6, 2), S(-6.2, 3.6), Math.max(1, Math.round(s * 1.2)))
  }
  // the body
  g.ell(cx, cy, 7 * s, 3.3 * s, P.body)
  g.ell(cx + 0.8 * s, cy + 1.5 * s, 5.2 * s, 1.5 * s, P.belly)
  // the neck and head
  g.taper(bez(S(4.5, -1), S(9.5, -1.6), S(10.8, -6.2), 10), P.body, 3.2 * s, 2.4 * s)
  g.ell(...S(12, -7), 2.7 * s, 2 * s, P.body)
  g.ell(...S(14.8, -6.4), 2.3 * s, 1.3 * s, P.body)
  const ht = Math.max(1, Math.round(s * 0.9))
  g.line(...S(10.6, -8.3), ...S(7.8, -10.9), P.horn, ht)
  g.line(...S(11.8, -8.8), ...S(9.8, -11.6), P.horn, ht)
  if (s >= 1)
    for (let i = 0; i < 5; i++) {
      const p = S(-4 + i * 2.4, -3.2 - Math.sin((i / 4) * Math.PI) * 0.4)
      g.poly(
        [
          [p[0] - 0.9 * s, p[1] + 0.4],
          [p[0], p[1] - 1.5 * s],
          [p[0] + 0.9 * s, p[1] + 0.4],
        ],
        P.dark,
      )
    }
  // the near wing, over the body
  wing(g, S(2, -2.8), S(-4.2, -1.6), L, f, P.wing, P.dark, Math.max(1, Math.round(s)))
  // the face
  g.use('fx')
  g.dot(...S(12.8, -7.7), P.eye)
  if (s >= 1.1) g.dot(...S(12.8 + 1 / s, -7.7), P.eye)
  g.dot(...S(16.5, -7), P.dark)
  g.line(...S(13.6, -5.7), ...S(16.6, -5.6), P.dark, 1)
  if (o.shell) {
    g.use('front')
    g.art(['w.w.w', 'wwwww'], { w: C.white }, ...S(12, -9.6), 2, 1)
  }
  if (o.fire) breath(g, S(17, -6.2), s, t, o.fire)
  if (o.smoke) puff(g, S(17, -6.4), t)
}

/** Fire out of a mouth at M0, in bursts. */
export function breath(g: Pen, M0: Vec, s: number, t: number, len: number): void {
  g.use('fx')
  const cyc = t % 36
  if (cyc > 18) return
  const reach = Math.min(cyc, 9) / 9
  const ang = rad(-14)
  for (let k = 0; k < 46; k++) {
    const d = (k / 46) * len * s * reach
    const sp = (mhash(k, t) - 0.5) * (1.5 + d * 0.32)
    const x = M0[0] + Math.cos(ang) * d - Math.sin(ang) * sp
    const y = M0[1] + Math.sin(ang) * d + Math.cos(ang) * sp
    const q = d / (len * s)
    const c = q < 0.25 ? '#fff6c8' : q < 0.5 ? C.yellow : q < 0.75 ? '#ff9a3a' : C.red
    g.soft(x, y, c, 1 - q * 0.55)
    if (q < 0.6) g.soft(x, y - 1, c, 0.6)
  }
  for (let k = 0; k < 6; k++) g.glow(M0[0] + Math.cos(ang) * k * 4 * s * reach, M0[1] + Math.sin(ang) * k * 4 * s * reach, 4 * s, '#ff9a3a', 0.25)
}

/** Smoke rings up out of a mouth at M0. */
export function puff(g: Pen, M0: Vec, t: number): void {
  g.use('fx')
  for (let k = 0; k < 4; k++) {
    const age = (t + k * 5) % 20
    g.glow(M0[0] + age * 0.9, M0[1] - age * 0.6, 1.5 + age * 0.15, '#c9ccd1', 0.75 - age / 26)
  }
}

const LETTERS: Readonly<Record<string, readonly string[]>> = {
  H: ['1.1', '1.1', '111', '1.1', '1.1'],
  O: ['111', '1.1', '1.1', '1.1', '111'],
  N: ['1..1', '11.1', '1.11', '1..1', '1..1'],
  K: ['1.1', '11.', '1..', '11.', '1.1'],
  // a pet's howl and its treat (pet-acts.ts)
  A: ['.1.', '1.1', '111', '1.1', '1.1'],
  W: ['1...1', '1...1', '1.1.1', '1.1.1', '.1.1.'],
  Y: ['1.1', '1.1', '.1.', '.1.', '.1.'],
  U: ['1.1', '1.1', '1.1', '1.1', '111'],
  // a tossed treat's CHOMP and BURP (pet-acts.ts)
  C: ['.11', '1..', '1..', '1..', '.11'],
  P: ['11.', '1.1', '11.', '1..', '1..'],
  B: ['11.', '1.1', '11.', '1.1', '11.'],
  R: ['11.', '1.1', '11.', '1.1', '1.1'],
  M: ['1...1', '11.11', '1.1.1', '1...1', '1...1'],
  '0': ['111', '1.1', '1.1', '1.1', '111'],
  '1': ['.1.', '11.', '.1.', '.1.', '111'],
  '6': ['111', '1..', '111', '1.1', '111'],
  '7': ['111', '..1', '..1', '.1.', '.1.'],
  '+': ['...', '.1.', '111', '.1.', '...'],
}
/** How wide a word in tiny capitals is, px (M and W are five across, the rest three, a pixel between). */
export function tinyWidth(word: string): number {
  let w = 0
  for (const ch of word) {
    const r = LETTERS[ch]
    if (r) w += r[0]!.length + 1
  }
  return Math.max(0, w - 1)
}

/** A word in tiny capitals (only what HONK, AWOO, YUM, CHOMP, BURP, 67 and +1000 need). */
export function tinyText(g: Pen, word: string, x: number, y: number, c: string): void {
  let cx = x
  for (const ch of word) {
    const r = LETTERS[ch]
    if (!r) continue
    g.art(
      r.map((s) => s.replace(/1/g, 'c')),
      { c },
      cx,
      y,
      0,
      0,
    )
    cx += r[0]!.length + 1
  }
}
