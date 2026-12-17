// A friend watching a ride, drawn as they sit in the sky: their avatar's head
// and shoulders (core/avatar/figure.ts), in their own colours, popping out of
// a pixel cloud, or out of whatever they bought to watch from instead (a
// Hogbucks ride, watch-rides.ts: a storm cloud, a hot tub, a blimp, a UFO, a
// throne). Pure, in the avatar's packed pixels, so the Pixel Road, the 3D view
// and the watcher's own screen all draw the same cloud.
import { Art } from '../avatar/art'
import { drawFigure, figurePhoto, headAt } from '../avatar/figure'
import type { PhotoBox } from '../pixel-road/clav-head'
import type { ArmPose, Pose } from '../avatar/animate'
import type { Look } from '../wardrobe/look'
import { CLOUD_PUFFS, drawPuffs, drawRideBack, drawRideFront, RIDE_H, rideW, type RideFrame } from './watch-rides'

export const CLOUD_W = 52
export const CLOUD_H = RIDE_H
/** Where drawFigure stands the figure's feet. */
const FEET = 110
/**
 * The row of the cloud (bob 0) the chin sits on: the whole face over the cloud's puffs, and over the front of every ride
 * (watch-rides.ts keeps its rows above 22 clear in the middle), the neck and shoulders going down into it.
 */
const CHIN_AT = 21
/** The lowest row of the cloud the figure is drawn to: under the puffs, or a ride's front, from there down. */
const FIGURE_TO = 36
/** Clear rows kept over the tip of whatever's on their head. */
const OVER_GAP = 2

/**
 * Arms for a figure lounging on a cloud: hands on the hips, down in the cloud. Never a hand on the chin: with the whole
 * face over the cloud, it sat over the mouth (December 2026, Ray: the clouds still obscured friends' faces).
 */
export const LOUNGE: { armL: ArmPose; armR: ArmPose } = { armL: 'hip', armR: 'hip' }

/**
 * Where a watcher's figure goes on their cloud: `top` is the row of drawFigure's picture at the cloud's top row, so the
 * chin sits at CHIN_AT whatever they wear; `over` is how many rows over the cloud's own CLOUD_H box their head reaches
 * (a tall hat, a crown, a wizard's hat, or the secret rider's photo head), which watcherCloudScene adds over the cloud
 * so the head is never cut off or put down into the puffs (December 2026, Ray: "some heads are being obscured by their
 * clouds"). Worked out lounging, with no lift, so raised arms never move the head; the photo head is allowed for
 * whether or not its picture has come in, so the cloud doesn't jump when it does.
 */
export interface CloudHead {
  top: number
  over: number
}

export function cloudHead(look: Look, pose: Pose): CloudHead {
  const lounging = { ...pose, ...LOUNGE, lift: 0 }
  const photo = figurePhoto(look, lounging, FEET)
  const chin = photo ? Math.ceil(photo.y + photo.h) - 1 : headAt(lounging, FEET).hy + 11
  const top = chin - CHIN_AT
  let first = photo ? Math.floor(photo.y) : top
  const fig = drawFigure(look, lounging, FEET)
  search: for (let y = 0; y < fig.h; y++)
    for (let x = 0; x < fig.w; x++)
      if (fig.px[y * fig.w + x]! >>> 24 > 0) {
        first = Math.min(first, y)
        break search
      }
  return { top, over: Math.max(0, top - first + OVER_GAP) }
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
 * The watcher on their cloud, CLOUD_W × (CLOUD_H + head.over), the cloud at the bottom: `pose` is their avatar's
 * (core/avatar/animate.ts, arms already chosen), `head` where their figure goes (cloudHead), `bob` the cloud and figure
 * risen a pixel as they float.
 */
export function drawWatcherCloud(look: Look, pose: Pose, head: CloudHead, bob: 0 | 1): Art {
  return watcherCloudScene(look, pose, head, bob).art
}

/**
 * The watcher on their cloud as drawWatcherCloud draws it, and, with `photoHead`, the secret rider's figure without its
 * pixel head and where the photo goes (art px, avatar/figure.ts `figurePhoto`): the page draws the photo over the
 * figure and lays `front` (the cloud, or the front of their ride) back over it, so the head comes out of the cloud.
 * `photo` is null for anyone else. With `ride`, they sit in that (watch-rides.ts), `rideW(ride)` across. Every picture
 * is `head.over` rows taller than CLOUD_H, the cloud or ride in its bottom CLOUD_H rows, and so is `front` under a photo.
 */
export function watcherCloudScene(look: Look, pose: Pose, head: CloudHead, bob: 0 | 1, photoHead = false, ride: RideFrame | null = null): { art: Art; photo: PhotoBox | null; front: Art } {
  const { top, over } = head
  const still = { ...pose, lift: 0 }
  const fig = drawFigure(look, still, FEET, { photoHead })
  const w = rideW(ride?.ride)
  const out = new Art(w, CLOUD_H + over)
  // the cloud's own box, drawn as it always was; what of the head goes over it is drawn straight into `out`
  const box = over ? new Art(w, CLOUD_H) : out
  const cx = middleOf(fig)
  const p = photoHead ? figurePhoto(look, still, FEET) : null
  const photo = p ? { ...p, x: p.x - cx + (w >> 1), y: p.y - top + bob + over } : null
  if (ride) drawRideBack(box, bob, ride)
  for (let y = -over; y < FIGURE_TO; y++) {
    const by = y + bob
    if (by >= CLOUD_H) break
    const into = by < 0 ? out : box
    const iy = by < 0 ? by + over : by
    if (iy < 0) continue
    for (let x = 0; x < w; x++) {
      const c = fig.get(cx - (w >> 1) + x, top + y)
      if (c >>> 24 !== 0) into.dot(x, iy, c)
    }
  }
  let front = watcherCloud(bob)
  if (!ride) drawPuffs(box, bob, CLOUD_PUFFS)
  else {
    drawRideFront(box, bob, ride)
    // the front alone, only when a photo head needs it laid back over
    if (photo) {
      front = new Art(w, CLOUD_H)
      drawRideFront(front, bob, ride)
    }
  }
  if (box !== out) out.px.set(box.px, over * w)
  return { art: out, photo, front: photo && over ? raised(front, over) : front }
}

/** `art` with `over` clear rows on top, the size of the scene's picture. */
function raised(art: Art, over: number): Art {
  const out = new Art(art.w, art.h + over)
  out.paste(art, 0, over)
  return out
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
