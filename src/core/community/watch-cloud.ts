// A friend watching a ride, drawn as they sit in the sky: their avatar's head
// and shoulders (core/avatar/figure.ts), in their own colours, popping out of
// a pixel cloud, or out of whatever they bought to watch from instead (a
// Hogbucks ride, watch-rides.ts: a storm cloud, a hot tub, a blimp, a UFO, a
// throne). Pure, in the avatar's packed pixels, so the Pixel Road, the 3D view
// and the watcher's own screen all draw the same cloud.
import { Art } from '../avatar/art'
import { drawFigure, figurePhoto } from '../avatar/figure'
import type { PhotoBox } from '../pixel-road/clav-head'
import type { ArmPose, Pose } from '../avatar/animate'
import type { Look } from '../wardrobe/look'
import { CLOUD_PUFFS, drawPuffs, drawRideBack, drawRideFront, RIDE_H, rideW, type RideFrame } from './watch-rides'

export const CLOUD_W = 52
export const CLOUD_H = RIDE_H
/** Where drawFigure stands the figure's feet. */
const FEET = 110
/** How much of the figure shows over the cloud, from the top of its head, art px. */
const SHOWN = 34

/** Arms for a figure lounging on a cloud: a hand on the hip, a chin on the other. */
export const LOUNGE: { armL: ArmPose; armR: ArmPose } = { armL: 'hip', armR: 'chin' }

/**
 * The top of the figure's head as it lounges, art px in drawFigure's picture, so raised arms never move the head. The
 * secret rider's photo head (`photoHead`, avatar/figure.ts `figurePhoto`) is taller than the cloud has room for over
 * it, so it starts at the very top, its eyes and nose clear of the cloud.
 */
export function figureTop(look: Look, pose: Pose, photoHead = false): number {
  const lounging = { ...pose, ...LOUNGE, lift: 0 }
  const photo = photoHead ? figurePhoto(look, lounging, FEET) : null
  if (photo) return Math.floor(photo.y) + 2
  const fig = drawFigure(look, lounging, FEET)
  for (let y = 0; y < fig.h; y++) for (let x = 0; x < fig.w; x++) if (fig.px[y * fig.w + x]! >>> 24 > 0) return y - 4
  return 0
}

/** The figure's middle in its picture, from its feet (the arms reach out either way, so not from its outline). */
function middleOf(fig: Art): number {
  let left = fig.w
  let right = 0
  for (let x = 0; x < fig.w; x++)
    if (fig.px[(FEET - 1) * fig.w + x]! >>> 24 > 0) {
      left = Math.min(left, x)
      right = Math.max(right, x)
    }
  return left <= right ? Math.round((left + right) / 2) : fig.w >> 1
}

/**
 * The watcher on their cloud, CLOUD_W × CLOUD_H: `pose` is their avatar's (core/avatar/animate.ts, arms already
 * chosen), `top` where their head starts (figureTop), `bob` the cloud and figure risen a pixel as they float.
 */
export function drawWatcherCloud(look: Look, pose: Pose, top: number, bob: 0 | 1): Art {
  return watcherCloudScene(look, pose, top, bob).art
}

/**
 * The watcher on their cloud as drawWatcherCloud draws it, and, with `photoHead`, the secret rider's figure without its
 * pixel head and where the photo goes (art px, avatar/figure.ts `figurePhoto`): the page draws the photo over the
 * figure and lays `front` (the cloud, or the front of their ride) back over it, so the head comes out of the cloud.
 * `photo` is null for anyone else. With `ride`, they sit in that (watch-rides.ts), `rideW(ride)` across.
 */
export function watcherCloudScene(look: Look, pose: Pose, top: number, bob: 0 | 1, photoHead = false, ride: RideFrame | null = null): { art: Art; photo: PhotoBox | null; front: Art } {
  const still = { ...pose, lift: 0 }
  const fig = drawFigure(look, still, FEET, { photoHead })
  const w = rideW(ride?.ride)
  const out = new Art(w, CLOUD_H)
  const cx = middleOf(fig)
  const p = photoHead ? figurePhoto(look, still, FEET) : null
  const photo = p ? { ...p, x: p.x - cx + (w >> 1), y: p.y - top + 2 + bob } : null
  if (ride) drawRideBack(out, bob, ride)
  for (let y = 0; y < SHOWN; y++) {
    const oy = y + 2 + bob
    if (oy >= CLOUD_H) break
    for (let x = 0; x < w; x++) {
      const c = fig.get(cx - (w >> 1) + x, top + y)
      if (c >>> 24 !== 0) out.dot(x, oy, c)
    }
  }
  if (!ride) {
    drawPuffs(out, bob, CLOUD_PUFFS)
    return { art: out, photo, front: watcherCloud(bob) }
  }
  drawRideFront(out, bob, ride)
  // the front alone, only when a photo head needs it laid back over
  let front = watcherCloud(bob)
  if (photo) {
    front = new Art(w, CLOUD_H)
    drawRideFront(front, bob, ride)
  }
  return { art: out, photo, front }
}

const clouds: Partial<Record<0 | 1, Art>> = {}
/** The cloud alone (made once for each bob), for the page to lay back over a photo head so the head comes out of it. */
export function watcherCloud(bob: 0 | 1): Art {
  let art = clouds[bob]
  if (!art) {
    art = new Art(CLOUD_W, CLOUD_H)
    drawPuffs(art, bob, CLOUD_PUFFS)
    clouds[bob] = art
  }
  return art
}
