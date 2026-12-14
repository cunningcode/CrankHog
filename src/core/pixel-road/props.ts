// The little things a watched ride's moments throw about (core/hogbucks/
// moments.ts), in the Pixel Road's pixels: coins, a water bottle, a banana
// peel, a heart, a tick, a cow's head, a cowbell, a disco ball and a marker
// pen. Baked once from rows of characters and ringed in the brand's Night, as
// the road's riders are, so they sit in the same world. The road (moments.ts)
// and the sky over it (sky-props.ts) draw the same pictures. Nothing here is
// pink: Sir Loin is the only pink thing on the road.
import { hex, type Pixel } from './color'
import { BRAND } from './palettes'
import type { PixelBlock } from './raster'

const NIGHT = hex(BRAND.night) >>> 0

/** A picture: `px` packed pixels, 0 for clear. */
export type Block = PixelBlock

/** Pixel art from rows of characters ('.' clear), ringed in Night unless `outline` is false. */
export function bake(rows: readonly string[], pal: Readonly<Record<string, string>>, outline = true): Block {
  const pad = outline ? 1 : 0
  const w = Math.max(...rows.map((r) => r.length)) + pad * 2
  const h = rows.length + pad * 2
  const px = new Uint32Array(w * h)
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = pal[row[i]!]
      if (c) px[(j + pad) * w + i + pad] = hex(c) >>> 0
    }
  })
  if (outline) ring(px, w, h)
  return { w, h, px }
}

function ring(px: Uint32Array, w: number, h: number): void {
  const src = px.slice()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (src[i]) continue
      if ((x > 0 && src[i - 1]) || (x < w - 1 && src[i + 1]) || (y > 0 && src[i - w]) || (y < h - 1 && src[i + w])) px[i] = NIGHT
    }
}

/** A picture turned to `steps` angles round its middle (nearest pixel), each ringed: for things that spin as they fly. */
export function bakeTurns(rows: readonly string[], pal: Readonly<Record<string, string>>, steps: number): Block[] {
  const src = bake(rows, pal, false)
  const D = Math.ceil(Math.hypot(src.w, src.h)) + 2
  const out: Block[] = []
  for (let k = 0; k < steps; k++) {
    const a = (k / steps) * Math.PI * 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    const px = new Uint32Array(D * D)
    for (let y = 0; y < D; y++)
      for (let x = 0; x < D; x++) {
        const dx = x - (D - 1) / 2
        const dy = y - (D - 1) / 2
        const sx = Math.round(dx * c + dy * s + (src.w - 1) / 2)
        const sy = Math.round(-dx * s + dy * c + (src.h - 1) / 2)
        if (sx >= 0 && sy >= 0 && sx < src.w && sy < src.h) px[y * D + x] = src.px[sy * src.w + sx]!
      }
    ring(px, D, D)
    out.push({ w: D, h: D, px })
  }
  return out
}

/** The block's turn for an angle, radians. */
export const turnOf = (turns: readonly Block[], a: number): Block => turns[((Math.round((a / (Math.PI * 2)) * turns.length) % turns.length) + turns.length) % turns.length]!

// colours, kept to the road's own: the Hogbucks coin (BRAND.md "Hogbucks") and the wardrobe extras' shared ones
export const INK = {
  gold: '#f2c230',
  goldLight: '#fff3b0',
  goldEdge: '#b8862b',
  white: '#f4f4f0',
  ink: '#1b1d22',
  water: '#3a8fd6',
  azure: '#77c3ff',
  banana: '#f5d33a',
  stem: '#7a5230',
  red: '#e0383b',
  green: '#37b858',
  marker: '#1b1410',
  smoke: '#d6d9de',
  smokeShade: '#a8acb2',
} as const

/** A Hogbucks coin spinning: face, three quarters, half, edge. */
export const COIN: readonly Block[] = [
  bake(['.yyy.', 'ywyyd', 'yyoyd', 'yyyyd', '.ddd.'], { y: INK.gold, w: INK.goldLight, o: INK.goldEdge, d: INK.goldEdge }),
  bake(['.yy.', 'wyyd', 'yoyd', 'yyyd', '.dd.'], { y: INK.gold, w: INK.goldLight, o: INK.goldEdge, d: INK.goldEdge }),
  bake(['.y.', 'wyd', 'yod', 'yyd', '.d.'], { y: INK.gold, w: INK.goldLight, o: INK.goldEdge, d: INK.goldEdge }),
  bake(['w', 'y', 'y', 'd', 'd'], { y: INK.gold, w: INK.goldLight, d: INK.goldEdge }),
]
/** A coin's spin, frame by frame: face, three quarters, half, edge, half, three quarters. */
export const SPIN = [0, 1, 2, 3, 2, 1] as const
export const coinAt = (t: number): Block => COIN[SPIN[((Math.floor(t * 12) % SPIN.length) + SPIN.length) % SPIN.length]!]!

