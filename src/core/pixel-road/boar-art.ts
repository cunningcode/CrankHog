// The boars' pictures on the Pixel Road (core/hogbucks/boars.ts), after the
// approved mockup's boar (hogbucks-mockup/scene2d/boar.ts): drawn from a
// skeleton (the rump, barrel and shoulder hump as ellipses, a heavy wedge of a
// head, two-bone legs on a rotary gallop) and ringed in the brand's Night, the
// way the road's riders are. Every pose a chase needs is baked once, the first
// time a size is drawn, so a frame costs nothing but blits: a six-frame gallop
// with flapping ears, the lunge with its jaw open, the headbutt, the skid,
// sitting panting with its tongue out, flopped on its back kicking, and the
// smug trot off with a coin. Four sizes share the rig, with their own marks:
// a round, striped piglet with no tusks yet, the wild boar, a grey razorback
// with a bristly mohawk ridge and a scar, and the Hogfather, twice the size,
// with gold rings on his tusks and a tiny crown. A bigger sibling ("Gary's
// brother, Gareth") is its size a step bigger and a shade darker.
//
// Brown, dark brown and grey only: a boar is never pink, which is Sir Loin's
// alone (a test checks every colour here). The hedge it bursts out of, the
// rasher a bacon decoy throws and the name tag are here too.
import { hex, mix, type Pixel } from './color'
import { BRAND } from './palettes'
import type { Block } from './props'
import type { BoarSize } from '../hogbucks/boars'

const C = (c: string): Pixel => hex(c) >>> 0
const NIGHT = C(BRAND.night)
const TAU = Math.PI * 2

/** A picture with its anchor (the snout's tip, level with the hooves on the road) inside it, and the points that matter. */
export interface BoarFrame extends Block {
  /** The anchor: the snout's front, on the ground line. */
  ax: number
  ay: number
  /** The eye, the mouth's front and the top of the head, relative to the anchor (for red eyes, the coin, the tag). */
  eye: readonly [number, number]
  mouth: readonly [number, number]
  top: readonly [number, number]
  /** The back end, relative to the anchor (the rump, where dust kicks up). */
  rear: number
  /** A near hoof is down on this frame (dust, a shake). */
  down: boolean
}

interface Kit {
  s: number
  body: Pixel
  shade: Pixel
  hi: Pixel
  mane: Pixel
  snout: Pixel
  hoof: Pixel
  tusk: Pixel
  far: Pixel
  stripe: Pixel | 0
}

/** The boars' hides by size, as colours: the Pixel Road's and the 3D boars' alike (features/journeys/rider/boars-3d.ts). */
export const BOAR_PALETTE: Readonly<Record<BoarSize, { body: string; shade: string; hi: string; mane: string; snout: string; hoof: string; tusk: string; far: string; stripe: string | null }>> = {
  piglet: { body: '#9a6c44', shade: '#74502f', hi: '#ba8d5f', mane: '#5a3c24', snout: '#4a3a32', hoof: '#2a1e18', tusk: '#f2ecd8', far: '#6a4a2c', stripe: '#dcc195' },
  wild: { body: '#6e4b30', shade: '#4b321f', hi: '#8f6847', mane: '#2e2018', snout: '#3e302a', hoof: '#211812', tusk: '#f2ecd8', far: '#432c1b', stripe: null },
  razorback: { body: '#5f5852', shade: '#423c37', hi: '#7d756d', mane: '#221d1a', snout: '#383230', hoof: '#1d1916', tusk: '#f4efe0', far: '#3a3430', stripe: null },
  hogfather: { body: '#403a37', shade: '#2b2725', hi: '#625a55', mane: '#1a1716', snout: '#2e2826', hoof: '#161312', tusk: '#f4f1e6', far: '#262220', stripe: null },
}
/** How big each size is drawn, the wild boar a little bigger than a bike. */
const SCALE: Readonly<Record<BoarSize, number>> = { piglet: 0.72, wild: 1.1, razorback: 1.32, hogfather: 2 }

