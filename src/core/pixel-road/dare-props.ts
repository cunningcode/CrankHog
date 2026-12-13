// The dares' pictures (core/hogbucks/moments.ts, PR 4): what the road and the
// sky draw while a friend dares the rider. A bolt symbol (Reduce Motion's
// picture of a bolt), the tiny rain cloud a failed dare brings, the collector
// (a grey pig in a waistcoat with a clipboard, never pink), Sir Loin riding
// pillion on the rack (the only pink), an umbrella opening and turning inside
// out, a photographer with a camera, a chevron board, a tumbleweed, and the
// ×2 a double dare holds up. Baked once at load, ringed in the brand's Night
// like the road's riders, so drawing them costs nothing per frame.
import { hex, type Pixel } from './color'
import { ART } from './extras/shared'
import { BRAND } from './palettes'
import { bake, bakeTurns, INK, type Block } from './props'
import { Canvas, H, W } from './sprite-parts'
import { hogFace, hogHead, hogKit } from './sprites'

const NIGHT = hex(BRAND.night) >>> 0
const C = (c: string): Pixel => hex(c) >>> 0

/** The dares' colours: none of them pink (Sir Loin's are his own, from palettes.ts). */
export const DARE_INK = {
  bolt: '#ffe27a',
  boltCore: '#ffffff',
  arc: '#77c3ff',
  arcLight: '#cfeeff',
  storm: '#4a5163',
  stormDark: '#353b4a',
  stormLight: '#5f677a',
  drizzle: '#8fb4dc',
  sweat: '#77c3ff',
  bone: '#f4f4f0',
  hair: '#1b1d22',
  rod: '#9aa3ad',
  rodDark: '#5b616b',
  rodTip: '#d9dde3',
  bug: '#2a2f3c',
  wing: '#c9d1dc',
  ramp: '#8a909e',
  rampEdge: '#c9ccd1',
  rampLip: '#f5d33a',
  tumble: '#b8925a',
  tumbleDark: '#8a6a3a',
  streak: '#ffffff',
  sparkle: '#fff3b0',
} as const

/** Autumn leaves blowing in a wind: greens, a gold and two browns. */
export const LEAVES: readonly string[] = ['#5fa83a', '#d98a2a', '#c9b23a', '#7cbf4a', '#a8662a']

/** A bolt as a symbol: what Reduce Motion shows in place of a strike, and what a sender holds up. */
export const BOLT_ICON: Block = bake(['...yy', '..yy.', '.yyyy', 'yyyy.', '..yy.', '.yy..', '.y...'], { y: DARE_INK.bolt })

/** The tiny rain cloud a failed dare brings over the rider's head (the wardrobe's own cloud, in rain greys). */
export const RAINCLOUD: Block = bake(ART.cloud, { g: '#8a94a8', w: '#aeb7c4', d: '#5b616b' })

/** A small wind puff, as a symbol beside a sender's cloud under Reduce Motion: three streaks. */
export const WIND_ICON: Block = bake(['.wwwww..', '........', 'wwwwwwww', '........', '..wwwww.'], { w: '#eef4fb' })

/** "×2" in the road's 5-pixel figures, on a card: a double dare's (white) and the badge on its sender's cloud (gold). */
const TIMES2_ROWS = ['ccccccccccc', 'ckccckckkkc', 'cckckccccck', 'ccckccckkkc', 'cckckckcccc', 'ckccckckkkc', 'ccccccccccc']
export const TIMES2: Block = bake(TIMES2_ROWS, { c: '#f4f4f0', k: '#1b1d22' })
export const TIMES2_BADGE: Block = bake(TIMES2_ROWS, { c: INK.gold, k: '#1b1d22' })

/** A chevron board at the foot of a surprise wall: black chevrons pointing up on yellow. */
export const CHEVRON: Block = bake(['yyyyyyy', 'yyykyyy', 'yykykyy', 'ykyyyky', 'yyykyyy', 'yykykyy', 'ykyyyky', 'yyyyyyy', '...p...', '...p...', '...p...', '...p...'], { y: DARE_INK.rampLip, k: '#1b1d22', p: '#7a5230' })

/** A tumbleweed rolling past in a headwind, turned to eight angles. */
export const TUMBLEWEED: readonly Block[] = bakeTurns(['..t.d..', '.d.t.t.', 't.dtd.d', '.tdtdt.', 'd.dtd.t', '.t.d.d.', '..d.t..'], { t: DARE_INK.tumble, d: DARE_INK.tumbleDark }, 8)

