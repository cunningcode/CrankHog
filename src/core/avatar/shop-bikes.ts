// The Hogbucks shop's bikes beside the standing avatar (core/hogbucks/shop.ts):
// side on, facing left like the wardrobe's own bikes in figure.ts, at the
// avatar's size (a road wheel is 12 px across the radius), standing on row
// `g` with something at the rider's right hand (about x 62, 30 px up) for it
// to rest on: the penny-farthing's backbone, the stoker's saddle, the
// trolley's handle, the unicycle's saddle. The gold-plated bike is a road bike,
// drawn there. The pet stands beside the avatar (pets.ts), so the tandem's
// back seat is empty and the cruiser's basket carries its baguette. The
// second shelf: the office chair, the mower, the horse and the war hog
// standing, the hoverboard floating, the bathtub, and the rickshaw with Sir
// Loin sat under its hood (his own head, from the Pixel Road's sprite); the
// rocket bike is a road bike with its rocket (`rocketPack`).
import type { BikeLook } from '../wardrobe'
import { alpha, hex, mix, type Pixel } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { Canvas, H as CANVAS_H, W as CANVAS_W } from '../pixel-road/sprite-parts'
import { hogFace, hogHead, hogKit } from '../pixel-road/sprites'
import { Art } from './art'

type Vec = readonly [number, number]

const NIGHT = hex(BRAND.night)
const TYRE = hex('#171b26')
const HUB = hex('#c8cfdb')
const STEEL = hex('#c9ccd1')
const SADDLE = hex('#1b1d22')
const TAPE = hex('#2a2f3c')
const LEATHER = hex('#5a3a1e')
const WICKER = hex('#b98a4e')
const WICKER_D = hex('#8a6236')
const BREAD = hex('#d9a44a')
const CRUST = hex('#a8702e')

const shade = (c: Pixel, t = 0.28): Pixel => mix(c, NIGHT, t)

/** A spoked wheel: `n` spokes across, the tyre `th` thick, a hub. */
function wheel(art: Art, c: Vec, r: number, spokes: Pixel, n = 6, th = 2, a0 = 0.3): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + a0
    art.line(c[0] - Math.cos(a) * (r - 2), c[1] - Math.sin(a) * (r - 2), c[0] + Math.cos(a) * (r - 2), c[1] + Math.sin(a) * (r - 2), spokes, 1)
  }
  art.ring(c[0], c[1], r, TYRE, th)
  art.rect(c[0] - 1, c[1] - 1, 2, 2, HUB)
}

/** Points round an arc of a circle, from angle `a0` to `a1`. */
function arc(c: Vec, r: number, a0: number, a1: number, n = 10): Vec[] {
  const out: Vec[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r])
  }
  return out
}

function path(art: Art, pts: readonly Vec[], c: Pixel, th = 2): void {
  for (let i = 1; i < pts.length; i++) art.line(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1], c, th)
}

/** A crank and its pedal, parked level. */
function crank(art: Art, bb: Vec, r = 4): void {
  art.ring(bb[0], bb[1], 2.5, STEEL)
  art.line(bb[0], bb[1], bb[0] + r, bb[1], STEEL, 1)
  art.rect(bb[0] + r - 1, bb[1], 3, 1, TAPE)
}

type Draw = (art: Art, b: BikeLook, g: number) => void

