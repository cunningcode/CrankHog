// The golden hog statue (the Big Hog's first size, core/hogbucks/big-hog-unlocks.ts):
// once the whole community has fed the Big Hog that far, a gold hog stands on
// a stone plinth back in the tree line on every rider's road. It's a statue of
// a hog, not of Sir Loin: no rider, no pink, a stout generic hog with a plaque.
// Still always (a statue), so Reduce Motion needs nothing of its own; scenery
// only, never the grade, the trainer or speed; drawn with the tree line, so
// behind the road, the riders, the coach and Sir Loin.
//
// Where it stands is a pure function of the distance, the same on every ride:
// one just after the start, so it's seen, then one every STATUE_EVERY_M, each
// on a boundary between two billboards' stretches (billboards.ts: a board
// stands 20 % to 80 % into its stretch), so a statue and a board never meet.
import { BOARD_PARALLAX, isDark, SLOT_M } from './billboards'
import { hex, mix, toHex } from './color'
import { OBJ_BASE } from './layout'
import { bake, INK, type Block } from './props'
import type { Raster } from './raster'
import { PX_PER_M } from './road'

/** A statue every this far, m: on a boundary between billboards' stretches. */
export const STATUE_EVERY_M = 4 * SLOT_M
/** And one this far from the start, m: clear of the boards before recording (32 m, then every 120) and of the first board on the ride (100 m on). */
export const START_STATUE_M = 60
/** How fast the tree line it stands in scrolls, against the road. */
export const STATUE_PARALLAX = BOARD_PARALLAX

const STONE = { light: '#c9ccd2', mid: '#9aa0aa', dark: '#6b7079' }
const DUSK = '#1b2433'

// a stout hog side on, facing the way the road comes from: snout and nostril, an eye, an ear up, the back rising
// behind the neck, the belly shaded, four legs and a curl of tail; on a stone plinth with a gold plaque
const ROWS = [
  '....ee..................',
  '...eyye.................',
  '...yyyy.....wwwwwww.....',
  '..yyyyyyy.wwyyyyyyyww...',
  '.yyykyyyyyyyyyyyyyyyyy..',
  'oyyyyyyyyyyyyyyyyyyyyyy.',
  'oyyyyyyyyyyyyyyyyyyyyyyee',
  'okyyyyyyyyyyyyyyyyyyyy.e.',
  '.oyyyyyyyyyyyyyyyyyyyyee.',
  '...eyyyyyyyyyyyyyyyyye...',
  '....ee.ee.....ee.ee......',
  '....ee.ee.....ee.ee......',
  'llllllllllllllllllllllll',
  '.ssssssssyyyyyyssssssss.',
  '.sssssssyeeeeeeysssssss.',
  '.ssssssssyyyyyyssssssss.',
  '.ssssssssssssssssssssss.',
  '.dddddddddddddddddddddd.',
]

const pal = (night: boolean): Record<string, string> => {
  const c = (h: string) => (night ? toHex(mix(hex(h), hex(DUSK), 0.45)) : h)
  return { y: c(INK.gold), w: c(INK.goldLight), e: c(INK.goldEdge), o: c('#c99a2a'), k: c('#7a5410'), l: c(STONE.light), s: c(STONE.mid), d: c(STONE.dark) }
}

/** The statue by day and after dark (dimmed toward the night sky, still gold). */
export const STATUE: { readonly day: Block; readonly night: Block } = { day: bake(ROWS, pal(false)), night: bake(ROWS, pal(true)) }

/** How far it reaches either side of its middle, art px. */
export const STATUE_REACH = Math.ceil(STATUE.day.w / 2)

/** Where statue `k` stands, m along the world: the one after the start, then every STATUE_EVERY_M. */
export const statueAtM = (k: number): number => (k <= 0 ? START_STATUE_M : k * STATUE_EVERY_M)

/** No more than this many statues are ever in view (they stand kilometres apart). */
const MAX_IN_VIEW = 4
const IN_VIEW = new Float64Array(MAX_IN_VIEW)

/**
 * The statues in view: their middles across the screen, art px, left to right, written into `out` (a buffer kept for
 * it, so a frame allocates nothing); returns how many.
 */
export function statuesInView(artW: number, riderX: number, cameraM: number, out: Float64Array = IN_VIEW): number {
  const scale = PX_PER_M * STATUE_PARALLAX
  const off = (cameraM * PX_PER_M - riderX) * STATUE_PARALLAX
  const lo = off - STATUE_REACH
  const hi = off + artW + STATUE_REACH
  let n = 0
  const first = START_STATUE_M * scale
  if (first >= lo && first <= hi) out[n++] = first - off
  const per = STATUE_EVERY_M * scale
  for (let k = Math.max(1, Math.ceil(lo / per)); k * per <= hi && n < out.length; k++) out[n++] = k * per - off
  return n
}

/** Draws the statues in view, standing on the tree line's ground (`OBJ_BASE`). `night` 0 by day to 1 by night. */
export function drawStatues(r: Raster, artW: number, riderX: number, cameraM: number, night: number): void {
  const b = isDark(night) ? STATUE.night : STATUE.day
  const n = statuesInView(artW, riderX, cameraM)
  for (let i = 0; i < n; i++) r.blit(b, Math.round(IN_VIEW[i]! - b.w / 2), OBJ_BASE - b.h + 1)
}