// Figures drawn on the sprite canvas, then cropped to their pixels -------------------------------------------------------

/** A picture cropped from a canvas, with where its anchor (feet, or the seat) is inside it. */
export interface Figure extends Block {
  ax: number
  ay: number
  /** A point that matters (a raised hand, a camera's lens), relative to the anchor; [0, 0] when there's none. */
  hx: number
  hy: number
}

function crop(c: Canvas, ax: number, ay: number, hand: readonly [number, number] = [ax, ay]): Figure {
  let x0 = W
  let y0 = H
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (c.px[y * W + x]! >>> 24 > 0) {
        if (x < x0) x0 = x
        if (y < y0) y0 = y
        if (x > x1) x1 = x
        if (y > y1) y1 = y
      }
  if (x1 < 0) return { w: 1, h: 1, px: new Uint32Array(1), ax: 0, ay: 0, hx: 0, hy: 0 }
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const px = new Uint32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = c.px[(y + y0) * W + x + x0]!
  return { w, h, px, ax: ax - x0, ay: ay - y0, hx: Math.round(hand[0] - ax), hy: Math.round(hand[1] - ay) }
}

// The collector --------------------------------------------------------------------------------------------------------

const PIG = C('#9aa0a8')
const PIG_SHADE = C('#767c84')
const PIG_SNOUT = C('#80868e')
const COAT = C('#2f5a3a')
const COAT_DARK = C('#21402a')
const SHIRT = C('#f4f4f0')
const HAT = C('#2a2f3c')
const HAT_BAND = C('#4a4f5c')
const HOOF = C('#2a2f3c')
const BAG = C('#7a5230')
const BAG_DARK = C('#5a3a1e')
const BOARD = C('#8a5a33')
const PAPER = C('#f4f4f0')
const CLIP = C('#c9ccd1')
const BUTTON = C(INK.gold)
const PIG_INK = C('#1b1d22')

/**
 * The collector, up on his hind trotters facing right, feet at the anchor: trotting (`step` 0 to 3, a bob on the odd
 * ones), the far hand up (`sign`, holding his placard) or down. His colours, kept for the tests: greys, a green
 * waistcoat, brown leather, gold buttons. Never pink.
 */
function collector(step: number, sign: boolean): Figure {
  const c = new Canvas()
  const X = 30
  const G = 56
  const b = step % 2 === 1 ? 1 : 0
  const s0 = [0, 2, 0, -2][step % 4]!
  // the far leg, and the far arm up with the placard
  c.line(X - 1, G - 6 - b, X - 1 - s0, G - 1, PIG_SHADE, 2)
  c.rect(X - 2 - s0, G - 1, 3, 1, HOOF)
  if (sign) {
    c.line(X - 2, G - 15 - b, X - 4, G - 20 - b, PIG_SHADE, 2)
    c.line(X - 4, G - 20 - b, X - 3, G - 25 - b, PIG_SHADE, 2)
  }
  // a curly tail, and the satchel's strap across his back
  c.line(X - 6, G - 10 - b, X - 8, G - 12 - b, PIG_SHADE, 1)
  c.dot(X - 8, G - 13 - b, PIG_SHADE)
  c.line(X + 3, G - 17 - b, X - 5, G - 9 - b, BAG_DARK, 1)
  // a round body in a waistcoat over a white shirt
  c.disc(X, G - 11 - b, 6, PIG_SHADE)
  c.disc(X + 1, G - 12 - b, 5, PIG)
  c.rect(X + 1, G - 16 - b, 5, 10, COAT)
  c.rect(X + 1, G - 7 - b, 5, 1, COAT_DARK)
  c.rect(X + 3, G - 16 - b, 2, 3, SHIRT)
  // the satchel at his hip
  c.disc(X - 5, G - 9 - b, 2.5, BAG)
  // the near leg
  c.line(X + 1, G - 6 - b, X + 1 + s0, G - 1, PIG, 2)
  c.rect(X + s0, G - 1, 3, 1, HOOF)
  // a big round head, the ear flopped forward, a flat snout, a bowler hat
  c.disc(X + 2, G - 21 - b, 5, PIG)
  c.rect(X, G - 26 - b, 3, 2, PIG_SHADE)
  c.rect(X + 6, G - 23 - b, 3, 4, PIG_SNOUT)
  c.rect(X - 1, G - 29 - b, 6, 3, HAT)
  c.rect(X - 3, G - 26 - b, 10, 1, HAT)
  // the near arm, the clipboard held to his front
  c.line(X + 3, G - 14 - b, X + 6, G - 11 - b, PIG, 2)
  c.rect(X + 5, G - 15 - b, 5, 8, BOARD)
  c.outline(NIGHT)
  // details after the outline: the paper and its clip and lines, the buttons, an eye, the nostrils, the hat's band
  c.rect(X + 6, G - 14 - b, 3, 6, PAPER)
  c.rect(X + 6, G - 15 - b, 3, 1, CLIP)
  for (let k = 0; k < 3; k++) c.rect(X + 6, G - 13 - b + k * 2, k === step % 3 ? 3 : 2, 1, PIG_INK)
  c.dot(X + 2, G - 13 - b, BUTTON)
  c.dot(X + 2, G - 10 - b, BUTTON)
  c.dot(X + 4, G - 22 - b, PIG_INK)
  c.dot(X + 7, G - 22 - b, PIG_INK)
  c.dot(X + 7, G - 20 - b, PIG_INK)
  c.rect(X - 1, G - 27 - b, 6, 1, HAT_BAND)
  return crop(c, X, G, [X - 3, G - 25 - b])
}