const BIKES: Partial<Record<BikeLook['frame'], Draw>> = {
  penny(art, b, g) {
    const frame = hex(b.colour)
    const shine = hex(b.trim)
    const big: Vec = [38, g - 24]
    wheel(art, big, 24, hex(b.spokes ?? '#c9ccd1'), 12, 2, 0.1)
    wheel(art, [80, g - 6], 6, hex(b.spokes ?? '#c9ccd1'), 3, 2)
    const head: Vec = [40, g - 50]
    const bone: Vec[] = [head, [48, g - 52], [57, g - 49], [65, g - 40], [72, g - 28], [77, g - 16], [80, g - 6]]
    path(art, bone, frame, 3)
    path(art, bone.slice(0, 5), shine, 1)
    art.line(big[0], big[1], head[0], head[1], frame, 3)
    art.line(big[0] + 1, big[1], head[0] + 1, head[1], shine, 1)
    // the saddle on the backbone, the moustache bars, the step and the pedals on the hub
    art.rect(45, g - 55, 8, 2, LEATHER)
    path(art, [head, [35, g - 52], [33, g - 49]], TAPE, 2)
    art.rect(69, g - 33, 4, 1, STEEL)
    crank(art, big, 5)
    art.outline(NIGHT)
  },
  tandem(art, b, g) {
    const frame = hex(b.colour)
    const F: Vec = [13, g - 12]
    const R: Vec = [80, g - 12]
    for (const w of [F, R]) wheel(art, w, 12, hex(b.spokes ?? '#8a94a8'))
    const BB: Vec = [36, g - 11]
    const BB2: Vec = [62, g - 11]
    const T: Vec = [40, g - 27]
    const T2: Vec = [66, g - 27]
    const H1: Vec = [18, g - 28]
    const H2: Vec = [16, g - 21]
    const L = (a: Vec, z: Vec, c = frame, t = 2) => art.line(a[0], a[1], z[0], z[1], c, t)
    L(R, BB2, shade(frame, 0.15))
    L(R, T2, shade(frame, 0.15))
    L(BB2, T2)
    L(T2, T)
    L(T, BB)
    L(BB2, BB)
    L(T2, BB, frame, 1)
    L(T, H1)
    L(BB, H2)
    L(H1, H2)
    L(H2, F)
    // the timing chain, the saddles, the captain's drops and the stoker's bars off the captain's post
    L([BB2[0], BB2[1] - 2], [BB[0], BB[1] - 2], TAPE, 1)
    for (const t of [T, T2]) {
      art.line(t[0], t[1], t[0] - 1, g - 29, STEEL, 1)
      art.rect(t[0] - 5, g - 31, 9, 2, SADDLE)
    }
    L([40, g - 29], [45, g - 30], TAPE, 2)
    const stem: Vec = [H1[0] - 3, H1[1] - 2]
    L(H1, stem, TAPE, 2)
    L(stem, [stem[0] - 3, stem[1]], TAPE, 2)
    L([stem[0] - 3, stem[1]], [stem[0] - 4, stem[1] + 3], TAPE, 2)
    crank(art, BB)
    crank(art, BB2)
    art.outline(NIGHT)
  },
  bmx(art, b, g) {
    const frame = hex(b.colour)
    const trim = hex(b.trim)
    const F: Vec = [33, g - 9]
    const R: Vec = [66, g - 9]
    for (const w of [F, R]) wheel(art, w, 9, hex(b.spokes ?? '#c9ccd1'), 5)
    const BB: Vec = [52, g - 11]
    const T: Vec = [60, g - 22]
    const H1: Vec = [38, g - 24]
    const H2: Vec = [37, g - 17]
    const L = (a: Vec, z: Vec, c = frame, t = 2) => art.line(a[0], a[1], z[0], z[1], c, t)
    L(R, BB, shade(frame, 0.15))
    L(R, T, shade(frame, 0.15))
    L(BB, T, frame, 3)
    L(T, H1, frame, 3)
    L(BB, H2, frame, 3)
    L(H1, H2)
    L(H2, F)
    // pegs on the axles, a low saddle, tall riser bars with a crossbar and a pad
    for (const w of [F, R]) art.rect(w[0] - 2, w[1] - 1, 5, 3, STEEL)
    art.line(T[0], T[1], T[0] + 1, g - 25, STEEL, 1)
    art.rect(T[0] - 3, g - 27, 8, 2, SADDLE)
    L(H1, [40, g - 36], TAPE, 2)
    L([40, g - 36], [44, g - 37], TAPE, 2)
    L([37, g - 31], [42, g - 31], TAPE, 1)
    art.rect(37, g - 30, 4, 3, trim)
    crank(art, BB)
    art.outline(NIGHT)
  },
  cruiser(art, b, g) {
    const frame = hex(b.colour)
    const cream = hex(b.trim)
    const F: Vec = [24, g - 12]
    const R: Vec = [68, g - 12]
    for (const w of [F, R]) {
      wheel(art, w, 12, hex(b.spokes ?? '#8a94a8'), 6, 3)
      art.ring(w[0], w[1], 9, cream, 1)
      path(art, arc(w, 14, Math.PI * 1.05, Math.PI * 1.95), cream, 2)
    }
    const BB: Vec = [48, g - 11]
    const T: Vec = [58, g - 27]
    const H1: Vec = [30, g - 31]
    const H2: Vec = [28, g - 24]
    const L = (a: Vec, z: Vec, c = frame, t = 2) => art.line(a[0], a[1], z[0], z[1], c, t)
    L(R, BB, shade(frame, 0.15))
    L(R, T, shade(frame, 0.15))
    L(BB, T)
    L(H1, H2)
    L(H2, F)
    path(art, [H1, [38, g - 27], [45, g - 21], [54, g - 17], [62, g - 15], R], frame, 3)
    path(art, [H2, [36, g - 17], [42, g - 13], BB], frame, 3)
    // the sprung saddle, the swept-back bars, the basket on the front with its baguette
    art.line(T[0], T[1], T[0] + 1, g - 30, STEEL, 1)
    art.rect(T[0] - 5, g - 33, 11, 3, LEATHER)
    art.dot(T[0] - 3, g - 30, STEEL)
    art.dot(T[0] + 3, g - 30, STEEL)
    L(H1, [30, g - 40], TAPE, 2)
    path(art, [[30, g - 40], [35, g - 41], [40, g - 39]], TAPE, 2)
    art.line(18, g - 34, 26, g - 50, BREAD, 3)
    art.dot(21, g - 40, CRUST)
    art.dot(23, g - 44, CRUST)
    art.poly(
      [
        [13, g - 38],
        [29, g - 38],
        [28, g - 28],
        [14, g - 28],
      ],
      WICKER,
    )
    for (let x = 15; x <= 27; x += 3) art.line(x, g - 37, x, g - 29, WICKER_D, 1)
    art.line(13, g - 38, 29, g - 38, WICKER_D, 1)
    crank(art, BB)
    art.outline(NIGHT)
  },
  recumbent(art, b, g) {
    const frame = hex(b.colour)
    const R: Vec = [60, g - 12]
    const F: Vec = [16, g - 8]
    wheel(art, R, 12, hex(b.spokes ?? '#8a94a8'))
    wheel(art, F, 8, hex(b.spokes ?? '#8a94a8'), 5)
    const BB: Vec = [2, g - 25]
    const L = (a: Vec, z: Vec, c = frame, t = 2) => art.line(a[0], a[1], z[0], z[1], c, t)
    // the flag on its pole behind the seat, hanging still with the bike parked, clear of the rider's head
    L([58, g - 30], [60, g - 82], STEEL, 1)
    art.poly(
      [
        [59, g - 82],
        [59, g - 70],
        [53, g - 74],
      ],
      hex(b.trim),
    )
    L(R, [46, g - 15], frame, 3)
    L([46, g - 15], BB, frame, 3)
    L([18, g - 20], F, frame, 2)
    L(R, [54, g - 32], frame, 1)
    // the mesh seat laid back
    const mesh = hex('#2a2f3c')
    L([40, g - 17], [50, g - 17], mesh, 4)
    L([50, g - 17], [58, g - 38], mesh, 4)
    for (const t of [0.25, 0.5, 0.75]) art.dot(50 + 8 * t, g - 17 - 21 * t, hex('#5b616b'))
    L([28, g - 20], [34, g - 30], TAPE, 1)
    L([32, g - 30], [36, g - 30], TAPE, 2)
    crank(art, BB)
    art.outline(NIGHT)
  },
  unicycle(art, b, g) {
    const frame = hex(b.colour)
    const hub: Vec = [56, g - 10]
    wheel(art, hub, 10, hex(b.spokes ?? '#8a94a8'), 5)
    // the fork's legs to the crown, the post, the saddle the hand holds it by
    art.line(hub[0] - 2, hub[1], hub[0] - 2, g - 23, frame, 2)
    art.line(hub[0] + 2, hub[1], hub[0] + 2, g - 23, frame, 2)
    art.rect(hub[0] - 3, g - 24, 7, 2, frame)
    art.line(hub[0], g - 24, hub[0], g - 29, STEEL, 2)
    art.rect(hub[0] - 5, g - 32, 11, 3, SADDLE)
    crank(art, hub, 4)
    art.outline(NIGHT)
  },
  cart(art, b, g) {
    const wire = hex(b.colour)
    const far = shade(wire, 0.3)
    const castor = hex(b.spokes ?? '#1b1d22')
    // the basket, wider at the top, its wires; the base, the castors, the red handle at the back by the rider's hand
    const top: [Vec, Vec] = [
      [18, g - 40],
      [66, g - 42],
    ]
    const bot: [Vec, Vec] = [
      [24, g - 18],
      [62, g - 18],
    ]
    for (let i = 0; i <= 12; i++) {
      const s = i / 12
      art.line(top[0][0] + (top[1][0] - top[0][0]) * s, top[0][1] + (top[1][1] - top[0][1]) * s, bot[0][0] + (bot[1][0] - bot[0][0]) * s, g - 18, i % 4 === 0 ? wire : far, 1)
    }
    for (const s of [0, 0.5, 1]) art.line(top[0][0] + (bot[0][0] - top[0][0]) * s, top[0][1] + (bot[0][1] - top[0][1]) * s, top[1][0] + (bot[1][0] - top[1][0]) * s, top[1][1] + (bot[1][1] - top[1][1]) * s, wire, s === 0 ? 2 : 1)
    art.line(22, g - 9, 66, g - 9, wire, 2)
    art.line(24, g - 18, 24, g - 9, wire, 1)
    art.line(62, g - 18, 62, g - 9, wire, 1)
    for (const x of [26, 62]) {
      art.line(x, g - 9, x, g - 4, far, 1)
      art.ellipse(x, g - 3, 3, 3, castor)
      art.rect(x, g - 4, 1, 1, HUB)
    }
    art.line(66, g - 42, 72, g - 47, wire, 2)
    art.rect(70, g - 49, 6, 3, hex(b.trim))
    // the bodged crank bolted on the front, and its chain down to the front castor
    const bb: Vec = [12, g - 24]
    art.line(18, g - 28, bb[0], bb[1], STEEL, 2)
    art.line(bb[0], bb[1], 26, g - 3, TAPE, 1)
    crank(art, bb, 4)
    art.outline(NIGHT)
  },
  bigwheel(art, b, g) {
    const red = hex(b.colour)
    const yellow = hex(b.trim)
    const blue = hex(b.spokes ?? '#2456c9')
    const F: Vec = [32, g - 15]
    // the big front wheel: black tyre, blue wheel with three moulded spokes, a yellow hubcap and the pedals on its hub
    art.ellipse(F[0], F[1], 12, 12, blue)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4
      art.line(F[0], F[1], F[0] + Math.cos(a) * 11, F[1] + Math.sin(a) * 11, shade(blue, 0.35), 2)
    }
    art.ring(F[0], F[1], 15, TYRE, 4)
    art.ellipse(F[0], F[1], 3, 3, yellow)
    // the low plastic body back to the little wheels, the bucket seat, the bars
    art.poly(
      [
        [38, g - 26],
        [42, g - 22],
        [60, g - 12],
        [80, g - 8],
        [80, g - 13],
        [58, g - 19],
      ],
      red,
    )
    art.line(F[0], F[1], 38, g - 33, red, 3)
    art.poly(
      [
        [56, g - 16],
        [70, g - 16],
        [70, g - 11],
        [56, g - 11],
      ],
      yellow,
    )
    art.poly(
      [
        [68, g - 14],
        [72, g - 14],
        [72, g - 32],
        [69, g - 30],
      ],
      yellow,
    )
    art.line(38, g - 33, 44, g - 37, red, 3)
    art.line(44, g - 37, 49, g - 36, blue, 3)
    art.ellipse(78, g - 5, 5, 5, TYRE)
    art.ellipse(78, g - 5, 2, 2, yellow)
    crank(art, F, 5)
    art.outline(NIGHT)
  },
}

