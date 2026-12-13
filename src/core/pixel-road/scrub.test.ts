import { describe, expect, it } from 'vitest'
import { createWorld } from './biomes'
import { hex } from './color'
import { renderFrame, type SceneInput } from './frame'
import { seedFromId } from './noise'
import { Raster } from './raster'
import { PX_PER_M, type RoadShape } from './road'
import { scrubMask } from './scrub'
import { SpriteCache } from './sprites'
import { CLEAR } from './weather'

// A ride moment never carries the rider's road packs, nor the friends' names on the fans' signs: the moment's picture
// gets the road with no packs painted over wherever the packs changed it and the picture shows the road.

const W = 320
const CAMERA_M = 400
const HILL: RoadShape = (() => {
  const h = (m: number) => 17 * Math.exp(-(((m - CAMERA_M - 12) / 17) ** 2)) - 5
  return { height: h, bridge: () => 0, poseGradePct: (m) => ((h(m + 0.5) - h(m - 0.5)) / PX_PER_M) * 80 }
})()
const scene = (packs: SceneInput['packs']): SceneInput => ({
  world: createWorld(seedFromId('moment')),
  artW: W,
  riderX: 100,
  cameraM: CAMERA_M,
  animS: 1.5,
  weather: CLEAR,
  night: 0,
  cast: [{ kind: 'rider', x: 100, crankRad: 1, wheelM: CAMERA_M, standing: true }],
  boards: null,
  road: HILL,
  packs,
})
const draw = (s: SceneInput) => {
  const r = new Raster(W, 216)
  renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
  return r.px
}

describe('ride moments without the road packs', () => {
  it('paints the road with no packs back wherever the packs changed it, and leaves what covers the road alone', () => {
    const packs = { crowd: ['JAX', 'MEGATRON'], mariachi: true, moon: true, bursts: [{ ageS: 1.2, n: 0 }] }
    const shown = draw(scene(packs))
    const plain = draw(scene(null))
    // the window's picture: the road as shown, with a box of numbers over its top left corner
    const box = { x0: 4, y0: 4, x1: 90, y1: 40 }
    const BOX = hex('#182740')
    const inBox = (i: number) => i % W >= box.x0 && i % W < box.x1 && Math.floor(i / W) >= box.y0 && Math.floor(i / W) < box.y1
    const picture = shown.map((c, i) => (inBox(i) ? BOX : c))
    // the picture with a little JPEG noise on it; the box's own pixels are left out by where it is (compose.ts
    // overlayRects), since a dark box over the moon's dark sky could be the same colour
    const seen = (i: number) => (inBox(i) ? null : (picture[i]! & 0xfffefefe) | 0x00010101)
    const mask = scrubMask(shown, plain, seen)
    const moment = picture.map((c, i) => (mask[i] ? plain[i]! : c))
    for (let i = 0; i < moment.length; i++) expect(moment[i], `${i % W},${Math.floor(i / W)}`).toBe(inBox(i) ? BOX >>> 0 : plain[i])
    // the packs had changed a lot of it (the moon), so there was something to take out
    expect(mask.reduce((n, v) => n + v, 0)).toBeGreaterThan(W * 100)
  })

  it('only paints where the packs changed the road, and where the picture shows it', () => {
    const shown = Uint32Array.from([1, 2, 3, 4].map((v) => hex(`#${v}0${v}0${v}0`)))
    const plain = Uint32Array.from([shown[0]!, hex('#000000'), hex('#000000'), hex('#000000')])
    const mask = scrubMask(shown, plain, (i) => (i === 3 ? null : i === 2 ? hex('#ffffff') : shown[i]!))
    // 0 unchanged, 1 changed and showing, 2 changed but covered, 3 outside the section
    expect([...mask]).toEqual([0, 1, 0, 0])
  })
})
