// The Hogbucks shop's silly shelf on the Pixel Road (core/hogbucks/silly.ts):
// named stars in the night sky, statues of riders in bronze by the road, the
// names friends gave the climbs on a sign at the foot, and the boards friends
// put up in the tree line (billboards.ts places them, this draws them). All of
// it is scenery behind the riders, drawn before them, so nothing here ever
// covers a rider, the coach or Sir Loin; nothing in it moves, so Reduce Motion
// needs no picture of its own. Words are the little font's capitals.
import { BOARD_H, BOARD_W } from './billboard-art'
import { alpha, blue, green, hex, red, type Pixel } from './color'
import { drawText, textWidth } from './font'
import { BRAND } from './palettes'
import { Raster, type PixelBlock } from './raster'
import type { Sprite } from './sprites'
import type { Look } from '../wardrobe'

/** What the shop's silly shelf puts on this road: the rider's own and their friends', as the database allows. */
export interface SceneSilly {
  /** Named stars, each where it sits in the sky (0 to 1 across and down the night sky) and its name in capitals. */
  stars: readonly { x: number; y: number; name: string }[]
  /** Statues by the road, m along the ride, each the owner's look sprite's key (`look`) and name in capitals. */
  statues: readonly { m: number; look: Look; name: string }[]
  /** Climbs friends (or the rider) named: a sign at the foot, m along the ride, the name in capitals. */
  signs: readonly { m: number; name: string }[]
  /**
   * Boards friends put on this road (billboards.ts stands them in the tree line, `BillboardContext.friends` their ids):
   * the board's id, a key for its picture that changes with anything drawn on it (words, name, look), the friend's look,
   * their words in lines and their name, as drawn (core/hogbucks/silly.ts `drawnWords`).
   */
  boards: readonly { id: string; key: string; look: Look; lines: readonly string[]; name: string }[]
}

const NIGHT = hex(BRAND.night)
const BOARD = hex(BRAND.board)
const STAR_CORE = hex('#fff8dc')
const STAR_RAY = hex('#ffe9a8')
const STAR_NAME = hex('#c9d3e6')

/** The most named stars a sky shows, and how far apart they're kept. */
export const MAX_STARS = 6

/**
 * Named stars in the night sky, over the scattered ones and under the clouds: a bright cross and its name below in
 * small pale capitals, kept clear of the moon and inside the picture. `skyTop` and `skyBottom` are the rows they may
 * sit between; `moon` the moon's middle and how far to keep from it.
 */
export function drawNamedStars(r: Raster, stars: SceneSilly['stars'], skyTop: number, skyBottom: number, moon: readonly [number, number, number]): void {
  for (const s of stars.slice(0, MAX_STARS)) {
    let x = Math.round(8 + s.x * (r.w - 16))
    const y = Math.round(skyTop + s.y * (skyBottom - skyTop))
    // never on the moon
    if (Math.abs(x - moon[0]) < moon[2] + 8 && Math.abs(y - moon[1]) < moon[2] + 8) x = moon[0] - moon[2] - 12
    r.set(x, y, STAR_CORE)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      r.set(x + dx, y + dy, STAR_RAY)
    r.set(x + 2, y, STAR_CORE)
    r.set(x - 2, y, STAR_CORE)
    r.set(x, y - 2, STAR_CORE)
    r.set(x, y + 2, STAR_CORE)
    const w = textWidth(s.name)
    const tx = Math.max(2, Math.min(r.w - w - 2, Math.round(x - w / 2)))
    drawText(r, s.name, tx, y + 5, STAR_NAME)
  }
}

// ---- statues ----

const BRONZE = [hex('#3e2a17'), hex('#6e4a26'), hex('#9a6a37'), hex('#c8935a'), hex('#e6b97f')] as const
const STONE = hex('#a8acb3')
const STONE_D = hex('#7c8088')
const STONE_L = hex('#c9ccd2')
const BRASS = hex('#d9b25a')

type Cast = PixelBlock & { ox: number; oy: number }
const bronzed = new WeakMap<Sprite, Cast>()
/** A rider's sprite cast in bronze: each pixel's lightness on the bronze ramp, kept per sprite. */
export function bronzeOf(s: Sprite): Cast {
  let b = bronzed.get(s)
  if (b) return b
  const out = Object.assign(new Raster(s.w, s.h), { ox: s.ox, oy: s.oy })
  for (let i = 0; i < s.px.length; i++) {
    const p = s.px[i]!
    if (!alpha(p)) continue
    const l = (0.3 * red(p) + 0.59 * green(p) + 0.11 * blue(p)) / 255
    out.px[i] = BRONZE[Math.min(BRONZE.length - 1, Math.floor(Math.pow(l, 0.8) * BRONZE.length))]! >>> 0
  }
  b = out
  bronzed.set(s, b)
  return b
}

/** How tall a statue's plinth is, art px, and how wide. */
export const PLINTH_H = 11
export const PLINTH_W = 30

/**
 * A statue: the rider on their bike in bronze on a stone plinth with a brass plate, at `x` across, its plinth standing
 * on the verge at `ground`. The plate carries the first word of their name (it's small).
 */