/** The water bottle: a black cap, a white collar, the blue body with a white label. */
const BOTTLE_ROWS = ['.k.', 'www', 'bbb', 'bwb', 'bwb', 'bbb', 'bbb']
const BOTTLE_PAL = { k: INK.ink, w: INK.white, b: INK.water }
export const BOTTLE: Block = bake(BOTTLE_ROWS, BOTTLE_PAL)
export const BOTTLE_TURNS: readonly Block[] = bakeTurns(BOTTLE_ROWS, BOTTLE_PAL, 8)

const PEEL_PAL = { y: INK.banana, b: INK.stem }
/** The peel lying on the road, its four arms flopped out. */
export const PEEL_FLAT: Block = bake(['y.....y', '.yy.yy.', '..yby..'], PEEL_PAL)
/** The peel in the air. */
export const PEEL_TURNS: readonly Block[] = bakeTurns(['y...y', 'yy.yy', '.yyy.', '.yyy.', '..b..'], PEEL_PAL, 8)

/** A tossed treat (core/hogbucks/moments.ts `treat`): a big bone-shaped dog biscuit, golden brown, and the same spinning. */
const BISCUIT_ROWS = ['bb.....bb', 'bbbbbbbbb', '.bbhbbhb.', 'bbbbbbbbb', 'bb.....bb']
const BISCUIT_PAL = { b: '#d9a35b', h: '#f0c98a' }
export const BISCUIT: Block = bake(BISCUIT_ROWS, BISCUIT_PAL)
export const BISCUIT_TURNS: readonly Block[] = bakeTurns(BISCUIT_ROWS, BISCUIT_PAL, 8)

/** The compliment's heart, red with a warm glint (never the hog's rose). */
export const HEART: Block = bake(['.r.r.', 'rwrrr', 'rrrrr', '.rrr.', '..r..'], { r: INK.red, w: '#ffd2a8' })
/** A greeted watcher's tick. */
export const TICK: Block = bake(['....g', '...gg', 'g.gg.', 'ggg..', '.g...'], { g: INK.green })

/** The cowbell: brass, a highlight down one side, a dark mouth and the clapper under it. */
const BELL_ROWS = ['...ooo...', '..oyyyo..', '..ywyyo..', '.oywyyyo.', '.oywyyyo.', 'oyywyyyyo', 'oyyyyyyyo', 'ddddddddd', '...dkd...']
const BELL_PAL = { o: '#8a6a1e', y: '#d4a72c', w: '#fff3b0', d: '#6e5416', k: '#2a2f3c' }
export const COWBELL_TURNS: readonly Block[] = bakeTurns(BELL_ROWS, BELL_PAL, 24)

/** A cow's head, chin down, peeking over the grass: horns, a black ear and patch, a tan muzzle; eyes looking left or right. */
const COW = (look: 'l' | 'r'): Block =>
  bake(
    [
      '..h.......h..',
      '..h.......h..',
      'kk.wwwwwww.ww',
      '.kkkkkwwwwww.',
      '...kkkwwwww..',
      look === 'l' ? '...kewwwewww.' : '...kwewwwew..',
      '...wwwwwwww..',
      '...wwwwwwww..',
      '..mmmmmmmmmm.',
      '..mnmmmmmnmm.',
      '..mmmmmmmmmm.',
      '...mmmmmmmm..',
    ],
    { h: '#efe6cf', k: '#2a2f3c', w: INK.white, e: INK.ink, m: '#cdb79a', n: '#8a7a66' },
  )
export const COW_LOOKS = { left: COW('l'), right: COW('r') } as const

/** The disco ball's light colours: no pink among them. Each spot holds its colour DISCO_STEP_S or more. */
export const DISCO: readonly string[] = ['#3a8fd6', '#5fd17a', '#ffe27a', '#ff9a3a', '#7a5be0', '#3fc6c0']