const kitOf = (size: BoarSize): Kit => {
  const p = BOAR_PALETTE[size]
  return { s: SCALE[size], body: C(p.body), shade: C(p.shade), hi: C(p.hi), mane: C(p.mane), snout: C(p.snout), hoof: C(p.hoof), tusk: C(p.tusk), far: C(p.far), stripe: p.stripe ? C(p.stripe) : 0 }
}
const KITS: Readonly<Record<BoarSize, Kit>> = { piglet: kitOf('piglet'), wild: kitOf('wild'), razorback: kitOf('razorback'), hogfather: kitOf('hogfather') }

/** How much bigger a sibling is than the boar it came for. */
const SIBLING_SCALE = 1.22

export const INK = {
  mouth: '#3a1410',
  tongue: '#7a2a1c',
  tongueDark: '#5a1e14',
  eye: '#1b1d22',
  glint: '#f4f4f0',
  red: '#f05a1a',
  redHot: '#ffb27a',
  gold: '#f2c230',
  goldDark: '#b8862b',
  scar: '#c9b8a8',
  steam: '#eef2f6',
  dust: '#e8d2a8',
  hedge: '#3f6b2e',
  hedgeDark: '#2c4d20',
  hedgeLight: '#5f8f3a',
  bacon: '#9a4a26',
  baconDark: '#6e3018',
  baconFat: '#ecd3a4',
  tag: '#2a2f3c',
  tagEdge: '#c9ccd1',
  tagText: '#f4f4f0',
} as const

/** Every colour a boar and its props are drawn in, for the test that keeps them all clear of Sir Loin's pink. */
export function boarColours(): Pixel[] {
  const out: Pixel[] = Object.values(INK).map(C)
  for (const k of Object.values(KITS)) out.push(k.body, k.shade, k.hi, k.mane, k.snout, k.hoof, k.tusk, k.far, ...(k.stripe ? [k.stripe] : []))
  for (const k of Object.values(KITS)) out.push(...sibling(k).map((x) => x))
  return out
}
const sibling = (k: Kit): Pixel[] => [mix(k.body, NIGHT, 0.18) >>> 0, mix(k.shade, NIGHT, 0.18) >>> 0, mix(k.hi, NIGHT, 0.18) >>> 0]

// The sheet a boar is drawn on ------------------------------------------------------------------------------------------

const SW = 128
const SH = 80
/** Where the rig's origin (the snout's front at the ground) sits on the sheet. */
const OX = 92
const OY = 72

class Sheet {
  readonly px = new Uint32Array(SW * SH)
  // the rig: scale, rotation about a pivot, squash, then where the origin goes
  private s = 1
  private cs = 1
  private sn = 0
  private sx = 1
  private sy = 1
  private pvx = 0
  private pvy = 0
  private dx = 0
  private dy = 0
  private flipY = false
  tx = 0
  ty = 0

  rig(s: number, rot: number, sx: number, sy: number, pvx: number, pvy: number, dx: number, dy: number, flipY = false): void {
    this.s = s
    this.cs = Math.cos(rot)
    this.sn = Math.sin(rot)
    this.sx = sx
    this.sy = sy
    this.pvx = pvx
    this.pvy = pvy
    this.dx = dx
    this.dy = dy
    this.flipY = flipY
  }

  /** A rig point to the sheet, into tx, ty. */
  T(x: number, y: number): void {
    let px = (x - this.pvx) * this.sx
    let py = (this.flipY ? -(y - this.pvy) : y - this.pvy) * this.sy
    const rx = px * this.cs - py * this.sn
    const ry = px * this.sn + py * this.cs
    px = (rx + this.pvx) * this.s
    py = (ry + this.pvy) * this.s
    this.tx = OX + this.dx + px
    this.ty = OY + this.dy + py
  }

  set(x: number, y: number, c: Pixel): void {
    const X = Math.round(x)
    const Y = Math.round(y)
    if (X < 0 || Y < 0 || X >= SW || Y >= SH) return
    this.px[Y * SW + X] = c
  }

