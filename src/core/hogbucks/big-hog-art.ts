// The Big Hog in pixels (Ray's picks, December 2026): one giant community hog,
// side on, facing right, brown with a gold coin on a collar (never pink: only
// Sir Loin is), drawn as big as everything everyone has fed it
// (big-hog.ts `bigHogSize`). Alive but slow: it breathes every four seconds,
// blinks now and then, flicks an ear every five, and chews about once a second
// for a little while after it's fed; under Reduce Motion it's one still
// picture. Pure, and drawn into the painter's own buffers, so a frame
// allocates nothing.
import { Art } from '../avatar/art'
import { alpha, hex, type Pixel } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { bigHogSize } from './big-hog'

export const BIG_HOG_W = 200
export const BIG_HOG_H = 128
/** Where its hooves stand, art px from the top. */
export const BIG_HOG_GROUND = BIG_HOG_H - 4

/** Its colours: browns, its snout's tan, the collar's gold; the outline is the Pixel Road's night. */
export const BIG_HOG_INK = {
  hide: '#8a5a36',
  dark: '#5a3820',
  belly: '#b07a4c',
  snout: '#c08a5a',
  disc: '#6e4428',
  hoof: '#2a1d15',
  gold: '#f2c230',
  goldDark: '#b8860b',
  goldLight: '#ffe48a',
  shine: '#ebf1f7',
} as const

const C = {
  hide: hex(BIG_HOG_INK.hide),
  dark: hex(BIG_HOG_INK.dark),
  belly: hex(BIG_HOG_INK.belly),
  snout: hex(BIG_HOG_INK.snout),
  disc: hex(BIG_HOG_INK.disc),
  hoof: hex(BIG_HOG_INK.hoof),
  gold: hex(BIG_HOG_INK.gold),
  goldDark: hex(BIG_HOG_INK.goldDark),
  goldLight: hex(BIG_HOG_INK.goldLight),
  shine: hex(BIG_HOG_INK.shine),
  night: hex(BRAND.night),
}

const TAU = Math.PI * 2
/** How long a breath takes, a blink every, an ear flick every, ms. */
const BREATH_MS = 4_000
const BLINK_EVERY_MS = 4_200
const BLINK_MS = 160
const EAR_EVERY_MS = 5_000
const EAR_MS = 400
/** A chew: the jaw open, then shut, for this long each (about once a second). */
const CHEW_MS = 500

/** Paints the Big Hog into a picture of its own, reused frame after frame. */
export class BigHogPainter {
  readonly art = new Art(BIG_HOG_W, BIG_HOG_H)
  private readonly scratch = new Uint32Array(BIG_HOG_W * BIG_HOG_H)
  /** This frame's size (bigHogSize's scale). */
  private s = 1

  /** `n` art px at this frame's size. */
  private r(n: number): number {
    return Math.round(n * this.s)
  }

