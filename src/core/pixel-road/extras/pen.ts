// The pen the wardrobe's extras are drawn with (hats, swords, pets, trails):
// four layers round the rider, the way the approved mockups drew them. `back`
// and `front` are solid and get the Night outline; `backfx` and `fx` are glows,
// sparks and beams, see-through and never outlined. The rider's sprite goes
// between the back two and the front two (compose.ts).
//
// Coordinates are the rider's own (x forward, y up the screen negative, the
// road under the wheels at 0). Things on the rider or the bike are `attached`:
// tilted with the road round the wheels' contact, lifted with a standing
// rider's bob, and moved with the standing pose (`offset`); their shapes stay
// square to the screen, so pixel art never shears. Pets and trails are in the
// world: level, with the road's height behind the rider from `ground`.
import { alpha, blue, green, hex, pack, red, type Pixel } from '../color'
import { BRAND } from '../palettes'
import { doubled, doublingsFor } from './smooth'

/**
 * `pet` and `petfx` hold a pet grown by treats, drawn behind the rider (`behind`) on layers of its own, so what's cleared
 * of it where other riders are (frame.ts) never touches the rider's own cape or wings.
 */
export type Layer = 'back' | 'backfx' | 'front' | 'fx' | 'pet' | 'petfx'
export const LAYERS: readonly Layer[] = ['pet', 'petfx', 'back', 'backfx', 'front', 'fx']
/** Solid layers, outlined in Night. */
const OUTLINED: readonly Layer[] = ['pet', 'back', 'front']

export type Vec = readonly [number, number]
/** A colour: #rrggbb, #rrggbbaa, or a packed pixel. */
export type Ink = string | Pixel

const NIGHT = hex(BRAND.night) >>> 0
const INKS = new Map<string, number>()
/** A colour as a packed pixel, alpha and all. */
export function ink(c: Ink): number {
  if (typeof c === 'number') return c >>> 0
  let v = INKS.get(c)
  if (v === undefined) {
    const a = c.length >= 9 ? parseInt(c.slice(7, 9), 16) : 255
    v = (hex(c.slice(0, 7)) & 0xffffff) + a * 0x1000000
    INKS.set(c, v)
  }
  return v
}
/** A colour at some opacity, 0 to 1. */
export const fade = (c: string, a: number): string =>
  c.slice(0, 7) +
  Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0')