  /** A filled polygon in rig units. */
  poly(pts: readonly (readonly [number, number])[], c: Pixel): void {
    const xs: number[] = []
    const ys: number[] = []
    for (const [x, y] of pts) {
      this.T(x, y)
      xs.push(this.tx)
      ys.push(this.ty)
    }
    const y0 = Math.floor(Math.min(...ys))
    const y1 = Math.ceil(Math.max(...ys))
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5
      const hits: number[] = []
      for (let i = 0; i < xs.length; i++) {
        const j = (i + 1) % xs.length
        const ya = ys[i]!
        const yb = ys[j]!
        if ((ya <= cy && cy < yb) || (yb <= cy && cy < ya)) hits.push(xs[i]! + ((cy - ya) / (yb - ya)) * (xs[j]! - xs[i]!))
      }
      hits.sort((a, b) => a - b)
      for (let k = 0; k + 1 < hits.length; k += 2) for (let x = Math.round(hits[k]!); x < Math.round(hits[k + 1]!); x++) this.set(x, y, c)
    }
  }

  /** A filled ellipse in rig units (turned `a` radians). */
  ell(cx: number, cy: number, rx: number, ry: number, c: Pixel, a = 0): void {
    const pts: [number, number][] = []
    const n = 18
    for (let i = 0; i < n; i++) {
      const t = (i / n) * TAU
      const x = Math.cos(t) * rx
      const y = Math.sin(t) * ry
      pts.push([cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)])
    }
    this.poly(pts, c)
  }

  /** A line `th` sheet pixels thick between rig points. */
  line(x0: number, y0: number, x1: number, y1: number, c: Pixel, th = 1): void {
    this.T(x0, y0)
    const ax = this.tx
    const ay = this.ty
    this.T(x1, y1)
    this.sline(ax, ay, this.tx, this.ty, c, th)
  }

  /** A line between sheet points. */
  sline(ax: number, ay: number, bx: number, by: number, c: Pixel, th = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))
    const w = Math.max(1, Math.round(th))
    const o = Math.floor((w - 1) / 2)
    for (let k = 0; k <= n; k++) {
      const x = Math.round(ax + ((bx - ax) * k) / n) - o
      const y = Math.round(ay + ((by - ay) * k) / n) - o
      for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
    }
  }

  /** A dot at a rig point. */
  dot(x: number, y: number, c: Pixel): void {
    this.T(x, y)
    this.set(this.tx, this.ty, c)
  }

  /** A ring of Night round everything drawn so far. */
  outline(): void {
    const src = this.px.slice()
    for (let y = 0; y < SH; y++)
      for (let x = 0; x < SW; x++) {
        if (src[y * SW + x]! >>> 24 !== 0) continue
        let near = false
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const X = x + dx
          const Y = y + dy
          if (X >= 0 && Y >= 0 && X < SW && Y < SH && src[Y * SW + X]! >>> 24 !== 0) near = true
        }
        if (near) this.px[y * SW + x] = NIGHT
      }
  }

  /** Cropped to what's drawn, the anchor at the origin. */
  crop(points: { eye: [number, number]; mouth: [number, number]; top: [number, number]; rear: number; down: boolean }): BoarFrame {
    let x0 = SW
    let y0 = SH
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < SH; y++)
      for (let x = 0; x < SW; x++)
        if (this.px[y * SW + x]! >>> 24 !== 0) {
          if (x < x0) x0 = x
          if (y < y0) y0 = y
          if (x > x1) x1 = x
          if (y > y1) y1 = y
        }
    if (x1 < 0) return { w: 1, h: 1, px: new Uint32Array(1), ax: 0, ay: 0, eye: [0, 0], mouth: [0, 0], top: [0, 0], rear: 0, down: false }
    const w = x1 - x0 + 1
    const h = y1 - y0 + 1
    const px = new Uint32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = this.px[(y + y0) * SW + x + x0]!
    const rel = (p: [number, number]): [number, number] => [Math.round(p[0] - OX), Math.round(p[1] - OY)]
    return { w, h, px, ax: OX - x0, ay: OY - y0, eye: rel(points.eye), mouth: rel(points.mouth), top: rel(points.top), rear: Math.round(points.rear - OX), down: points.down }
  }
}

