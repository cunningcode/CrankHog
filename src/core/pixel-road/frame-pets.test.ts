import { describe, expect, it } from 'vitest'
import { createWorld } from './biomes'
import { hex } from './color'
import { renderFrame, type SceneInput } from './frame'
import { ART_H } from './layout'
import { Raster } from './raster'
import { SpriteCache } from './sprites'
import { CLEAR } from './weather'
import { DEFAULT_OUTFIT, resolveLook, withPetFed } from '../wardrobe'

// A pet grown by treats on the road (core/wardrobe/pet-growth.ts): drawn behind the rider on layers of its own, and
// cleared where other riders ride, so it never paints over the coach and never cuts into the rider's own cape.
const world = createWorld(2026)
const CAPE = [hex('#8f0b20') >>> 0, hex('#c8102e') >>> 0]

function frame(fed: number, coachX: number): Raster {
  const look = withPetFed(resolveLook({ ...DEFAULT_OUTFIT, back: 'back.cape', pet: 'pet.drone' }, '#2456c9'), fed)
  const s = {
    world,
    artW: 384,
    riderX: 123,
    cameraM: 1999.5,
    animS: 12,
    weather: CLEAR,
    night: 0,
    cast: [
      { kind: 'coach', x: coachX, crankRad: 1, wheelM: 2000, standing: false, jerseyHue: 160 },
      { kind: 'rider', x: 123, crankRad: 0.3, wheelM: 2000, standing: false, look, ride: { effort: null, speedKmh: 30, moving: true, still: true } },
    ],
    boards: null,
  } as unknown as SceneInput
  const r = new Raster(384, ART_H)
  renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
  return r
}
const cape = (r: Raster): number => r.px.reduce((n, p) => n + (CAPE.includes(p >>> 0) ? 1 : 0), 0)

describe('a pet grown by treats on the road', () => {
  it('leaves the rider’s cape whole wherever the coach rides', () => {
    const whole = cape(frame(0, 300))
    expect(whole).toBeGreaterThan(100)
    for (const coachX of [123, 115, 300]) for (const fed of [1, 25, 50]) expect(cape(frame(fed, coachX)), `coach at ${coachX}, ${fed} treats`).toBe(whole)
  })
})
