// Your cloud in the shop (sky.ts): the rider themselves in a ride, or arriving
// by an entrance on a loop, in a little patch of sky. The ride bubbles, beams
// and grumbles as it does over a friend's ride (a storm cloud rumbling every
// few seconds as if they'd cheered, the UFO beaming a coin down); an entrance
// plays, holds, and plays again. Pure, so the shop and its tests draw the
// same picture. Under Reduce Motion (`still`), a still picture: the ride, or
// the cloud with its entrance's still picture beside it.
import { AvatarClock } from '../avatar/animate'
import { cloudHead, LOUNGE, watcherCloudScene, type CloudHead } from '../community/watch-cloud'
import { RIDE_H, rideW, RUMBLE_MS, type SkyRide } from '../community/watch-rides'
import { alpha, pack } from '../pixel-road/color'
import { arrivalPose, ENTRANCE_MS } from '../pixel-road/sky-entrances'
import { drawSkyProps, type SkyCloud } from '../pixel-road/sky-props'
import type { Look } from '../wardrobe/look'
import type { Moment } from './moments'
import { entranceOf, rideOf } from './sky'

export interface SkyPreviewInput {
  /** The shop item: a ride or an entrance. */
  item: string
  look: Look
  /** Their name for a blimp's side (watch-rides.ts skyName), or null. */
  name: string | null
  /** For an entrance, what they ride in on (their own, or a plain cloud). */
  ride: SkyRide | null
  /** s since the preview began. */
  t: number
  still: boolean
  /** The picture, art px. */
  w: number
  h: number
}

/** The sky behind it: light, a little paler toward the bottom. */
const SKY_TOP = pack(143, 195, 240)
const SKY_BOTTOM = pack(191, 224, 250)
/** The band's top in the preview, art px: an entrance comes out of it, as over a ride. */
const CEILING = 4
/** How long an entrance waits before it plays again, ms. */
const ENTRANCE_REST_MS = 1_400
/** The storm rumbles, and the UFO beams a coin, this often, ms. */
const SHOW_EVERY_MS = 3_200

const POSE = { ...new AvatarClock(1, 0.7).pose(0, true), ...LOUNGE }
const heads = new WeakMap<Look, CloudHead>()
const headOf = (look: Look): CloudHead => {
  let t = heads.get(look)
  if (t === undefined) {
    t = cloudHead(look, POSE)
    heads.set(look, t)
  }
  return t
}

let scratch = new Uint32Array(0)

/** The preview into `px` (w × h, packed pixels). */
export function drawSkyPreview(px: Uint32Array, p: SkyPreviewInput): void {
  const { w, h } = p
  for (let y = 0; y < h; y++) {
    const k = y / Math.max(1, h - 1)
    const c = pack(Math.round(143 + (191 - 143) * k), Math.round(195 + (224 - 195) * k), Math.round(240 + (250 - 240) * k))
    px.fill(y === 0 ? SKY_TOP : y === h - 1 ? SKY_BOTTOM : c, y * w, (y + 1) * w)
  }
  const ride = rideOf(p.item) ?? p.ride
  const entrance = entranceOf(p.item)
  const bw = rideW(ride)
  const homeX = Math.round((w - bw) / 2)
  // down far enough for what's on their head over the cloud, if the picture has room
  const head = headOf(p.look)
  const homeY = Math.max(CEILING, Math.min(h - RIDE_H, head.over))
  const ms = p.t * 1000
  // a clock of its own, far from zero, so a moment "at" a time is always in the past
  const now = 1e9 + ms
  const loop = entrance ? ENTRANCE_MS[entrance] + ENTRANCE_REST_MS : SHOW_EVERY_MS
  const arrivedAt = entrance ? now - (p.still ? 300 : ms % loop) : undefined
  const geo = { boxW: w, left: homeX, top: homeY, w: bw, h: RIDE_H, ceiling: CEILING, floor: h }
  const pose = arrivalPose(entrance, arrivedAt, now, p.still, geo)
  const showAt = now - (ms % SHOW_EVERY_MS) + 400
  const rumbleAt = ride === 'storm' && !entrance ? (p.still ? now - 200 : showAt) : null
  const moments: Moment[] = ride === 'ufo' && !entrance ? [{ id: `beam-${Math.floor(ms / SHOW_EVERY_MS)}`, kind: 'tip', from: 'me', at: p.still ? now - 300 : showAt, amount: 10 }] : []
  const cloud: SkyCloud = { id: 'me', x: homeX + pose.dx, y: homeY + pose.dy, w: bw, h: RIDE_H, arriving: pose.landed ? null : { u: pose.u, fromX: 0, fromY: 0 }, ride, entrance, homeX, homeY, rumbleAt }
  if (scratch.length !== w * h) scratch = new Uint32Array(w * h)
  drawSkyProps(scratch, { w, h, clouds: [cloud], moments, greeted: { me: now - 60_000 }, arrived: arrivedAt === undefined ? {} : { me: arrivedAt }, now, still: p.still, target: { hands: [w / 2, h + 8], ahead: [w / 2, h + 8], head: [w / 2, h + 4] }, ceiling: CEILING, floor: h })
  over(px, scratch, w, h, 0, 0, w, h, 0)
  if (pose.shown < 0.5) return
  const r = rumbleAt === null ? null : (now - rumbleAt) / RUMBLE_MS
  const { art } = watcherCloudScene(p.look, POSE, head, 0, false, ride ? { ride, t: p.still ? 0 : p.t, still: p.still, rumble: r !== null && r >= 0 && r < 1 ? r : null, name: p.name, colour: p.look.jersey.base } : null)
  // nothing over the band's top, as over a ride: a cloud coming down comes out of it (landed, a tall hat may go over it)
  over(px, art.px, art.w, art.h, Math.round(cloud.x), Math.round(cloud.y) - head.over, w, h, pose.landed ? 0 : CEILING)
}

/** Lays `src` (sw × sh) over `dst` (dw × dh) at (ox, oy), blending what's see-through, never above row `top`. */
function over(dst: Uint32Array, src: Uint32Array, sw: number, sh: number, ox: number, oy: number, dw: number, dh: number, top: number): void {
  for (let y = 0; y < sh; y++) {
    const Y = y + oy
    if (Y < top || Y >= dh) continue
    for (let x = 0; x < sw; x++) {
      const X = x + ox
      if (X < 0 || X >= dw) continue
      const c = src[y * sw + x]!
      const a = alpha(c)
      if (a === 0) continue
      const i = Y * dw + X
      if (a === 255) {
        dst[i] = c >>> 0
        continue
      }
      const d = dst[i]!
      const k = a / 255
      const mixc = (s: number) => Math.round(((c >>> s) & 255) * k + ((d >>> s) & 255) * (1 - k))
      dst[i] = pack(mixc(0), mixc(8), mixc(16))
    }
  }
}