// The rig -------------------------------------------------------------------------------------------------------------

/** What the boar is doing in a pose. */
export type BoarMode = 'run' | 'lunge' | 'butt' | 'skid' | 'sit' | 'flop' | 'trot'

/** The rotary gallop's six frames: how far the body rises, and how it stretches along. */
const RISE = [1, 2.4, 3, 2, 1, 0]
const STRETCH = [0.97, 1.06, 1.1, 1.02, 0.95, 0.91]
/** The near ear's flap over the six frames. */
const FLAP = [0, -1, -1.6, -0.8, 0.6, 1]

const mod1 = (v: number): number => v - Math.floor(v)

/** The three body ellipses: rump, barrel and shoulder hump (cx, cy, rx, ry). */
const BODY: readonly (readonly [number, number, number, number])[] = [
  [-7.5, -12.5, 6.5, 5.3],
  [-1, -12.6, 10, 5.4],
  [5, -14, 6.8, 6.6],
]
function topAt(x: number, lift: number): number {
  let best = 0
  for (const [cx, cy, rx, ry] of BODY) {
    const u = (x - cx) / rx
    if (u <= -1 || u >= 1) continue
    best = Math.min(best, cy - lift - ry * Math.sqrt(1 - u * u))
  }
  return best
}

/** A leg's knee for a hip and a hoof, bones `a` and `b` long; a hind leg's hock bends back. */
function knee(jx: number, jy: number, fx: number, fy: number, a: number, b: number, back: boolean): [number, number] {
  const dx = fx - jx
  const dy = fy - jy
  const d = Math.max(1e-3, Math.min(Math.hypot(dx, dy), a + b - 1e-3))
  const th = Math.atan2(dy, dx)
  const al = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))))
  const t = back ? th + al : th - al
  return [jx + Math.cos(t) * a, jy + Math.sin(t) * a]
}

/**
 * Draws one pose and bakes it: `f` is the frame within the mode (the gallop's 0 to 5, the trot's 0 to 3, a pant's or a
 * kick's 0 or 1). The rig faces right, the snout's front at the origin on the ground line.
 */