/** The collector trotting (four steps, his hand down), and holding up his placard (two, hand up). */
export const COLLECTOR_TROT: readonly Figure[] = [0, 1, 2, 3].map((k) => collector(k, false))
export const COLLECTOR_SIGN: readonly Figure[] = [0, 1].map((k) => collector(k * 2, true))
/** Where the coins go in: his satchel, relative to his feet. */
export const SATCHEL: readonly [number, number] = [-5, -9]

/** The collector's colours, for the tests that keep him grey (and never pink). */
export const COLLECTOR_COLOURS: readonly Pixel[] = [PIG, PIG_SHADE, PIG_SNOUT, COAT, COAT_DARK, SHIRT, HAT, HAT_BAND, HOOF, BAG, BAG_DARK, BOARD, PAPER, CLIP, BUTTON]

// Sir Loin riding pillion ----------------------------------------------------------------------------------------------

/**
 * Sir Loin sitting on the rider's rack, facing forward, his trotters dangling: one arm waving (`arm` -1 back, 0 up, 1
 * forward), or both tucked for the hop on (`hop`). The anchor is the rack under him. His own colours, the only pink.
 */
function pillion(arm: -1 | 0 | 1, hop: boolean): Figure {
  const c = new Canvas()
  const K = hogKit()
  const X = 30
  const G = 52
  // the trotters dangling (tucked up for the hop), the far one in shade
  if (hop) {
    c.line(X - 2, G - 3, X + 2, G - 1, K.skinFar, 2)
    c.line(X + 1, G - 3, X + 4, G - 1, K.skin, 2)
  } else {
    c.line(X - 1, G - 2, X + 1, G + 4, K.skinFar, 2)
    c.line(X + 2, G - 2, X + 4, G + 4, K.skin, 2)
  }
  // the body, sat up
  c.disc(X, G - 6, 5, K.skinFar)
  c.disc(X + 1, G - 7, 4.5, K.skin)
  // the waving arm
  const hand: readonly [number, number] = hop ? [X + 4, G - 8] : arm === 0 ? [X + 1, G - 17] : arm < 0 ? [X - 3, G - 16] : [X + 5, G - 16]
  c.line(X + 2, G - 9, hand[0], hand[1], K.skin, 2)
  hogHead(c, X + 2, G - 16, K)
  c.outline(NIGHT)
  hogFace(c, X + 2, G - 16)
  return crop(c, X, G, hand)
}

/** Sir Loin on the rack: waving (back, up, forward), and tucked for the hop on or off. */
export const PILLION_WAVE: readonly Figure[] = [pillion(-1, false), pillion(0, false), pillion(1, false)]
export const PILLION_HOP: Figure = pillion(0, true)

// The umbrella ---------------------------------------------------------------------------------------------------------

const UMB_A = C('#3a8fd6')
const UMB_B = C('#f4f4f0')
const UMB_SHAFT = C('#3a3d44')

/**
 * An umbrella held forward into the wind from its handle (the anchor), its canopy facing right: opening (`open` 0 to 1)
 * or turned inside out (`inside` 0 to 1), leaning back a step (`lean`). Blue and white, never pink.
 */
