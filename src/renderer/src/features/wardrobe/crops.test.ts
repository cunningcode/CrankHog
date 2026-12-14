import { describe, expect, it } from 'vitest'
import { ART_H, CLEAR, Raster, renderFrame, SpriteCache, type FrameCaches } from '@core/pixel-road'
import { snapshotLayout, snapshotScene } from '@core/pixel-road/snapshot'
import { DEFAULT_OUTFIT, itemsFor, resolveLook, type ExtraSlot, type Look } from '@core/wardrobe'
import { BRAND_COLORS } from '@shared/brand'
import { SCENE_W, tileCrop, WHEELS_Y } from './crops'

// Every item drawn round the rider fits its part's tile: the Locker's and the Trough's tiles crop the study road
// (pixel.tsx) to tileCrop(slot), so a tall flag or a boombox out back must never run off its picture.

const caches: FrameCaches = { sprites: new SpriteCache(512), sky: new Map() }
const layout = snapshotLayout(SCENE_W, ART_H, 1)
const { scene } = snapshotScene({ rideId: 'wardrobe-study', distanceM: 3_400, movingS: 0, endedAt: 0 }, layout, { timeZone: 'UTC', offsetMin: 0 })

/** The study road with the rider in `look`, as the tiles draw it, `tick` steps of the extras' animation in. */
function draw(look: Look, tick: number): Uint32Array {
  const px = new Uint32Array(layout.artW * ART_H)
  renderFrame(new Raster(layout.artW, ART_H, px), { ...scene, night: 0, animS: tick * 0.11, weather: CLEAR, cast: scene.cast.map((c) => (c.kind === 'rider' ? { ...c, look, photoHead: false } : c)) }, caches)
  return px
}

/** Where an item changes the picture over the default rider, over a loop of its animation, art px from the wheels. */
function extent(id: string, slot: ExtraSlot) {
  const look = resolveLook({ ...DEFAULT_OUTFIT, [slot]: id }, BRAND_COLORS.stayer)
  const plain = resolveLook(DEFAULT_OUTFIT, BRAND_COLORS.stayer)
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  for (let tick = 0; tick < 16; tick++) {
    const a = draw(plain, tick)
    const b = draw(look, tick)
    for (let y = 0; y < ART_H; y++)
      for (let x = 0; x < layout.artW; x++) {
        if (a[y * layout.artW + x] === b[y * layout.artW + x]) continue
        box.x0 = Math.min(box.x0, x - layout.riderX)
        box.x1 = Math.max(box.x1, x - layout.riderX + 1)
        box.y0 = Math.min(box.y0, y - WHEELS_Y)
        box.y1 = Math.max(box.y1, y - WHEELS_Y + 1)
      }
  }
  return box
}

/** Beams that go on out of any picture, as they're meant to. */
const BEAMS = new Set(['face.lasers'])

describe('tile crops', () => {
  for (const slot of ['bits', 'back', 'hat', 'face', 'wheels'] as const) {
    it(`fit every ${slot} item`, () => {
      const crop = tileCrop(slot)
      for (const item of itemsFor(slot)) {
        if (item.swatch || item.id.endsWith('.none') || BEAMS.has(item.id)) continue
        const box = extent(item.id, slot)
        expect({ id: item.id, inside: box.x0 >= crop.x0 && box.x1 <= crop.x1 && box.y0 >= crop.y0 && box.y1 <= crop.y1, box }).toMatchObject({ id: item.id, inside: true })
      }
    })
  }
})