function bakePose(size: BoarSize, big: boolean, mode: BoarMode, f: number): BoarFrame {
  const k0 = KITS[size]
  const sib = big ? sibling(k0) : null
  // (the Hogfather's sibling only a little bigger: he's twice the size already)
  const k: Kit = sib ? { ...k0, body: sib[0]!, shade: sib[1]!, hi: sib[2]!, s: k0.s * (size === 'hogfather' ? 1.1 : SIBLING_SCALE) } : k0
  const sh = new Sheet()
  const pig = size === 'piglet'
  const hs = pig ? -3.2 : 0
  // the rig's origin is the snout (x = 20 + hs in body units), so the whole body sits left of it
  const nose = 20 + hs
  let rise = 0
  let sx = 1
  let rot = 0
  let pvx = -1
  let pvy = -10
  let dy = 0
  let flip = false
  let open = 0
  let tongue = 0
  let headDip = 0
  let down = false
  if (mode === 'run' || mode === 'lunge') {
    const g = f % 6
    rise = RISE[g]!
    sx = STRETCH[g]! * (mode === 'lunge' ? 1.12 : 1)
    rot = mode === 'lunge' ? 0.1 : 0
    open = mode === 'lunge' ? (f % 2 === 0 ? 0.8 : 0.4) : 0
    down = g === 0 || g === 4
  } else if (mode === 'butt') {
    rot = 0.22
    headDip = 2
    sx = 1.08
    down = true
  } else if (mode === 'trot') {
    rise = f % 2 === 0 ? 1 : 0
    rot = -0.06
    down = f % 2 === 1
  } else if (mode === 'skid') {
    rot = -0.24
    pvx = -8
    pvy = 0
  } else if (mode === 'sit') {
    rot = -0.46
    pvx = -9
    pvy = 0
    tongue = f === 1 ? 1 : 0.6
    open = 0.5
  } else if (mode === 'flop') {
    flip = true
    pvy = -10
    dy = -2 * k.s
    tongue = 1
    open = 0.4
  }
  const SY = mode === 'run' || mode === 'lunge' ? 2 - sx : 1
  sh.rig(k.s, rot, sx, SY, pvx, pvy, -nose * k.s, dy, flip)
  const rb = rise + 2.5

  // where each hoof is (rig units): front near, front far, rear near, rear far
  const jxF = 6
  const jxR = -8
  const jyF = -10.5 - rise
  const jyR = -11 - rise
  const L1 = 5.8
  const L2 = 5.6
  const H = [0, 0, 0, 0, 0, 0, 0, 0]
  if (mode === 'run' || mode === 'lunge' || mode === 'butt') {
    const pf = mode === 'butt' ? 0.1 : (f % 6) / 6
    for (let i = 0; i < 4; i++) {
      const front = i < 2
      const q = mod1(pf - (i % 2 === 1 ? 0.08 : 0))
      const A = front ? Math.cos(TAU * (q - 0.375)) : Math.cos(TAU * (q - 0.875))
      const contact = front ? mod1(q - 0.45) < 0.25 : mod1(q - 0.85) < 0.27
      const swing = front ? mod1(q - 0.7) / 0.75 : mod1(q - 0.12) / 0.73
      const lift = contact ? 0 : Math.sin(Math.PI * Math.min(1, swing))
      H[i * 2] = (front ? jxF : jxR) + A * 5.6
      H[i * 2 + 1] = contact ? 0 : -(1.5 + 5 * lift)
    }
  } else if (mode === 'trot') {
    for (let i = 0; i < 4; i++) {
      const front = i < 2
      const diag = i === 0 || i === 3
      const q = mod1(f / 4 + (diag ? 0 : 0.5))
      const contact = q < 0.5
      H[i * 2] = (front ? jxF : jxR) + Math.cos(TAU * q) * 3.8
      H[i * 2 + 1] = contact ? 0 : -(1 + 4 * Math.sin(Math.PI * ((q - 0.5) / 0.5)))
    }
  } else if (mode === 'skid') {
    H.splice(0, 8, jxF + 7.5, 0, jxF + 6, 0, jxR + 5, 0, jxR + 3.5, 0)
  } else if (mode === 'flop') {
    const w = f === 0 ? 1 : -1
    H.splice(0, 8, jxF + 3 + w * 2.5, 1.5, jxF + 5 - w * 2, 0.5, jxR - 3 - w * 2.5, 1.5, jxR - 5 + w * 1.5, 0.5)
  } else if (mode === 'sit') {
    H.splice(0, 8, jxF + 1, 0, jxF, 0, jxR + 9, 0, jxR + 8, 0)
  }
  const leg = (i: number, col: Pixel, top: number, bot: number) => {
    const front = i < 2
    const jx = front ? jxF + (i === 1 ? -1.5 : 0) : jxR + (i === 3 ? 1.5 : 0)
    const jy = front ? jyF : jyR
    const hx = H[i * 2]!
    const hy = H[i * 2 + 1]!
    const [kx, ky] = knee(jx, jy, hx, hy, L1, L2, !front)
    const th = (v: number) => Math.max(1, Math.round(v * k.s * 0.9))
    sh.line(jx, jy, kx, ky, col, th(top))
    sh.line(kx, ky, hx, hy - 0.8, col, th(bot))
    sh.line(hx - 0.6, hy - 0.4, hx + 0.9, hy - 0.4, k.hoof, th(bot))
  }

  // far side first: the far legs, the curly tail, the far ear
  leg(1, k.far, 2.4, 1.6)
  leg(3, k.far, 2.8, 1.6)
  {
    const tx0 = -12.5
    const ty0 = -12 - rb
    const a = 2.6 + (mode === 'trot' ? (f % 2 === 0 ? 0.5 : -0.5) : 0)
    const ex = tx0 + Math.cos(a) * 3.5
    const ey = ty0 - Math.sin(a) * 3.5
    sh.line(tx0, ty0, ex, ey, k.shade, Math.max(1, Math.round(k.s)))
    sh.line(ex, ey, ex - 1, ey - 1.5, k.mane, Math.max(1, Math.round(k.s)))
  }
  sh.poly(
    [
      [6.6, -17 - rb],
      [9.6, -16.4 - rb],
      [5.6, -21.6 - rb],
    ],
    k.far,
  )

  // the body: the shade first, the lit body a little higher, so the belly keeps a shaded rim (a piglet's rounder)
  const ry = pig ? 1.22 : 1
  const rx = pig ? 0.86 : 1
  const up = (ry - 1) * 4
  sh.ell(-7 * rx, -10 - rb - up, 6.5 * rx, 5.5 * ry, k.shade)
  sh.ell(-1, -10 - rb - up, 10 * rx, 5.5 * ry, k.shade)
  sh.ell(5 * rx, -11.5 - rb - up, 6.5 * rx, 6.5 * ry, k.shade)
  sh.ell(-7 * rx, -10.8 - rb - up, 6.2 * rx, 4.8 * ry, k.body)
  sh.ell(-1, -10.9 - rb - up, 9.6 * rx, 4.7 * ry, k.body)
  sh.ell(5 * rx, -12.2 - rb - up, 6.2 * rx, 5.8 * ry, k.body)
  if (mode === 'flop') sh.ell(-1, -8.6 - rb, 8, 2, k.hi)
  sh.ell(4, -15.2 - rb, 3.8, 1.4, k.hi)
  sh.ell(-8, -13.6 - rb, 3.4, 1.1, k.hi)
  if (k.stripe) for (const yy of [-12.5, -10, -7.5]) for (let xx = -10; xx <= 7; xx++) if ((xx + 20) % 6 < 4) sh.dot(xx, yy - rb, k.stripe)

  // the bristles along the back; the razorback's (and the Hogfather's) a mohawk ridge
  const ridge = size === 'razorback' || size === 'hogfather'
  if (!pig)
    for (let xx = -11; xx <= 9; xx++) {
      const top = topAt(xx, rise)
      if (top >= 0) continue
      const tall = ridge ? (xx % 2 === 0 ? 2.8 : 1.3) * (xx > -6 ? 1 : 0.6) : xx % 2 === 0 ? 1 : 0.4
      sh.line(xx, top - 2.5 + 0.4, xx - 0.5, top - 2.5 - tall, k.mane, 1)
    }

  // the head: the upper head and snout as a wedge, then the jaw (hinged at the cheek, open for a lunge or a pant)
  const hd = headDip
  sh.poly(
    [
      [5, -17.4 - rb + hd],
      [10.5, -16 - rb + hd],
      [16.5 + hs, -11.4 - rb + hd],
      [19.4 + hs, -8.8 - rb + hd],
      [20 + hs, -6.6 - rb + hd],
      [11, -6.6 - rb + hd],
      [5, -8.4 - rb],
    ],
    k.body,
  )
  sh.ell(12, -12.5 - rb + hd, 3, 1.5, k.hi, -0.5)
  if (open > 0.05) {
    const ja = open * 0.6
    const hx0 = 10.5
    const hy0 = -6.4 - rb + hd
    const jaw = (px: number, py: number): [number, number] => {
      const dx = px - hx0
      const dy2 = py - rb + hd - hy0
      return [hx0 + dx * Math.cos(ja) - dy2 * Math.sin(ja), hy0 + dx * Math.sin(ja) + dy2 * Math.cos(ja)]
    }
    const tip = jaw(18.4 + hs, -4.8)
    sh.poly(
      [
        [11, -6.7 - rb + hd],
        [19.4 + hs, -6.7 - rb + hd],
        [tip[0] + 0.6, tip[1] - 0.6],
      ],
      C(INK.mouth),
    )
    sh.poly([jaw(10, -6.6), jaw(18.2 + hs, -6.4), jaw(17.4 + hs, -4.4), jaw(10.5, -4.8)], k.shade)
    if (tongue > 0) sh.poly([jaw(15.2 + hs, -5.4), jaw(17.6 + hs, -5.6), jaw(18 + hs + 0.3 * tongue, -4.2 + tongue * 1.6), jaw(16 + hs, -3.8 + tongue * 1.3)], C(INK.tongue))
  } else
    sh.poly(
      [
        [10, -6.6 - rb + hd],
        [18.4 + hs, -6.4 - rb + hd],
        [17.4 + hs, -4.4 - rb + hd],
        [10.5, -4.8 - rb + hd],
      ],
      k.shade,
    )
  // the snout's flat end, and the tusks curving up in front of the jaw (a piglet has none yet)
  sh.ell(18.9 + hs, -6.9 - rb + hd, 1.3, 2.1, k.snout)
  if (!pig) {
    sh.line(16, -5.2 - rb + hd, 16.8, -7.6 - rb + hd, k.tusk, k.s >= 1.9 ? 2 : 1)
    sh.dot(16.3, -8.5 - rb + hd, k.tusk)
  }
  // the near ear, flapping with the stride
  const flap = mode === 'run' || mode === 'lunge' ? FLAP[f % 6]! : mode === 'sit' ? (f === 1 ? 0.5 : -0.5) : 0
  sh.poly(
    [
      [8.2, -16.4 - rb + hd],
      [11.6, -15.3 - rb + hd],
      [7 - flap * 0.7, -22.6 - rb + hd + flap * 1.2],
    ],
    k.body,
  )
  // the near legs over the body
  leg(0, k.shade, 2.6, 1.8)
  leg(2, k.shade, 3.2, 1.8)
  // the Hogfather's tiny crown
  if (size === 'hogfather') {
    sh.T(9.2, -18.6 - rb + hd)
    const cx = Math.round(sh.tx)
    const cy = Math.round(sh.ty)
    const gold = C(INK.gold)
    for (let x = -3; x <= 3; x++) sh.set(cx + x, cy, gold)
    for (let x = -3; x <= 3; x++) sh.set(cx + x, cy - 1, gold)
    for (const x of [-3, 0, 3]) {
      sh.set(cx + x, cy - 2, gold)
      sh.set(cx + x, cy - 3, gold)
    }
  }
  sh.outline()

  // details over the outline, so they stay crisp: the eye, the nostrils, the razorback's scar, the Hogfather's gold
  sh.T(12.6, -12.6 - rb + hd)
  const eye: [number, number] = [sh.tx, sh.ty]
  const bigEye = k.s >= 1.9
  const ex = Math.round(eye[0])
  const ey = Math.round(eye[1])
  const E = C(INK.eye)
  const G = C(INK.glint)
  if (mode === 'flop' || mode === 'skid') {
    // eyes screwed shut: a skid's effort, or flopped out
    sh.sline(ex - 1, ey, ex + 1, ey + (mode === 'flop' ? 0 : 1), E, 1)
  } else if (pig) {
    sh.set(ex - 1, ey - 1, E)
    sh.set(ex, ey - 1, E)
    sh.set(ex - 1, ey, E)
    sh.set(ex, ey, E)
    sh.set(ex - 1, ey - 1, G)
  } else {
    for (let j = 0; j < (bigEye ? 2 : 1); j++) for (let i = 0; i < (bigEye ? 2 : 1); i++) sh.set(ex + i, ey + j, E)
    sh.set(ex + (bigEye ? 2 : 1), ey - 1, G)
  }
  sh.dot(19.5 + hs, -7.6 - rb + hd, NIGHT)
  if (k.s >= 1) sh.dot(19.5 + hs, -5.9 - rb + hd, NIGHT)
  if (size === 'razorback') sh.line(11, -15 - rb + hd, 14.5, -10.5 - rb + hd, C(INK.scar), 1)
  if (size === 'hogfather') {
    sh.dot(16.3, -6.2 - rb + hd, C(INK.gold))
    sh.dot(16.6, -7.2 - rb + hd, C(INK.goldDark))
    sh.T(9.2, -18.6 - rb + hd)
    sh.set(Math.round(sh.tx), Math.round(sh.ty) - 1, C(INK.red))
  }
  sh.T(19.2 + hs, -5.6 - rb + hd)
  const mouth: [number, number] = [sh.tx, sh.ty]
  sh.T(8, -22 - rb + hd)
  const top: [number, number] = [sh.tx, sh.ty]
  sh.T(-14, -12)
  return sh.crop({ eye, mouth, top, rear: sh.tx, down })
}

