import { describe, expect, it } from 'vitest'
import { BIOME_IDS, BLEND_M, SEGMENT_MIN_M, SEGMENT_SPAN_M, biomeAt, createWorld, weightOf } from './biomes'
import { bayer, fbm, hash, seedFromId, vnoise } from './noise'
import { cityBridgeAt, PX_PER_M, ROAD_HEIGHT_MAX, roadHeight, visualGradePct } from './road'

describe('noise', () => {
  it('is deterministic and stays in [0, 1)', () => {
    for (let i = -500; i < 500; i++) {
      expect(hash(i, 7)).toBe(hash(i, 7))
      for (const v of [hash(i, 3), vnoise(i * 0.37, 3), fbm(i * 0.11, 9)]) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThan(1)
      }
    }
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(bayer(x, y)).toBeGreaterThan(0)
  })

  it('turns a ride id into a stable seed', () => {
    expect(seedFromId('ride-1')).toBe(seedFromId('ride-1'))
    expect(seedFromId('ride-1')).not.toBe(seedFromId('ride-2'))
  })
})

describe('the world', () => {
  it('is the same for the same seed, and different for another', () => {
    const a = createWorld(42)
    const b = createWorld(42)
    const c = createWorld(43)
    const seq = (w: typeof a) => Array.from({ length: 20 }, (_, i) => w.segment(i).biome).join()
    expect(seq(a)).toBe(seq(b))
    expect(seq(a)).not.toBe(seq(c))
  })

  it('makes each biome 3 to 6 km, never twice in a row, and every biome within any nine', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const w = createWorld(seed * 7919)
      for (let i = 0; i < 60; i++) {
        const s = w.segment(i)
        expect(s.lengthM).toBeGreaterThanOrEqual(SEGMENT_MIN_M)
        expect(s.lengthM).toBeLessThanOrEqual(SEGMENT_MIN_M + SEGMENT_SPAN_M)
        if (i > 0) {
          expect(s.biome).not.toBe(w.segment(i - 1).biome)
          expect(s.startM).toBe(w.segment(i - 1).startM + w.segment(i - 1).lengthM)
        }
        if (i >= 8) expect(new Set(Array.from({ length: 9 }, (_, k) => w.segment(i - k).biome)).size).toBe(BIOME_IDS.length)
      }
    }
  })

  it('finds the segment for any distance, and blends only over the last stretch', () => {
    const w = createWorld(99)
    for (let m = 0; m < 80_000; m += 37) {
      const s = w.segmentAt(m)
      expect(m).toBeGreaterThanOrEqual(s.startM)
      expect(m).toBeLessThan(s.startM + s.lengthM)
      const mix = biomeAt(w, m)
      expect(mix.t).toBeGreaterThanOrEqual(0)
      expect(mix.t).toBeLessThanOrEqual(1)
      if (mix.t > 0) expect(s.startM + s.lengthM - m).toBeLessThanOrEqual(BLEND_M)
      expect(weightOf(mix, mix.a) + (mix.a === mix.b ? 0 : weightOf(mix, mix.b))).toBeCloseTo(1)
    }
    expect(w.segmentAt(-10).index).toBe(0)
  })

  it('finds the segment in a step or two at any distance, riding on or jumping back', () => {
    const w = createWorld(7)
    const fresh = createWorld(7)
    // a long ride, forward: the same answers as a world asked cold, and each lookup starts where the last one landed
    for (let m = 0; m < 400_000; m += 50) expect(w.segmentAt(m)).toEqual(fresh.segmentAt(m))
    // and a jump back to the start (a new ride on the same seed) still finds the right one
    expect(w.segmentAt(10).index).toBe(0)
    expect(w.segmentAt(250_000)).toEqual(fresh.segmentAt(250_000))
  })
})

describe('the drawn road', () => {
  it('stays within its bounds and never jumps, across biomes and bridges', () => {
    let steep = 0
    let samples = 0
    let bridges = 0
    // eight seeds of 15 km each: every biome many times over, every bridge's ramps
    for (let seed = 1; seed <= 8; seed++) {
      const w = createWorld(seed * 104729)
      let prev = roadHeight(w, 0)
      for (let m = 0.25; m < 15_000; m += 0.25) {
        const h = roadHeight(w, m)
        expect(Math.abs(h)).toBeLessThanOrEqual(ROAD_HEIGHT_MAX)
        expect(Math.abs(h - prev)).toBeLessThan(0.8)
        prev = h
        if (Math.round(m * 4) % 20 === 0) {
          samples++
          if (visualGradePct(w, m) > 4.5) steep++
          if (cityBridgeAt(w, m) >= 1) bridges++
        }
      }
    }
    // the rider stands on a fair share of it, but it is not all climbing
    expect(steep / samples).toBeGreaterThan(0.02)
    expect(steep / samples).toBeLessThan(0.35)
    expect(bridges).toBeGreaterThan(0)
  }, 60_000)

  it('puts the bridge only in the city, flat on the deck', () => {
    const w = createWorld(5)
    for (let m = 0; m < 200_000; m += 25) {
      const f = cityBridgeAt(w, m)
      if (f > 0) expect(w.segmentAt(m).biome).toBe('city')
      if (f >= 1) expect(roadHeight(w, m)).toBeCloseTo(6)
    }
    expect(PX_PER_M).toBe(10)
  })
})