export function drawStatue(r: Raster, x: number, ground: number, rider: Cast, name: string): void {
  const X = Math.round(x)
  const top = ground - PLINTH_H
  r.rect(X - PLINTH_W / 2 - 1, top - 1, PLINTH_W + 2, PLINTH_H + 1, NIGHT)
  r.rect(X - PLINTH_W / 2, top, PLINTH_W, PLINTH_H, STONE)
  r.rect(X - PLINTH_W / 2, top, PLINTH_W, 1, STONE_L)
  r.rect(X - PLINTH_W / 2, ground - 2, PLINTH_W, 2, STONE_D)
  r.rect(X - PLINTH_W / 2 + 3, top - 3, PLINTH_W - 6, 2, STONE_D)
  const word = name.split(' ')[0]!.slice(0, 6)
  const w = textWidth(word) + 2
  r.rect(X - Math.ceil(w / 2), top + 3, w, 7, BRASS)
  drawText(r, word, X - Math.ceil(w / 2) + 1, top + 4, NIGHT)
  // the rider stands on the plinth's step, a little dark line round them so they read against the trees
  const sx = X - rider.ox
  const sy = top - 3 - rider.oy
  for (let j = 0; j < rider.h; j++)
    for (let i = 0; i < rider.w; i++) {
      if (!alpha(rider.px[j * rider.w + i] ?? 0)) continue
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ii = i + dx
        const jj = j + dy
        if (ii < 0 || jj < 0 || ii >= rider.w || jj >= rider.h || !alpha(rider.px[jj * rider.w + ii] ?? 0)) r.set(sx + ii, sy + jj, NIGHT)
      }
    }
  r.blit(rider, sx, sy)
}

// ---- hill signs ----

const WOOD = hex('#8a5a2b')
const WOOD_D = hex('#5e3b1a')
const WOOD_L = hex('#b07a45')

/** A wooden sign at the foot of a climb a friend (or the rider) named: an arrow up and the name. */
export function drawHillSign(r: Raster, x: number, ground: number, name: string): void {
  const X = Math.round(x)
  const label = name
  const w = textWidth(label) + 10
  const y = ground - 26
  r.rect(X - 1, y + 9, 2, 17, WOOD_D)
  r.rect(X - Math.round(w / 2) - 1, y - 1, w + 2, 11, NIGHT)
  r.rect(X - Math.round(w / 2), y, w, 9, WOOD)
  r.rect(X - Math.round(w / 2), y, w, 1, WOOD_L)
  // the arrow up, a summit's caret
  const ax = X - Math.round(w / 2) + 3
  r.set(ax + 1, y + 2, BOARD)
  r.rect(ax, y + 3, 3, 1, BOARD)
  r.rect(ax - 1, y + 4, 5, 1, BOARD)
  drawText(r, label, ax + 6, y + 2, BOARD)
}

// ---- friends' billboards ----

const FRIEND_BAND = hex('#1e59cd')
const FRIEND_PAPER = hex('#f6f4ee')
const FRIEND_SKY = hex('#cfe3f4')
const FRIEND_GRASS = hex('#5c9a4a')
const boards = new Map<string, PixelBlock>()

/**
 * A friend's board: their rider on the left on a strip of sky and grass, their words in up to three lines on paper on
 * the right, and their first name on a band along the foot. Drawn once per board and kept (a ride shows a handful).
 */
export function friendBoardPicture(key: string, rider: Cast, lines: readonly string[], name: string): PixelBlock {
  const hit = boards.get(key)
  if (hit) return hit
  const r = new Raster(BOARD_W, BOARD_H)
  r.fill(FRIEND_PAPER)
  // the rider's corner
  r.rect(0, 0, 36, BOARD_H - 9, FRIEND_SKY)
  r.rect(0, BOARD_H - 17, 36, 8, FRIEND_GRASS)
  r.blit(rider, 18 - rider.ox, BOARD_H - 12 - rider.oy)
  // the words, centred on the paper
  const lh = 8
  const top = Math.round((BOARD_H - 9 - lines.length * lh) / 2) + 1
  lines.forEach((l, i) => drawText(r, l, Math.round(38 + (BOARD_W - 40 - textWidth(l)) / 2), top + i * lh, NIGHT))
  // the band and the name on it
  r.rect(0, BOARD_H - 9, BOARD_W, 9, FRIEND_BAND)
  const first = name.split(' ')[0]!.slice(0, 12)
  const n = first ? `FROM ${first}` : 'FROM A FRIEND'
  drawText(r, n, BOARD_W - textWidth(n) - 3, BOARD_H - 7, FRIEND_PAPER)
  if (boards.size > 32) boards.delete(boards.keys().next().value!)
  boards.set(key, r)
  return r
}

/** For tests: the pixel a statue's bronze turns a colour into. */
export const bronzeFor = (p: Pixel): Pixel => {
  const l = (0.3 * red(p) + 0.59 * green(p) + 0.11 * blue(p)) / 255
  return BRONZE[Math.min(BRONZE.length - 1, Math.floor(Math.pow(l, 0.8) * BRONZE.length))]!
}