// The baked frames ---------------------------------------------------------------------------------------------------

export interface BoarFrames {
  run: readonly BoarFrame[]
  lunge: readonly BoarFrame[]
  butt: BoarFrame
  trot: readonly BoarFrame[]
  skid: BoarFrame
  sit: readonly BoarFrame[]
  flop: readonly BoarFrame[]
}

const baked = new Map<string, BoarFrames>()

/** Every pose of a size (a sibling's, a step bigger and darker, with `big`), baked the first time it's asked for. */
export function boarFrames(size: BoarSize, big = false): BoarFrames {
  const key = `${size}:${big ? 1 : 0}`
  let f = baked.get(key)
  if (!f) {
    f = {
      run: [0, 1, 2, 3, 4, 5].map((i) => bakePose(size, big, 'run', i)),
      lunge: [0, 1].map((i) => bakePose(size, big, 'lunge', i)),
      butt: bakePose(size, big, 'butt', 0),
      trot: [0, 1, 2, 3].map((i) => bakePose(size, big, 'trot', i)),
      skid: bakePose(size, big, 'skid', 0),
      sit: [0, 1].map((i) => bakePose(size, big, 'sit', i)),
      flop: [0, 1].map((i) => bakePose(size, big, 'flop', i)),
    }
    baked.set(key, f)
  }
  return f
}