/** The space the layers cover round the rider, rider px: wide enough behind for a rainbow, high enough for a column of light. */
export const EXTENT = { x0: -170, x1: 100, y0: -110, y1: 12 } as const

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export class Pen {
  readonly w: number
  readonly h: number
  /** Where the rider's anchor sits in the layers. */
  readonly ox: number
  readonly oy: number
  readonly layers: Record<Layer, Uint32Array>
  /** What each layer has drawn on, so clearing, outlining and copying stay small. */
  readonly drawn: Record<Layer, Box>
  private cur: Uint32Array
  private box: Box
  private cs = 1
  private sn = 0
  private lift = 0
  private dx = 0
  private dy = 0
  private attached = true
  /** The road's height a little behind or ahead, rider px up from the wheels' contact (positive is higher). */
  ground: (x: number) => number = () => 0
  /**
   * How far back what's drawn in the world starts, rider px (negative): a trail begins behind a bike longer than the
   * road bike (the tandem, the rickshaw's cab), not under it. Set round the trails only; `reset` puts it back to 0.
   */
  shiftX = 0
  /**
   * Where a pet's trick has taken it (pet-acts.ts), rider px, and whether it's facing the other way: what's drawn in the
   * world moves by `offX, offY`, and pixel art faces back. Set round the pet only; `reset` puts them back.
   */
  offX = 0
  offY = 0
  turned = false
  /**
   * Everything drawn goes behind the rider, onto the pet's own layers (`back` and `front` onto `pet`, in the order drawn,
   * `backfx` and `fx` onto `petfx`): a pet grown by treats, which would otherwise cover them. Set round the pet only;
   * `reset` puts it back.
   */
  behind = false
  /** Every colour drawn, for the tests (null when nobody's asking). */
  inks: Set<number> | null = null

  /** `extent` is the space the layers cover, in the pen's own coordinates (a picture's own pixels, for the avatar). */
  constructor(extent: { x0: number; x1: number; y0: number; y1: number } = EXTENT) {
    this.w = extent.x1 - extent.x0
    this.h = extent.y1 - extent.y0
    this.ox = -extent.x0
    this.oy = -extent.y0
    const n = this.w * this.h
    this.layers = { back: new Uint32Array(n), backfx: new Uint32Array(n), front: new Uint32Array(n), fx: new Uint32Array(n), pet: new Uint32Array(n), petfx: new Uint32Array(n) }
    this.drawn = { back: empty(), backfx: empty(), front: empty(), fx: empty(), pet: empty(), petfx: empty() }
    this.cur = this.layers.front
    this.box = this.drawn.front
  }

  /** Clears what was drawn last time, and sets the road's tilt (radians, nose up negative) and the rider's bob. */
  reset(tilt = 0, bob = 0): void {
    for (const l of LAYERS) {
      const b = this.drawn[l]
      if (b.x1 >= b.x0) for (let y = b.y0; y <= b.y1; y++) this.layers[l].fill(0, y * this.w + b.x0, y * this.w + b.x1 + 1)
      Object.assign(b, empty())
    }
    this.cs = Math.cos(tilt)
    this.sn = Math.sin(tilt)
    this.lift = bob
    this.shiftX = 0
    this.offX = 0
    this.offY = 0
    this.turned = false
    this.behind = false
    this.attach()
    this.use('front')
  }

  use(l: Layer): this {
    if (this.behind) l = l === 'front' || l === 'back' ? 'pet' : l === 'fx' || l === 'backfx' ? 'petfx' : l
    this.cur = this.layers[l]
    this.box = this.drawn[l]
    return this
  }

  /** Draws on the rider or the bike from here: tilted with the road, moved by `dx, dy` (the standing pose). */
  attach(dx = 0, dy = 0): this {
    this.attached = true
    this.dx = dx
    this.dy = dy
    return this
  }

  /** Draws in the world from here: level, where `ground` says the road is. */
  world(): this {
    this.attached = false
    return this
  }

  /** Where a rider-space point lands in the layers (fractional). */
  at(x: number, y: number): Vec {
    if (!this.attached) return [this.ox + x + this.shiftX + this.offX, this.oy + y + this.offY]
    const X = x + this.dx
    const Y = y + this.dy
    return [this.ox + X * this.cs - Y * this.sn, this.oy + X * this.sn + Y * this.cs - this.lift]
  }

  /** The rider-space point under a layer pixel: the inverse of `at`. */
  private back(px: number, py: number): Vec {
    const x = px - this.ox
    const y = py - this.oy
    if (!this.attached) return [x - this.shiftX - this.offX, y - this.offY]
    const Y = y + this.lift
    return [x * this.cs + Y * this.sn - this.dx, -x * this.sn + Y * this.cs - this.dy]
  }

  /** One pixel at a layer position, solid over what's there. */
  private put(X: number, Y: number, v: number): void {
    if (X < 0 || Y < 0 || X >= this.w || Y >= this.h || v >>> 24 === 0) return
    this.cur[Y * this.w + X] = v
    grow(this.box, X, Y)
    this.inks?.add(v & 0xffffff)
  }

  /** One pixel at a layer position that keeps the stronger of two see-through colours. */
  private putSoft(X: number, Y: number, v: number): void {
    if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) return
    const i = Y * this.w + X
    if ((this.cur[i] ?? 0) >>> 24 >= v >>> 24) return
    this.cur[i] = v
    grow(this.box, X, Y)
    this.inks?.add(v & 0xffffff)
  }

  dot(x: number, y: number, c: Ink): void {
    const [X, Y] = this.at(x, y)
    this.put(Math.round(X), Math.round(Y), ink(c))
  }

  /** A see-through dot at opacity `a`, kept only where nothing stronger is. */
  soft(x: number, y: number, c: string, a: number): void {
    if (a <= 0.01) return
    const [X, Y] = this.at(x, y)
    this.putSoft(Math.round(X), Math.round(Y), ink(fade(c, a)))
  }

  /** A filled rectangle from (x, y), a row of `w` at a time so a tilt leaves no gaps. */
  rect(x: number, y: number, w: number, h: number, c: Ink): void {
    for (let j = 0; j < h; j++) this.line(x, y + j, x + w - 1, y + j, c)
  }

  line(x0: number, y0: number, x1: number, y1: number, c: Ink, th = 1): void {
    const A = this.at(x0, y0)
    const B = this.at(x1, y1)
    this.rawLine(A[0], A[1], B[0], B[1], ink(c), th)
  }

  private rawLine(ax: number, ay: number, bx: number, by: number, v: number, th: number): void {
    let X0 = Math.round(ax)
    let Y0 = Math.round(ay)
    const X1 = Math.round(bx)
    const Y1 = Math.round(by)
    const dx = Math.abs(X1 - X0)
    const sx = X0 < X1 ? 1 : -1
    const dy = -Math.abs(Y1 - Y0)
    const sy = Y0 < Y1 ? 1 : -1
    let err = dx + dy
    const o = Math.floor((th - 1) / 2)
    for (let guard = 0; guard < 2000; guard++) {
      for (let j = 0; j < th; j++) for (let i = 0; i < th; i++) this.put(X0 - o + i, Y0 - o + j, v)
      if (X0 === X1 && Y0 === Y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        X0 += sx
      }
      if (e2 <= dx) {
        err += dx
        Y0 += sy
      }
    }
  }

  path(pts: readonly Vec[], c: Ink, th = 1): void {
    for (let i = 1; i < pts.length; i++) this.line(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1], c, th)
  }

  /** A filled disc, square to the screen. */
  disc(cx: number, cy: number, r: number, c: Ink): void {
    const [X, Y] = this.at(cx, cy)
    const v = ink(c)
    const R = Math.ceil(r)
    const x0 = Math.round(X)
    const y0 = Math.round(Y)
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r + 0.3) this.put(x0 + x, y0 + y, v)
  }

  /** A filled ellipse, square to the screen. */
  ell(cx: number, cy: number, rx: number, ry: number, c: Ink): void {
    const [X, Y] = this.at(cx, cy)
    const v = ink(c)
    const x0 = Math.round(X)
    const y0 = Math.round(Y)
    for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++)
      for (let x = -Math.ceil(rx); x <= Math.ceil(rx); x++) if ((x * x) / (rx * rx + 0.2) + (y * y) / (ry * ry + 0.2) <= 1) this.put(x0 + x, y0 + y, v)
  }

  /** An ellipse's outline; a see-through colour stays see-through, kept only where nothing stronger is. */
  ring(cx: number, cy: number, rx: number, ry: number, c: Ink, step = 0.04): void {
    const [X, Y] = this.at(cx, cy)
    const v = ink(c)
    const soft = v >>> 24 < 255
    let last = ''
    for (let a = 0; a < Math.PI * 2; a += step) {
      const x = Math.round(X + Math.cos(a) * rx)
      const y = Math.round(Y + Math.sin(a) * ry)
      const k = `${x},${y}`
      if (k === last) continue
      last = k
      if (soft) this.putSoft(x, y, v)
      else this.put(x, y, v)
    }
  }

  /** A filled polygon; `c` can be a colour for each pixel from its rider-space position. */
  poly(pts: readonly Vec[], c: Ink | ((x: number, y: number) => Ink)): void {
    const P = pts.map((p) => this.at(p[0], p[1]))
    const ys = P.map((p) => p[1])
    const flat = typeof c === 'function' ? null : ink(c)
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const yc = y + 0.5
      const xs: number[] = []
      for (let i = 0; i < P.length; i++) {
        const [x0, y0] = P[i]!
        const [x1, y1] = P[(i + 1) % P.length]!
        if ((y0 <= yc && yc < y1) || (y1 <= yc && yc < y0)) xs.push(x0 + ((yc - y0) / (y1 - y0)) * (x1 - x0))
      }
      xs.sort((a, b) => a - b)
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let x = Math.round(xs[k]!); x <= Math.round(xs[k + 1]!); x++) {
          if (flat !== null) this.put(x, y, flat)
          else {
            const [rx, ry] = this.back(x, y)
            this.put(x, y, ink((c as (x: number, y: number) => Ink)(Math.round(rx), Math.round(ry))))
          }
        }
    }
  }

  /** A soft round glow, strongest in the middle. */
  glow(cx: number, cy: number, r: number, c: string, a: number): void {
    const R = Math.ceil(r)
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const d = Math.hypot(x, y)
        if (d <= r) this.soft(cx + x, cy + y, c, a * (1 - d / r) * (1 - d / r))
      }
  }

  /** A stroke along a path, `th0` thick at the start to `th1` at the end. */
  taper(pts: readonly Vec[], c: Ink, th0: number, th1: number): void {
    const P = pts.map((p) => this.at(p[0], p[1]))
    const v = ink(c)
    for (let i = 1; i < P.length; i++) {
      const [x0, y0] = P[i - 1]!
      const [x1, y1] = P[i]!
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2))
      for (let k = 0; k <= n; k++) {
        const s = (i - 1 + k / n) / (P.length - 1)
        const r = Math.max(0.4, (th0 + (th1 - th0) * s) / 2)
        const cx = Math.round(x0 + ((x1 - x0) * k) / n)
        const cy = Math.round(y0 + ((y1 - y0) * k) / n)
        const R = Math.ceil(r)
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r + 0.3) this.put(cx + x, cy + y, v)
      }
    }
  }

  /**
   * Pixel art from rows of characters: (x, y) is where the art's (ax, ay) lands, '.' is clear, and `pal` names each
   * character's colour. Square to the screen; `flip` mirrors it; `k` draws each of its pixels k across (the avatar's
   * pets are twice the road's size), and `smooth` (or a `k` that isn't whole) smooths it up to that size instead.
   */
  art(rows: readonly string[], pal: Readonly<Record<string, Ink>>, x: number, y: number, ax: number, ay: number, flip = false, k = 1, smooth = false): void {
    const [X, Y] = this.at(x, y)
    const x0 = Math.round(X)
    const y0 = Math.round(Y)
    // a pet's trick turns its pixel art round in the world (never what's attached to the rider)
    if (this.turned && !this.attached) flip = !flip
    // a pet grown by treats, and its crown: smoothed up rather than blocky (smooth.ts), any size
    if ((smooth && k !== 1) || !Number.isInteger(k)) {
      this.smoothArt(rows, pal, X, Y, ax, ay, flip, k)
      return
    }
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j]!
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]!
        if (ch === '.' || ch === ' ') continue
        const c = pal[ch]
        if (c === undefined) continue
        const v = ink(c)
        const px = x0 + (flip ? ax - i : i - ax) * k
        const py = y0 + (j - ay) * k
        for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) this.put(px + dx, py + dy, v)
      }
    }
  }

  /**
   * `art` at any size `k`, smoothed (smooth.ts): doubled by Scale2x until it's at least that big, then sampled down to it,
   * so a pet four times its size has rounder edges rather than bigger blocks. The same box as `art` would fill.
   */
  private smoothArt(rows: readonly string[], pal: Readonly<Record<string, Ink>>, X: number, Y: number, ax: number, ay: number, flip: boolean, k: number): void {
    const n = doublingsFor(k)
    const g = doubled(rows, n)
    const f = 2 ** n / k
    const cols = g.w / 2 ** n
    const x0 = Math.round(X)
    const y0 = Math.round(Y)
    const left = flip ? x0 + (ax - cols + 1) * k : x0 - ax * k
    const top = y0 - ay * k
    // each palette's packed colours by character, kept (the palettes are the art's own constants)
    let inks = SMOOTH_INKS.get(pal)
    if (!inks) {
      inks = new Map<number, number>()
      SMOOTH_INKS.set(pal, inks)
    }
    const tx1 = Math.round(left + cols * k)
    const ty1 = Math.round(top + (g.h / 2 ** n) * k)
    for (let ty = Math.round(top); ty < ty1; ty++) {
      const v = Math.floor((ty + 0.5 - top) * f)
      if (v < 0 || v >= g.h) continue
      for (let tx = Math.round(left); tx < tx1; tx++) {
        let u = Math.floor((tx + 0.5 - left) * f)
        if (u < 0 || u >= g.w) continue
        if (flip) u = g.w - 1 - u
        const ch = g.cells[v * g.w + u]!
        if (!ch) continue
        let c = inks.get(ch)
        if (c === undefined) {
          const p = pal[String.fromCharCode(ch)]
          c = p === undefined ? 0 : ink(p)
          inks.set(ch, c)
        }
        if (c) this.put(tx, ty, c)
      }
    }
  }

  /**
   * Clears a layer inside rectangles of the frame (art px), for the rider's anchor at (X, Y): what's on the road behind
   * the rider never goes over someone else riding there.
   */
  clearIn(l: Layer, rects: readonly { x: number; y: number; w: number; h: number }[], X: number, Y: number): void {
    const px = this.layers[l]
    for (const r of rects) {
      const x0 = Math.max(0, Math.floor(r.x - X + this.ox))
      const y0 = Math.max(0, Math.floor(r.y - Y + this.oy))
      const x1 = Math.min(this.w, Math.ceil(r.x + r.w - X + this.ox))
      const y1 = Math.min(this.h, Math.ceil(r.y + r.h - Y + this.oy))
      for (let y = y0; y < y1; y++) px.fill(0, y * this.w + x0, Math.max(y * this.w + x0, y * this.w + x1))
    }
  }

  /** The Night outline round every solid shape on the outlined layers. */
  outline(): void {
    for (const l of OUTLINED) {
      const b = this.drawn[l]
      if (b.x1 < b.x0) continue
      const px = this.layers[l]
      const x0 = Math.max(0, b.x0 - 1)
      const x1 = Math.min(this.w - 1, b.x1 + 1)
      const y0 = Math.max(0, b.y0 - 1)
      const y1 = Math.min(this.h - 1, b.y1 + 1)
      const src = px.slice(y0 * this.w, (y1 + 1) * this.w)
      const solid = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && (src[(y - y0) * this.w + x] ?? 0) >>> 24 === 255
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          if ((src[(y - y0) * this.w + x] ?? 0) !== 0) continue
          if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) px[y * this.w + x] = NIGHT
        }
      Object.assign(b, { x0, y0, x1, y1 })
    }
  }
}