const GOLD = hex('#f2c230')
const ENAMEL_SHADE = hex('#8a94a8')

/** Sir Loin sat up facing left, his head (from the Pixel Road's own sprite) at (x, y), his far arm up waving behind it. */
function sirLoin(art: Art, x: number, y: number): void {
  const c = new Canvas()
  const K = hogKit()
  const X = 36
  const Y = 20
  c.line(X - 3, Y + 7, X - 9, Y - 2, K.jerseyShade, 2)
  c.line(X - 9, Y - 2, X - 10, Y - 7, K.skinFar, 2)
  c.line(X - 4, Y + 14, X - 2, Y + 5, K.jersey, 5)
  hogHead(c, X, Y, K)
  c.outline(NIGHT)
  hogFace(c, X, Y)
  // mirrored across, so he faces the way the rickshaw does
  for (let cy = 0; cy < CANVAS_H; cy++)
    for (let cx = 0; cx < CANVAS_W; cx++) {
      const p = c.px[cy * CANVAS_W + cx] ?? 0
      if (alpha(p)) art.dot(x - (cx - X), y + (cy - Y), p)
    }
}

const MORE: Partial<Record<BikeLook['frame'], Draw>> = {
  chair(art, b, g) {
    const fabric = hex(b.colour)
    const chrome = hex(b.trim)
    const castor = hex(b.spokes ?? '#1b1d22')
    // the star base side on, a castor on each leg; the gas lift
    art.line(40, g - 5, 66, g - 5, chrome, 2)
    for (const x of [40, 53, 66]) {
      art.ellipse(x, g - 2, 2.5, 2.5, castor)
      art.dot(x, g - 2, HUB)
    }
    art.line(53, g - 6, 53, g - 16, TAPE, 3)
    art.line(53, g - 17, 53, g - 19, chrome, 2)
    // the seat, the back on its bar leaning back, the near armrest
    art.poly(
      [
        [40, g - 24],
        [62, g - 24],
        [63, g - 20],
        [40, g - 19],
      ],
      fabric,
    )
    art.line(40, g - 19, 63, g - 20, shade(fabric), 1)
    art.line(60, g - 20, 64, g - 27, TAPE, 2)
    art.poly(
      [
        [61, g - 28],
        [67, g - 28],
        [70, g - 50],
        [64, g - 51],
      ],
      fabric,
    )
    art.line(65, g - 31, 67, g - 48, shade(fabric, 0.2), 1)
    art.line(46, g - 24, 46, g - 30, TAPE, 2)
    art.rect(41, g - 32, 12, 3, TAPE)
    art.outline(NIGHT)
  },
  mower(art, b, g) {
    const green = hex(b.colour)
    const yellow = hex(b.trim)
    const R: Vec = [56, g - 10]
    const F: Vec = [14, g - 7]
    // the deck slung low and its chute; fat tyres on yellow wheels
    art.poly(
      [
        [22, g - 10],
        [50, g - 10],
        [50, g - 4],
        [20, g - 4],
      ],
      shade(green, 0.45),
    )
    art.poly(
      [
        [30, g - 6],
        [36, g - 6],
        [38, g - 1],
        [31, g - 1],
      ],
      TAPE,
    )
    for (const [c, r] of [
      [R, 10],
      [F, 7],
    ] as const) {
      art.ellipse(c[0], c[1], r, r, TYRE)
      art.ellipse(c[0], c[1], r * 0.55, r * 0.55, yellow)
      art.rect(c[0] - 1, c[1] - 1, 2, 2, HUB)
    }
    // the hood with its stripe and grille, the floor, the fender
    art.poly(
      [
        [4, g - 12],
        [30, g - 12],
        [32, g - 22],
        [26, g - 26],
        [8, g - 25],
        [3, g - 19],
      ],
      green,
    )
    art.line(8, g - 19, 28, g - 19, yellow, 2)
    for (const y of [g - 14, g - 17, g - 21]) art.dot(4, y, TAPE)
    art.rect(30, g - 13, 18, 3, TAPE)
    path(art, arc(R, 13, Math.PI * 1.1, Math.PI * 1.95), green, 3)
    // the high-backed seat on its post, yellow piping; the steering column and its wheel
    art.line(54, g - 24, 54, g - 14, TAPE, 2)
    art.rect(46, g - 28, 16, 4, SADDLE)
    art.rect(46, g - 29, 16, 1, yellow)
    art.poly(
      [
        [60, g - 28],
        [64, g - 28],
        [66, g - 44],
        [62, g - 45],
      ],
      SADDLE,
    )
    art.line(28, g - 24, 34, g - 36, TAPE, 2)
    art.line(30, g - 38, 38, g - 35, SADDLE, 3)
    art.outline(NIGHT)
  },
  horse(art, b, g) {
    const coat = hex(b.colour)
    const dark = shade(coat, 0.3)
    const mane = hex(b.trim)
    const cloth = hex(b.spokes ?? '#1f6f8b')
    const hoof = hex('#2a2420')
    const leg = (top: Vec, mid: Vec, foot: Vec, c: Pixel) => {
      art.line(top[0], top[1], mid[0], mid[1], c, 4)
      art.line(mid[0], mid[1], foot[0], foot[1], c, 3)
      art.rect(foot[0] - 2, g - 2, 5, 3, hoof)
    }
    // standing, the far legs in shade, then the body, the neck up to the head facing left
    leg([34, g - 32], [35, g - 14], [35, g - 2], dark)
    leg([72, g - 32], [74, g - 17], [72, g - 2], dark)
    path(art, [[79, g - 47], [83, g - 38], [84, g - 26]], mane, 3)
    art.ellipse(52, g - 40, 22, 10, coat)
    art.ellipse(32, g - 41, 9, 11, coat)
    art.ellipse(70, g - 42, 10, 10, coat)
    art.line(36, g - 31, 66, g - 31, dark, 1)
    art.poly(
      [
        [26, g - 48],
        [34, g - 46],
        [22, g - 64],
        [16, g - 68],
        [14, g - 62],
      ],
      coat,
    )
    art.poly(
      [
        [16, g - 68],
        [10, g - 68],
        [4, g - 58],
        [4, g - 53],
        [9, g - 52],
        [14, g - 58],
        [16, g - 62],
      ],
      coat,
    )
    art.poly(
      [
        [18, g - 68],
        [17, g - 73],
        [15, g - 68],
      ],
      dark,
    )
    art.line(13, g - 66, 8, g - 55, hex('#f4f1e6'), 1)
    for (let i = 0; i < 5; i++) art.line(17 + i * 3, g - 67 + i * 4, 20 + i * 3, g - 62 + i * 4, mane, 2)
    // the saddle cloth, the saddle, the stirrup hanging, the reins over the neck
    art.poly(
      [
        [40, g - 50],
        [56, g - 50],
        [55, g - 40],
        [41, g - 40],
      ],
      cloth,
    )
    art.rect(42, g - 53, 13, 3, LEATHER)
    art.rect(53, g - 56, 2, 3, LEATHER)
    art.line(48, g - 48, 48, g - 35, LEATHER, 1)
    art.rect(46, g - 35, 5, 2, STEEL)
    path(art, [[9, g - 55], [24, g - 49], [42, g - 53]], LEATHER, 1)
    leg([30, g - 32], [29, g - 14], [29, g - 2], coat)
    leg([66, g - 32], [68, g - 17], [66, g - 2], coat)
    art.outline(NIGHT)
    art.dot(14, g - 63, NIGHT)
  },
  hover(art, b, g) {
    const deck = hex(b.colour)
    const glow = hex(b.trim)
    const post = hex(b.spokes ?? '#2a2f3c')
    // the T-bar and the seat post up off the deck, the saddle
    art.line(30, g - 15, 28, g - 48, post, 2)
    art.line(24, g - 48, 32, g - 48, post, 2)
    art.line(60, g - 15, 62, g - 46, post, 2)
    art.rect(57, g - 49, 11, 3, SADDLE)
    // the deck floating, a shine along it, the glow strip under it
    art.poly(
      [
        [26, g - 16],
        [74, g - 16],
        [77, g - 14],
        [74, g - 12],
        [26, g - 12],
        [23, g - 14],
      ],
      deck,
    )
    art.line(28, g - 16, 72, g - 16, mix(deck, hex('#ffffff'), 0.45), 1)
    art.line(30, g - 11, 70, g - 11, glow, 1)
    art.outline(NIGHT)
    // its faint glow below, and its shadow on the ground (after the outline, so neither is ringed)
    for (const [x0, x1, y, c] of [
      [32, 68, g - 9, mix(glow, hex('#9cc7ec'), 0.55)],
      [36, 64, g - 8, mix(glow, hex('#9cc7ec'), 0.75)],
      [34, 66, g, hex('#3a4150')],
      [38, 62, g - 1, hex('#4a5262')],
    ] as const)
      art.line(x0, y, x1, y, c, 1)
  },
  tub(art, b, g) {
    const enamel = hex(b.colour)
    const enamelD = mix(enamel, ENAMEL_SHADE, 0.45)
    const gold = hex(b.trim)
    const chrome = hex(b.spokes ?? '#c9ccd1')
    for (const x of [26, 68]) wheel(art, [x, g - 6], 6, chrome, 4, 2)
    for (const [x0, x1] of [
      [29, 26],
      [65, 68],
    ] as const) {
      art.line(x0, g - 14, x1, g - 8, gold, 3)
      art.ellipse(x1, g - 7, 2.5, 2, gold)
    }
    // the bowl, shaded under its belly, its rolled rim, the taps at the back
    art.poly(
      [
        [16, g - 30],
        [80, g - 30],
        [78, g - 22],
        [72, g - 15],
        [60, g - 12],
        [34, g - 12],
        [22, g - 15],
        [17, g - 22],
      ],
      enamel,
    )
    art.poly(
      [
        [18, g - 20],
        [79, g - 20],
        [72, g - 15],
        [60, g - 12],
        [34, g - 12],
        [22, g - 15],
      ],
      enamelD,
    )
    art.line(15, g - 30, 81, g - 30, enamel, 3)
    art.line(17, g - 28, 79, g - 28, enamelD, 1)
    art.line(79, g - 31, 79, g - 37, chrome, 2)
    art.line(79, g - 37, 75, g - 37, chrome, 2)
    // foam heaped over the rim, and the rubber duck on it
    for (let i = 0; i < 12; i++) {
      const x = 20 + i * 5
      art.ellipse(x, g - 33 - (i % 2), 3, 2.5, hex('#ffffff'))
      art.dot(x + 1, g - 32, hex('#cfe6f7'))
    }
    const duck = ['.yy..', 'oyky.', '.yyyy', '.yyy.']
    duck.forEach((row, j) => [...row].forEach((ch, i) => ch !== '.' && art.dot(28 + i, g - 39 + j, hex(ch === 'y' ? '#ffd23a' : ch === 'o' ? '#ec7a1c' : '#1b1d22'))))
    art.outline(NIGHT)
  },
  rickshaw(art, b, g) {
    const body = hex(b.colour)
    const hood = hex(b.trim)
    const frame = body
    const F: Vec = [14, g - 12]
    const R: Vec = [72, g - 12]
    const L = (a: Vec, z: Vec, c = frame, t = 2) => art.line(a[0], a[1], z[0], z[1], c, t)
    wheel(art, F, 12, hex(b.spokes ?? '#8a94a8'))
    // the hood folded back behind the bench, the cab, its cushion and gold line
    art.poly(
      [
        [90, g - 34],
        [91, g - 50],
        [86, g - 62],
        [76, g - 68],
        [64, g - 68],
        [64, g - 65],
        [75, g - 65],
        [83, g - 60],
        [87, g - 50],
        [86, g - 34],
      ],
      hood,
    )
    sirLoin(art, 72, g - 46)
    art.poly(
      [
        [50, g - 34],
        [88, g - 34],
        [88, g - 18],
        [50, g - 18],
      ],
      body,
    )
    art.rect(51, g - 33, 36, 1, GOLD)
    art.rect(85, g - 50, 4, 16, body)
    // the puller's bike out in front: frame, saddle, bars, the chassis back to the cab's axle
    const BB: Vec = [34, g - 11]
    L(BB, [40, g - 27])
    L([40, g - 27], [20, g - 29])
    L(BB, [18, g - 23])
    L([20, g - 30], [18, g - 23])
    L([18, g - 23], F)
    L(BB, [52, g - 16])
    art.rect(36, g - 30, 9, 2, LEATHER)
    L([20, g - 30], [19, g - 35], TAPE, 2)
    L([19, g - 35], [23, g - 35], TAPE, 2)
    crank(art, BB)
    wheel(art, R, 12, hex(b.spokes ?? '#8a94a8'))
    art.outline(NIGHT)
  },
  warhog(art, b, g) {
    const hide = hex(b.colour)
    const dark = shade(hide, 0.35)
    const belly = mix(hide, hex('#d9c7a0'), 0.25)
    const steel = hex(b.spokes ?? '#9aa3ad')
    const banner = hex(b.trim)
    const leg = (x: number, c: Pixel) => {
      art.line(x, g - 28, x, g - 10, c, 6)
      art.line(x, g - 10, x, g - 2, c, 4)
      art.rect(x - 2, g - 2, 5, 3, hex('#211812'))
    }
    // short thick legs, the far ones in shade; the banner on its pole, hanging, behind the saddle
    leg(36, dark)
    leg(78, dark)
    art.line(62, g - 54, 64, g - 92, hex('#7a5230'), 2)
    art.ellipse(64, g - 93, 1.5, 1.5, GOLD)
    art.poly(
      [
        [64, g - 91],
        [78, g - 89],
        [75, g - 84],
        [78, g - 79],
        [64, g - 81],
      ],
      banner,
    )
    art.line(65, g - 86, 74, g - 85, GOLD, 1)
    // the body: rump, barrel and the hump over the shoulders, paler underneath; the head facing left, its snout and tusk
    art.ellipse(72, g - 36, 14, 14, hide)
    art.ellipse(52, g - 36, 24, 15, hide)
    art.ellipse(34, g - 42, 16, 16, hide)
    art.line(34, g - 23, 72, g - 23, belly, 3)
    art.poly(
      [
        [24, g - 48],
        [14, g - 42],
        [4, g - 30],
        [2, g - 29],
        [2, g - 20],
        [8, g - 18],
        [20, g - 17],
        [26, g - 24],
      ],
      hide,
    )
    art.rect(2, g - 29, 2, 9, hex('#3e302a'))
    art.poly(
      [
        [22, g - 50],
        [26, g - 58],
        [30, g - 50],
      ],
      dark,
    )
    for (let x = 30; x <= 86; x += 4) {
      const top = x < 50 ? g - 42 - Math.sqrt(Math.max(0, 256 - (x - 34) * (x - 34))) : x < 72 ? g - 51 : g - 36 - Math.sqrt(Math.max(0, 196 - (x - 72) * (x - 72)))
      art.line(x, top + 1, x + 3, top - 4, hex('#2e2018'), 1)
    }
    // the armour: a plate over the flank, a chanfron down the face with its spike
    art.poly(
      [
        [44, g - 46],
        [66, g - 48],
        [67, g - 28],
        [45, g - 26],
      ],
      steel,
    )
    art.line(45, g - 46, 66, g - 48, mix(steel, hex('#ffffff'), 0.45), 1)
    art.poly(
      [
        [22, g - 46],
        [14, g - 40],
        [8, g - 31],
        [11, g - 30],
        [18, g - 38],
        [24, g - 42],
      ],
      steel,
    )
    art.line(20, g - 46, 19, g - 52, mix(steel, hex('#ffffff'), 0.45), 1)
    // the saddle on its red cloth edged in gold
    art.poly(
      [
        [46, g - 52],
        [64, g - 53],
        [63, g - 44],
        [47, g - 43],
      ],
      banner,
    )
    art.line(47, g - 43, 63, g - 44, GOLD, 1)
    art.rect(48, g - 56, 14, 4, LEATHER)
    art.rect(60, g - 60, 2, 4, LEATHER)
    art.line(8, g - 20, 6, g - 27, hex('#f2ecd8'), 2)
    art.dot(5, g - 29, hex('#f2ecd8'))
    leg(30, hide)
    leg(72, hide)
    art.outline(NIGHT)
    for (const [x, y] of [
      [47, g - 43],
      [64, g - 45],
      [64, g - 30],
      [48, g - 29],
    ] as const)
      art.dot(x, y, shade(steel, 0.4))
    art.dot(16, g - 37, NIGHT)
  },
}

