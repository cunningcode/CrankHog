// A friend watching a ride, drawn as they sit in the sky: their avatar's head
// and shoulders (core/avatar/figure.ts), in their own colours, popping out of
// a pixel cloud. Pure, in the avatar's packed pixels, so the Pixel Road, the
// 3D view and the watcher's own screen all draw the same cloud.
import { Art } from '../avatar/art'
import { drawFigure } from '../avatar/figure'
import type { ArmPose, Pose } from '../avatar/animate'
import { pack } from '../pixel-road/color'
import type { Look } from '../wardrobe/look'

export const CLOUD_W = 52
export const CLOUD_H = 52
/** Where drawFigure stands the figure's feet. */
const FEET = 110
/** How much of the figure shows over the cloud, from the top of its head, art px. */
const SHOWN = 34
/** The cloud's puffs: centre x, centre y, radius, over a flat bottom. */
const PUFFS: readonly (readonly [number, number, number])[] = [
  [10, 42, 8],
  [20, 36, 10],
  [32, 35, 11],
  [43, 41, 8],
]
const CLOUD_TOP = 24
const CLOUD_BOTTOM = 48
const LIGHT = pack(251, 253, 255)
const MID = pack(228, 238, 250)
const SHADE = pack(201, 220, 242)
/** The stickers' night (core/crew-race/stickers.ts OUTLINE), round the cloud. */
const OUTLINE = pack(30, 27, 41)

/** Arms for a figure lounging on a cloud: a hand on the hip, a chin on the other. */
export const LOUNGE: { armL: ArmPose; armR: ArmPose } = { armL: 'hip', armR: 'chin' }

/** The top of the figure's head as it lounges, art px in drawFigure's picture, so raised arms never move the head. */
export function figureTop(look: Look, pose: Pose): number {
  const fig = drawFigure(look, { ...pose, ...LOUNGE, lift: 0 }, FEET)
  for (let y = 0; y < fig.h; y++) for (let x = 0; x < fig.w; x++) if (fig.px[y * fig.w + x]! >>> 24 > 0) return y - 4
  return 0
}

function inCloud(x: number, y: number, bob: number): boolean {
  if (y < CLOUD_TOP + bob || y > CLOUD_BOTTOM + bob) return false
  return PUFFS.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy - bob) ** 2 <= r * r)
}

/**
 * The watcher on their cloud, CLOUD_W × CLOUD_H: `pose` is their avatar's (core/avatar/animate.ts, arms already
 * chosen), `top` where their head starts (figureTop), `bob` the cloud and figure risen a pixel as they float.
 */
export function drawWatcherCloud(look: Look, pose: Pose, top: number, bob: 0 | 1): Art {
  const fig = drawFigure(look, { ...pose, lift: 0 }, FEET)
  const out = new Art(CLOUD_W, CLOUD_H)
  // the figure's middle, from its feet (the arms reach out either way, so not from its outline)
  let left = fig.w
  let right = 0
  for (let x = 0; x < fig.w; x++)
    if (fig.px[(FEET - 1) * fig.w + x]! >>> 24 > 0) {
      left = Math.min(left, x)
      right = Math.max(right, x)
    }
  const cx = left <= right ? Math.round((left + right) / 2) : fig.w >> 1
  for (let y = 0; y < SHOWN; y++) {
    const oy = y + 2 + bob
    if (oy >= CLOUD_H) break
    for (let x = 0; x < CLOUD_W; x++) {
      const c = fig.get(cx - (CLOUD_W >> 1) + x, top + y)
      if (c >>> 24 !== 0) out.dot(x, oy, c)
    }
  }
  for (let y = 0; y < CLOUD_H; y++)
    for (let x = 0; x < CLOUD_W; x++) {
      if (inCloud(x, y, bob)) out.dot(x, y, y > 44 + bob ? SHADE : y > 40 + bob ? MID : LIGHT)
      else if (inCloud(x - 1, y, bob) || inCloud(x + 1, y, bob) || inCloud(x, y - 1, bob) || inCloud(x, y + 1, bob)) out.dot(x, y, OUTLINE)
    }
  return out
}