/** `Pen.art`'s smoothed pictures' colours, packed, by palette and character. */
const SMOOTH_INKS = new WeakMap<object, Map<number, number>>()

const empty = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })
function grow(b: Box, x: number, y: number): void {
  if (x < b.x0) b.x0 = x
  if (x > b.x1) b.x1 = x
  if (y < b.y0) b.y0 = y
  if (y > b.y1) b.y1 = y
}

/** Lays a layer over a frame's pixels with each pixel's own opacity, its anchor at (X, Y). */
export function layOver(dst: Uint32Array, dw: number, dh: number, pen: Pen, l: Layer, X: number, Y: number): void {
  const b = pen.drawn[l]
  if (b.x1 < b.x0) return
  const src = pen.layers[l]
  const left = X - pen.ox
  const top = Y - pen.oy
  for (let y = b.y0; y <= b.y1; y++) {
    const ty = top + y
    if (ty < 0 || ty >= dh) continue
    for (let x = b.x0; x <= b.x1; x++) {
      const tx = left + x
      if (tx < 0 || tx >= dw) continue
      const p = src[y * pen.w + x] ?? 0
      const a = alpha(p)
      if (a === 0) continue
      const i = ty * dw + tx
      if (a === 255) {
        dst[i] = p
        continue
      }
      const d = dst[i] ?? 0
      const q = a / 255
      const u = 1 - q
      dst[i] = pack(Math.round(red(d) * u + red(p) * q), Math.round(green(d) * u + green(p) * q), Math.round(blue(d) * u + blue(p) * q)) >>> 0
    }
  }
}

/** The mockups' hash: the same speckle and flicker they were approved with. */
export function mhash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export const lerp = (a: Vec, b: Vec, s: number): Vec => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]
export const rad = (d: number): number => (d * Math.PI) / 180
/** Points along a quadratic curve. */
export function bez(p0: Vec, p1: Vec, p2: Vec, n: number): Vec[] {
  const out: Vec[] = []
  for (let i = 0; i <= n; i++) {
    const s = i / n
    const u = 1 - s
    out.push([u * u * p0[0] + 2 * u * s * p1[0] + s * s * p2[0], u * u * p0[1] + 2 * u * s * p1[1] + s * s * p2[1]])
  }
  return out
}
