// The silly shelf's pictures off the road (core/hogbucks/silly.ts): the
// wishing well with its coin, the golden toilet for the trophy case, and the
// shop's previews of a named star, a statue, a hill's sign and a friend's
// board, drawn with the Pixel Road's own pieces (pixel-road/silly.ts) so they
// look the same there. Pure: the same input draws the same pixels. Nothing
// pink; the toilet is the trophy case's gold (awards/medal-art.ts).
import { METALS } from '../awards/medal-art'
import { hex } from '../pixel-road/color'
import { Raster } from '../pixel-road/raster'
import { bronzeOf, drawHillSign, drawNamedStars, drawStatue, friendBoardPicture } from '../pixel-road/silly'
import { BOARD_H, BOARD_W } from '../pixel-road/billboard-art'
import type { SpriteCache } from '../pixel-road/sprites'
import type { Look } from '../wardrobe'
import { lookKey } from '../pixel-road/sprites-wardrobe'
import { drawnLines, drawnWords } from './silly'

const NIGHT = hex('#111d36')
const SKY_NIGHT = [hex('#16223f'), hex('#1d2c50'), hex('#24365e')] as const
const SKY_DAY = hex('#9fd0f2')
const GRASS = hex('#5c9a4a')
const GRASS_D = hex('#467a38')

function ground(r: Raster, y: number): void {
  r.rect(0, y, r.w, r.h - y, GRASS)
  r.rect(0, y, r.w, 1, GRASS_D)
}

// ---- the wishing well ----

export const WELL_W = 72
export const WELL_H = 64
/** How long a toss takes: the coin's arc into the well, then the ripples, ms. */
export const TOSS_MS = 1600

const STONE = [hex('#7c8088'), hex('#a8acb3'), hex('#c9ccd2')] as const
const ROOF = [hex('#7a3a20'), hex('#a8522c')] as const
const WATER = [hex('#1f4f8a'), hex('#3a78bf'), hex('#8fc3ee')] as const
const WOOD = hex('#7a4a20')
const COIN = [hex(METALS.gold.dark), hex(METALS.gold.mid), hex(METALS.gold.light)] as const

/**
 * The wishing well: a stone ring, a little roof on two posts with a bucket on its rope, water inside. `tossMs` is how
 * long since a coin was tossed (null: none): it arcs in from the left and drops, then rings spread on the water.
 * `still` (Reduce Motion): the coin is shown resting on the water's edge, no arc.
 */
export function drawWell(tossMs: number | null, still = false): Raster {
  const r = new Raster(WELL_W, WELL_H)
  r.fill(SKY_DAY)
  ground(r, 52)
  const cx = 36
  // posts and roof
  r.rect(cx - 19, 12, 3, 30, WOOD)
  r.rect(cx + 16, 12, 3, 30, WOOD)
  for (let i = 0; i < 9; i++) r.rect(cx - 24 + i, 12 - i, 48 - i * 2, 1, i % 3 === 0 ? ROOF[0] : ROOF[1])
  r.rect(cx - 24, 12, 48, 1, NIGHT)
  // the rope and bucket
  r.rect(cx, 13, 1, 12, hex('#d9c38f'))
  r.rect(cx - 3, 25, 7, 5, WOOD)
  r.rect(cx - 3, 25, 7, 1, hex('#a8743a'))
  // the water, seen over the near wall
  r.rect(cx - 16, 36, 32, 4, WATER[0])
  r.rect(cx - 14, 36, 28, 2, WATER[1])
  // the ring of stones
  for (let row = 0; row < 3; row++) {
    const y = 40 + row * 4
    for (let k = 0; k < 6; k++) {
      const x = cx - 18 + k * 6 + (row % 2) * 3
      r.rect(x, y, 6, 4, NIGHT)
      r.rect(x + 1, y + 1, 4, 2, STONE[(k + row) % 3]!)
    }
  }
  r.rect(cx - 18, 52, 36, 1, NIGHT)
  if (tossMs === null) return r
  if (still) {
    coin(r, cx + 9, 37)
    return r
  }
  const t = tossMs / TOSS_MS
  if (t < 0.55) {
    // the arc from the left, over the rim and down
    const u = t / 0.55
    const x = 6 + (cx - 6) * u
    const y = 40 - Math.sin(Math.PI * u) * 34 + u * 0
    coin(r, x, y)
  } else if (t < 1.4) {
    // two rings spreading on the water from where it went in, fading
    const u = (t - 0.55) / 0.85
    for (const lag of [0, 0.3]) {
      const v = u - lag
      if (v <= 0 || v >= 1) continue
      const rx = 2 + v * 11
      for (let a = 0; a < Math.PI * 2; a += 0.12) {
        const x = Math.round(cx + Math.cos(a) * rx)
        const y = Math.round(37.5 + Math.sin(a) * rx * 0.18)
        if (y >= 36 && y < 40 && Math.abs(x - cx) < 16) r.set(x, y, WATER[2])
      }
    }
  }
  return r
}