  /**
   * The Big Hog at `total` fed, at time `t` (ms), chewing after a feed. `still` (Reduce Motion) gives one picture
   * whatever the time: eyes open, mouth shut, nothing moving.
   */
  draw(total: number, t: number, chewing = false, still = false): Art {
    const a = this.art
    a.px.fill(0)
    this.s = bigHogSize(total).scale
    const T = still ? 0 : t
    const breath = still ? 0 : Math.sin((T / BREATH_MS) * TAU)
    const up = breath > 0.5 ? 1 : 0
    const rx = this.r(48)
    const ry = this.r(30) + up
    const legH = this.r(18)
    const cx = Math.round(BIG_HOG_W / 2) - this.r(7)
    const cy = BIG_HOG_GROUND - legH - ry + this.r(7) - up
    const legW = Math.max(3, this.r(10))
    const hoofH = Math.max(2, this.r(4))

    // the far legs, darker; then the curly tail, the body, its belly and its darker back
    this.leg(cx - this.r(30), cy, legW, hoofH, C.dark)
    this.leg(cx + this.r(22), cy, legW, hoofH, C.dark)
    a.ring(cx - rx - this.r(3), cy - Math.round(ry * 0.35), Math.max(2, this.r(5)), C.hide, Math.max(2, this.r(3)))
    a.ellipse(cx, cy, rx, ry, C.hide)
    a.ellipse(cx + this.r(2), cy + Math.round(ry * 0.5), Math.round(rx * 0.74), Math.round(ry * 0.36), C.belly)
    a.ellipse(cx - this.r(4), cy - Math.round(ry * 0.78), Math.round(rx * 0.66), Math.max(1, Math.round(ry * 0.16)), C.dark)

    // the near legs and their hooves, out from under the belly
    const knee = cy + ry - this.r(5)
    this.leg(cx - this.r(20), knee, legW, hoofH, C.hide)
    this.leg(cx + this.r(32), knee, legW, hoofH, C.hide)

    // the head, a little up from the shoulders, then the far ear behind it and the near one in front
    const hx = cx + Math.round(rx * 0.86)
    const hy = cy - Math.round(ry * 0.25)
    const flick = !still && T % EAR_EVERY_MS < EAR_MS ? this.r(3) : 0
    this.ear(hx - this.r(14), hy - this.r(14), this.r(11), this.r(15), C.dark, flick)
    a.ellipse(hx, hy, this.r(25), this.r(23), C.hide)
    this.ear(hx - this.r(4), hy - this.r(16), this.r(12), this.r(16), C.hide, flick)

    // the collar round the neck where the head meets the shoulders, gold
    const nx = hx - this.r(22)
    const th = Math.max(2, this.r(4))
    a.line(nx, hy - this.r(14), nx + this.r(3), hy + this.r(18), C.gold, th)
    a.line(nx + th - 1, hy - this.r(14), nx + this.r(3) + th - 1, hy + this.r(18), C.goldDark, 1)
    a.line(nx, hy - this.r(14), nx + this.r(3), hy + this.r(18), C.goldLight, 1)

    // the snout, its flat dark end and the nostrils; the mouth under it, open on a chew
    const sx = hx + this.r(17)
    const sy = hy - this.r(4)
    const sw = this.r(15)
    const sh = this.r(17)
    const nose = Math.max(1, this.r(2))
    a.rect(sx, sy, sw, sh, C.snout)
    a.rect(sx + sw - Math.max(1, this.r(3)), sy, Math.max(1, this.r(3)), sh, C.disc)
    a.rect(sx + this.r(11), sy + this.r(4), nose, Math.max(1, this.r(3)), C.night)
    a.rect(sx + this.r(11), sy + this.r(10), nose, Math.max(1, this.r(3)), C.night)
    // the mouth along the snout's foot; on a chew, the jaw drops open under it
    const open = chewing && !still && Math.floor(T / CHEW_MS) % 2 === 0
    const mw = sw + this.r(6)
    const my = sy + sh
    if (open) {
      a.rect(sx - this.r(6), my, mw, Math.max(2, this.r(3)), C.night)
      a.rect(sx - this.r(4), my + Math.max(2, this.r(3)), mw - this.r(4), Math.max(2, this.r(3)), C.hide)
    } else a.rect(sx - this.r(6), my - 1, mw - this.r(2), 1, C.night)

    // the eye under a heavy brow, blinking now and then
    const ex = hx + this.r(4)
    const ey = hy - this.r(8)
    const eye = Math.max(2, this.r(4))
    a.rect(ex - 1, ey - Math.max(1, this.r(3)), eye + 3, Math.max(1, this.r(2)), C.dark)
    if (!still && T % BLINK_EVERY_MS < BLINK_MS) a.rect(ex, ey + (eye >> 1), eye, 1, C.night)
    else {
      a.rect(ex, ey, eye, eye, C.night)
      a.dot(ex, ey, C.shine)
    }

    // the collar's coin, hanging under the chin
    const coinR = Math.max(3, this.r(7))
    const kx = nx + this.r(4)
    const ky = hy + this.r(18) + coinR
    a.ellipse(kx, ky, coinR, coinR, C.gold)
    a.ring(kx, ky, coinR - 1, C.goldDark)
    a.rect(kx - 1, ky - (coinR >> 1), 1, Math.max(2, coinR), C.goldLight)

    this.outline(C.night)
    return a
  }

  /** A leg from `top` down to the ground at `x`, `w` wide, its hoof `hoof` tall. */
  private leg(x: number, top: number, w: number, hoof: number, c: Pixel): void {
    this.art.rect(x, top, w, BIG_HOG_GROUND - top, c)
    this.art.rect(x, BIG_HOG_GROUND - hoof, w, hoof, C.hoof)
  }

  /** An ear: a triangle standing up from (x, y) at its base, `w` across and `h` tall, its tip swung back by `flick`. */
  private ear(x: number, y: number, w: number, h: number, c: Pixel, flick: number): void {
    for (let k = 0; k < h; k++) {
      const across = Math.max(1, Math.round(w * (1 - k / h)))
      const lean = Math.round((k / h) * (w * 0.4 + flick))
      this.art.rect(x - lean, y - k, across, 1, c)
    }
  }

  /** Rings everything drawn in `c`, on its four sides, without a new buffer. */
  private outline(c: Pixel): void {
    const { px } = this.art
    const src = this.scratch
    src.set(px)
    const w = BIG_HOG_W
    const h = BIG_HOG_H
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (alpha(src[i]!)) continue
        if ((x > 0 && alpha(src[i - 1]!)) || (x < w - 1 && alpha(src[i + 1]!)) || (y > 0 && alpha(src[i - w]!)) || (y < h - 1 && alpha(src[i + w]!))) px[i] = c >>> 0
      }
  }
}