/** Confetti's colours, and the coins in it. */
export const CONFETTI: readonly string[] = ['#f2c230', '#77c3ff', '#5fd17a', '#ff9a3a', '#8a7be8', '#f4f4f0', '#e0383b', '#3fc6c0']

/** A marker pen, tip down and leaning: the cap end up, the green band, the black tip. */
export const PEN: Block = bake(['....kk', '...kkk', '..www.', '..www.', '.wgw..', '.www..', 'www...', 'kk....', 'k.....'], { k: INK.ink, w: INK.white, g: '#2f9d57' })

/**
 * The hype train (core/hogbucks/hype.ts): a little engine, dark iron with gold bands and a gold cowcatcher, its cab
 * window lit, and wagons heaped with coins behind it. Facing left (the way it usually runs, from a cloud at the top
 * right down to the rider) and mirrored for the right; two frames of the engine's wheels, the hubs a quarter turn on.
 */
const TRAIN_PAL = { k: '#2a2f3c', d: '#5a6070', y: INK.gold, w: INK.goldLight, e: INK.goldEdge, o: INK.ink, h: INK.goldEdge }
const ENGINE_ROWS = (hubs: 0 | 1): string[] => [
  '.....kk.......',
  '.....kk..kkkk.',
  '....kkkk.kwwk.',
  '.yyyyyyyykwwk.',
  'ddddyddddykkkk',
  'ddddyddddykkkk',
  'eyyyyyyyyyyyyy',
  hubs ? '.oho..oho..oho' : '.ooh..ooh..ooh',
  '..o....o....o.',
]
const WAGON_ROWS = ['..yywyy...', '.yyyyyyyy.', 'kkkkkkkkkk', 'kddddddddk', 'kkkkkkkkkk', '.oho..oho.', '..o....o..']
const mirror = (rows: readonly string[]): string[] => rows.map((r) => [...r].reverse().join(''))
export const TRAIN_ENGINE: { readonly left: readonly Block[]; readonly right: readonly Block[] } = {
  left: [bake(ENGINE_ROWS(0), TRAIN_PAL), bake(ENGINE_ROWS(1), TRAIN_PAL)],
  right: [bake(mirror(ENGINE_ROWS(0)), TRAIN_PAL), bake(mirror(ENGINE_ROWS(1)), TRAIN_PAL)],
}
export const TRAIN_WAGON: { readonly left: Block; readonly right: Block } = { left: bake(WAGON_ROWS, TRAIN_PAL), right: bake(mirror(WAGON_ROWS), TRAIN_PAL) }
/** Where the engine's chimney top is from its picture's middle, art px, facing left (mirror x for the right). */
export const CHIMNEY: readonly [number, number] = [-1, -5]

/** A disco ball of radius `r`, facets stepping once every two seconds (`t` in s): a slow glitter, never a strobe. */
export function discoBall(r: number, t: number, still: boolean): Block {
  const R = Math.ceil(r)
  const w = R * 2 + 3
  const h = R * 2 + 5
  const px = new Uint32Array(w * h)
  const cx = R + 1
  const cy = R + 3
  const A = hex('#e9eef5') >>> 0
  const B = hex('#8a94a8') >>> 0
  const mid = hex('#c9d1dc') >>> 0
  const cap = hex('#5b616b') >>> 0
  const ph = still ? 0 : Math.floor(t / 2) % 2
  for (let y = -R; y <= R; y++)
    for (let x = -R; x <= R; x++) {
      if (x * x + y * y > r * r + 0.3) continue
      const facet = Math.abs(x) % 2 === 1 && Math.abs(y) % 2 === 1
      px[(cy + y) * w + cx + x] = facet ? (((x + y) >> 1) + ph) & 1 ? A : B : mid
    }
  px[(cy - R - 1) * w + cx] = cap
  px[(cy - R - 1) * w + cx - 1] = cap
  px[(cy - R - 1) * w + cx + 1] = cap
  px[(cy - Math.round(r / 2)) * w + cx - Math.round(r / 2)] = hex('#ffffff') >>> 0
  ring(px, w, h)
  return { w, h, px }
}

/** Where each colour of a block is, for the tests that keep the props off Sir Loin's pink. */
export function blockColours(b: Block): Set<Pixel> {
  const out = new Set<Pixel>()
  for (const p of b.px) if (p >>> 24 > 0) out.add(p & 0xffffff)
  return out
}
