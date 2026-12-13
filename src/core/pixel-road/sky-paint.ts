// A see-through painter for the sky's picture over a watched ride (sky-props.ts,
// sky-entrances.ts, sky-dares.ts): soft dots, discs, lines and arcs that keep the stronger
// of what's there and what's put, and pictures blitted by their middle.
import type { Pixel } from './color'
import type { Block } from './props'
import { Raster } from './raster'

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** A see-through painter over a packed RGBA picture: a pixel keeps the stronger of what's there and what's put. */
export class Paint {
  readonly r: Raster
  constructor(
    readonly px: Uint32Array,
    readonly w: number,
    readonly h: number,
  ) {
    this.r = new Raster(w, h, px)
  }
  soft(x: number, y: number, c: Pixel, a: number): void {
    const X = Math.round(x)
    const Y = Math.round(y)
    if (X < 0 || Y < 0 || X >= this.w || Y >= this.h || a <= 0) return
    const A = Math.round(clamp01(a) * 255)
    const i = Y * this.w + X
    if (this.px[i]! >>> 24 >= A) return
    this.px[i] = ((c & 0xffffff) | (A << 24)) >>> 0
  }
  softDisc(cx: number, cy: number, r: number, c: Pixel, a: number): void {
    const R = Math.ceil(r)
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r + 0.3) this.soft(cx + x, cy + y, c, a)
  }
  softLine(x0: number, y0: number, x1: number, y1: number, c: Pixel, a: number): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)))
    for (let k = 0; k <= n; k++) this.soft(lerp(x0, x1, k / n), lerp(y0, y1, k / n), c, a)
  }
  /** An arc of an ellipse, `a0` to `a1` radians. */
  softArc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, c: Pixel, a: number): void {
    const n = Math.max(6, Math.ceil(Math.max(rx, ry) * Math.abs(a1 - a0)))
    for (let k = 0; k <= n; k++) {
      const t = lerp(a0, a1, k / n)
      this.soft(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, c, a)
    }
  }
  blitC(b: Block, cx: number, cy: number): void {
    this.r.blit(b, Math.round(cx - b.w / 2), Math.round(cy - b.h / 2))
  }
}