/**
 * The rocket bike's rocket on the road bike figure.ts draws: strapped under the top tube in the frame's triangle (the
 * back wheel is behind the standing avatar), its nose forward, fins and nozzle back by the seat tube.
 */
export function rocketPack(art: Art, b: BikeLook, g: number): void {
  if (b.frame !== 'rocket') return
  const r = new Art(art.w, art.h)
  const white = hex(b.trim)
  const red = hex(b.colour)
  r.poly(
    [
      [38, g - 25],
      [54, g - 25],
      [54, g - 21],
      [38, g - 21],
    ],
    white,
  )
  r.line(38, g - 21, 54, g - 21, mix(white, NIGHT, 0.22), 1)
  r.line(47, g - 25, 47, g - 21, red, 1)
  r.poly(
    [
      [38, g - 25],
      [33, g - 23],
      [38, g - 21],
    ],
    red,
  )
  r.poly(
    [
      [51, g - 25],
      [56, g - 29],
      [54, g - 25],
    ],
    red,
  )
  r.poly(
    [
      [51, g - 21],
      [56, g - 17],
      [54, g - 21],
    ],
    shade(red, 0.3),
  )
  r.rect(54, g - 26, 3, 6, TAPE)
  r.outline(NIGHT)
  art.paste(r)
}

/** A shop bike beside the avatar, or null for a bike drawn as a road bike (the wardrobe's own, and the gold-plated and rocket ones). */
export function drawShopBike(b: BikeLook, g: number, w: number, h: number): Art | null {
  const draw = BIKES[b.frame] ?? MORE[b.frame]
  if (!draw) return null
  const art = new Art(w, h)
  draw(art, b, g)
  // the rickshaw faces the other way, its cab and Sir Loin out from behind the avatar and the puller's saddle at its hand
  if (b.frame === 'rickshaw') {
    const turned = new Art(w, h)
    turned.paste(art, 0, 0, -1, 53)
    return turned
  }
  return art
}

/** The gold-plated bike's shine, over the road bike it's drawn as: two glints on the top tube and the down tube. */
export function goldShine(art: Art, b: BikeLook, g: number): void {
  if (b.frame !== 'gold') return
  const glint = hex('#fff6cf')
  for (const [x, y] of [
    [48, g - 27],
    [45, g - 16],
  ] as const) {
    art.dot(x, y, hex('#ffffff'))
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      art.dot(x + dx, y + dy, glint)
  }
}