function umbrella(open: number, inside: number, lean: number): Figure {
  const c = new Canvas()
  const X = 20
  const Y = 34
  const a = -0.42 + lean * 0.12
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const P = (x: number, y: number): [number, number] => [X + x * ca - y * sa, Y + x * sa + y * ca]
  const L = (x0: number, y0: number, x1: number, y1: number, col: Pixel, th = 1) => {
    const A = P(x0, y0)
    const B = P(x1, y1)
    c.line(A[0], A[1], B[0], B[1], col, th)
  }
  const len = 15
  L(0, 0, len, 0, UMB_SHAFT)
  L(-1, 0, -1, 2, UMB_SHAFT)
  L(-1, 2, 0, 3, UMB_SHAFT)
  if (open <= 0.05) L(len - 8, -1, len, 0, UMB_A, 2)
  else {
    const R = 12 * open
    const dir = 1 - 2 * inside
    const n = 9
    for (let i = 0; i <= n; i++) {
      const t = -Math.PI / 2 + (i / n) * Math.PI
      L(len - 3 * dir, 0, len - 3 * dir + Math.cos(t) * R * 0.55 * dir, Math.sin(t) * R, Math.floor(i / 2) % 2 ? UMB_B : UMB_A, 2)
    }
    L(len - 3 * dir, -R, len - 3 * dir, R, UMB_A)
    L(len, 0, len + 2, 0, UMB_SHAFT)
  }
  c.outline(NIGHT)
  const mid = P(len, 0)
  return crop(c, X, Y, [mid[0], mid[1]])
}

/** The umbrella opening (four steps), inside out (three), and held into the wind (leaning back and forth a step). */
export const UMBRELLA_OPEN: readonly Figure[] = [0, 0.35, 0.7, 1].map((k) => umbrella(k, 0, 0))
export const UMBRELLA_FLIP: readonly Figure[] = [0.5, 1, 0.5].map((k) => umbrella(1, k, 1))
export const UMBRELLA_HOLD: readonly Figure[] = [umbrella(1, 0, 0), umbrella(1, 0, 1)]

// A photographer ---------------------------------------------------------------------------------------------------------

const COAT_P = C('#4a4d56')
const COAT_PD = C('#33363d')
const SKIN_P = C('#c9906a')
const FEDORA = C('#2a2f3c')
const CAMERA = C('#1b1d22')
const LENS = C('#8a94a8')

/** A photographer at the roadside facing left, toward the rider coming: the camera up to the eye (`cam`), or down. */
function paparazzo(cam: boolean, step: number): Figure {
  const c = new Canvas()
  const X = 30
  const G = 56
  const b = step % 2
  c.line(X, G - 7 - b, X + 2, G - 1, COAT_PD, 2)
  c.disc(X, G - 11 - b, 4, COAT_PD)
  c.disc(X - 1, G - 12 - b, 3.5, COAT_P)
  c.line(X, G - 7 - b, X - 2, G - 1, COAT_P, 2)
  c.disc(X - 1, G - 18 - b, 3, SKIN_P)
  c.rect(X - 5, G - 21 - b, 8, 1, FEDORA)
  c.rect(X - 3, G - 23 - b, 5, 2, FEDORA)
  let lens: readonly [number, number] = [X - 6, G - 18 - b]
  if (cam) {
    c.rect(X - 7, G - 20 - b, 4, 4, CAMERA)
    c.line(X - 2, G - 13 - b, X - 4, G - 16 - b, SKIN_P, 1)
  } else {
    c.rect(X - 4, G - 11 - b, 3, 3, CAMERA)
    c.line(X - 1, G - 13 - b, X - 3, G - 10 - b, SKIN_P, 1)
    lens = [X - 4, G - 10 - b]
  }
  c.outline(NIGHT)
  if (cam) c.dot(X - 7, G - 18 - b, LENS)
  return crop(c, X, G, lens)
}

/** A photographer with the camera up (where the flash pops from), and one down between shots. */
export const PAPARAZZO_UP: Figure = paparazzo(true, 0)
export const PAPARAZZO_DOWN: Figure = paparazzo(false, 1)

/** Every block above, for the colour tests (Sir Loin's pillion left out: he's the one pink thing). */
export const DARE_BLOCKS: readonly Block[] = [BOLT_ICON, RAINCLOUD, WIND_ICON, TIMES2, TIMES2_BADGE, CHEVRON, ...TUMBLEWEED, ...COLLECTOR_TROT, ...COLLECTOR_SIGN, ...UMBRELLA_OPEN, ...UMBRELLA_FLIP, ...UMBRELLA_HOLD, PAPARAZZO_UP, PAPARAZZO_DOWN]