/** All of a size's frames in one list, for the tests. */
export const allFrames = (f: BoarFrames): BoarFrame[] => [...f.run, ...f.lunge, f.butt, ...f.trot, f.skid, ...f.sit, ...f.flop]

// The props ------------------------------------------------------------------------------------------------------------

function bakeRows(rows: readonly string[], pal: Readonly<Record<string, string>>, ring = true): Block {
  const pad = ring ? 1 : 0
  const w = Math.max(...rows.map((r) => r.length)) + pad * 2
  const h = rows.length + pad * 2
  const px = new Uint32Array(w * h)
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]!]
      if (c) px[(j + pad) * w + i + pad] = C(c)
    }
  })
  if (ring) {
    const src = px.slice()
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (src[y * w + x]! >>> 24 !== 0) continue
        if ((x > 0 && src[y * w + x - 1]! >>> 24) || (x < w - 1 && src[y * w + x + 1]! >>> 24) || (y > 0 && src[(y - 1) * w + x]! >>> 24) || (y < h - 1 && src[(y + 1) * w + x]! >>> 24)) px[y * w + x] = NIGHT
      }
  }
  return { w, h, px }
}

/** The hedge at the roadside a boar bursts out of: a low, round hedge, dark inside where eyes can glint. */
export const HEDGE: Block = bakeRows(
  [
    '......llgll.......',
    '...lllgggggll.....',
    '..lgggggdgggglll..',
    '.lggdggddddggggll.',
    'lgggdddddddddggggl',
    'lggddddddddddddggl',
    'gggddddddddddddggg',
    'ggdddddddddddddddg',
    'gggddddddddddddggg',
    '.gggggggggggggggg.',
  ],
  { l: INK.hedgeLight, g: INK.hedge, d: INK.hedgeDark },
)
/** Where in the hedge eyes glint, from its top left. */
export const HEDGE_EYES: readonly [number, number] = [8, 6]

/** A rasher of bacon (a bacon decoy), wavy, a crisp red-brown with its fat in a cream stripe: never pink. */
export const RASHER: Block = bakeRows(['.bbffbbbf..', 'bbffbbbffbb', 'dbbffbbbffd', '.ddbbffbbd.'], { b: INK.bacon, f: INK.baconFat, d: INK.baconDark })

/** A puff of steam from the snout, two sizes. */
export const STEAM: readonly Block[] = [bakeRows(['ss', 'ss'], { s: INK.steam }, false), bakeRows(['.ss.', 'ssss', '.ss.'], { s: INK.steam }, false)]