function coin(r: Raster, x: number, y: number): void {
  const X = Math.round(x)
  const Y = Math.round(y)
  r.rect(X - 2, Y - 2, 4, 4, COIN[1])
  r.rect(X - 1, Y - 3, 2, 6, COIN[1])
  r.rect(X - 3, Y - 1, 6, 2, COIN[1])
  r.set(X - 1, Y - 2, COIN[2])
  r.set(X + 1, Y + 1, COIN[0])
}

// ---- the golden toilet ----

export const TOILET_W = 28
export const TOILET_H = 32

/** The golden toilet trophy, on a little black plinth: the trophy case's gold, lit from the top left. */
export function drawToilet(): Raster {
  const g = METALS.gold
  const P: Record<string, number> = { o: hex(g.outline), d: hex(g.dark), m: hex(g.mid), l: hex(g.light), k: NIGHT, w: hex('#f4f1e6'), p: hex('#2a2f3c') }
  // side on: the cistern at the back, its handle, the seat over the bowl, the pedestal
  const rows = [
    'ooooooo.............',
    'olllllo.............',
    'olmmmdoo............',
    'olmmmdolo...........',
    'olmmmdoo............',
    'olmmmdo.............',
    'oommmdoooooooooooo..',
    '.oommdllllllllllllo.',
    '..oomddddddddddddo..',
    '....olmmmmmmmmmdo...',
    '.....olmmmmmmmdo....',
    '......olmmmmmdo.....',
    '.......olmmmdo......',
    '.......olmmmdo......',
    '......olmmmmmdo.....',
    '......ooooooooo.....',
  ]
  const r = new Raster(TOILET_W, TOILET_H)
  const ox = 4
  const oy = 6
  rows.forEach((row, j) => [...row].forEach((ch, i) => P[ch] !== undefined && r.set(ox + i, oy + j, P[ch]!)))
  // the plinth
  r.rect(4, 22, 20, 7, P.p!)
  r.rect(4, 22, 20, 1, hex('#3a3d44'))
  r.rect(8, 25, 12, 2, P.l!)
  return r
}

// ---- previews of what friends see ----

/** A night sky with the rider's star in it, named. */
export function drawStarPreview(name: string, w = 120, h = 64): Raster {
  const r = new Raster(w, h)
  for (let y = 0; y < h; y++) r.rect(0, y, w, 1, SKY_NIGHT[Math.min(2, Math.floor((y / h) * 3))]!)
  // a few plain stars round it
  for (let i = 0; i < 18; i++) r.set((i * 37 + 11) % w, (i * 23 + 5) % (h - 8), hex(i % 3 ? '#c9d3e6' : '#fff8dc'))
  r.disc(w - 18, 14, 6, hex('#fff3c4'))
  r.disc(w - 15, 13, 5, SKY_NIGHT[0])
  drawNamedStars(r, [{ x: 0.42, y: 0.35, name: drawnWords(name) || 'YOUR STAR' }], 8, h - 14, [w - 18, 14, 6])
  return r
}

/** The rider's statue: their rider on their bike in bronze on its plinth, on a strip of grass. */
export function drawStatuePreview(look: Look, name: string, sprites: SpriteCache, w = 96, h = 72): Raster {
  const r = new Raster(w, h)
  r.fill(SKY_DAY)
  ground(r, h - 10)
  const s = sprites.get({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look })
  drawStatue(r, w / 2, h - 10, bronzeOf(s), drawnWords(name) || 'YOU')
  return r
}

/** A named climb's sign at the foot of a hill. */
export function drawHillPreview(name: string, w = 120, h = 56): Raster {
  const r = new Raster(w, h)
  r.fill(SKY_DAY)
  // the hill behind, rising to the right
  for (let x = 0; x < w; x++) {
    const top = Math.round(h - 8 - Math.max(0, (x - 40) * 0.45))
    r.rect(x, top, 1, h - top, x % 7 === 0 ? GRASS_D : GRASS)
  }
  ground(r, h - 8)
  drawHillSign(r, 34, h - 8, drawnWords(name) || 'YOUR HILL')
  return r
}

/** A billboard as a friend's road shows it: the rider's look, their words, their first name. */
export function drawBoardPreview(look: Look, words: string, name: string, sprites: SpriteCache): Raster {
  const r = new Raster(BOARD_W + 4, BOARD_H + 4)
  r.fill(NIGHT)
  r.rect(1, 1, BOARD_W + 2, BOARD_H + 2, hex('#3a3d44'))
  const s = sprites.get({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look })
  const said = drawnLines(words, 12, 3)
  const lines = said.length > 0 ? said : ['YOUR WORDS HERE']
  const first = drawnWords(name) || 'YOU'
  r.blit(friendBoardPicture(`preview|${lines.join('/')}|${first}|${lookKey(look)}`, s, lines, first), 2, 2)
  return r
}
