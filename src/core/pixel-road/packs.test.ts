import { describe, expect, it } from 'vitest'
import { createWorld } from './biomes'
import { hex } from './color'
import { hslOf, pinkJersey } from './colour-rules'
import { renderFrame, type CastInput, type SceneInput } from './frame'
import { seedFromId } from './noise'
import { BURST_S, burstAt, PACK_COLOURS, summitsIn, type ScenePacks } from './packs'
import { BRAND, goldenPalette, moonPalette, ROLES } from './palettes'
import { itemById, resolveLook } from '../wardrobe'
import { Raster } from './raster'
import { PX_PER_M, type RoadShape } from './road'
import { SpriteCache, type Sprite, type SpriteKey } from './sprites'
import { BIOME_IDS } from './biomes'
import { CLEAR, easeWeather, FADE_S, packWeather } from './weather'

/** Sir Loin's own pink, as the palettes' test has it. */
const hogPink = (c: number) => {
  const { h, s, l } = hslOf(c)
  return s >= 0.3 && l >= 0.6 && (h >= 325 || h <= 5)
}

const W = 384
const RIDER_X = 120
const CAMERA_M = 500
/** A hill whose top is 15 m ahead of the rider: steep on the way up, a summit in view. */
const HILL: RoadShape = (() => {
  const h = (m: number) => 17 * Math.exp(-(((m - CAMERA_M - 15) / 17) ** 2)) - 5
  return { height: h, bridge: () => 0, poseGradePct: (m) => ((h(m + 0.5) - h(m - 0.5)) / PX_PER_M) * 80 }
})()
const world = createWorld(seedFromId('road-packs-test'))
const cast: CastInput[] = [
  { kind: 'coach', x: RIDER_X + 36, crankRad: 1, wheelM: CAMERA_M + 3.6, standing: true, jerseyHue: 150 },
  { kind: 'rider', x: RIDER_X, crankRad: 2, wheelM: CAMERA_M, standing: true, ride: { effort: 0.9, speedKmh: 15, moving: true, still: false } },
]
const scene = (packs: ScenePacks | null, o: Partial<SceneInput> = {}): SceneInput => ({ world, artW: W, riderX: RIDER_X, cameraM: CAMERA_M, animS: 2.5, weather: CLEAR, night: 0, cast, boards: null, road: HILL, packs, ...o })
const draw = (s: SceneInput) => {
  const r = new Raster(W, 216)
  const shown = renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
  return { px: r.px, shown }
}
const NAMES = ['JAX', 'MEGATRON', 'EMILE']
const EVERYTHING: ScenePacks = { meteors: true, crowd: NAMES, mariachi: true, bursts: [{ ageS: 1.2, n: 0 }, { ageS: 2, n: 1 }] }

describe('road pack colours', () => {
  it('keeps Sir Loin the only pink thing: golden hour and the moon, and every colour the packs bring', () => {
    for (const b of BIOME_IDS)
      for (const oc of [0, 3]) {
        const p = goldenPalette(b, oc)
        for (const c of [...ROLES.map((r) => p[r]), ...p.sky]) expect(hogPink(c), b).toBe(false)
      }
    const m = moonPalette()
    for (const c of [...ROLES.map((r) => m[r]), ...m.sky]) expect(hogPink(c)).toBe(false)
    const flat = Object.values(PACK_COLOURS).flatMap((v) => (Array.isArray(v) ? v : [v])) as string[]
    for (const c of flat) {
      expect(hogPink(hex(c)), c).toBe(false)
      // nor anything that would read as pink beside him on a fan's shirt or a firework
      expect(pinkJersey(hex(c)), c).toBe(false)
    }
  })
})

describe('the road packs on the Pixel Road', () => {
  it('draws behind the riders: every pixel of the rider’s sprite is the same with every pack on as with none, on any bike or costume', () => {
    const bikes = ['penny', 'recumbent', 'unicycle', 'tandem', 'bigwheel', 'chair', 'mower', 'horse', 'hover'].map((b) => ({ bike: `bike.${b}` }))
    for (const outfit of [{}, ...bikes, { jersey: 'jersey.dino' }, { jersey: 'jersey.hog-rider' }]) {
      expect(itemById(Object.values(outfit)[0] ?? 'bike.road'), JSON.stringify(outfit)).toBeTruthy()
      const look = resolveLook(outfit, BRAND.stayer)
      const riders = cast.map((c) => (c.kind === 'rider' ? { ...c, look } : c))
      // the rider's sprite, as the frame took it from the cache
      const drawn = (packs: ScenePacks | null) => {
        let sprite: Sprite | null = null
        const sprites = new (class extends SpriteCache {
          override get(k: SpriteKey): Sprite {
            const got = super.get(k)
            if (k.kind === 'rider') sprite = got
            return got
          }
        })()
        const r = new Raster(W, 216)
        const shown = renderFrame(r, scene(packs, { cast: riders }), { sprites, sky: new Map() })
        return { px: r.px, box: shown.cast[1]!, sprite: sprite! }
      }
      const none = drawn(null)
      const all = drawn(EVERYTHING)
      expect(all.box).toEqual(none.box)
      const { sprite, box } = all
      // where it was blitted: the box is the sprite's own box laid where the sprite went
      const X0 = box.x - sprite.box.x0 - sprite.ox
      const Y0 = box.y - sprite.box.y0
      let checked = 0
      let own = 0
      for (let y = 0; y < sprite.h; y++)
        for (let x = 0; x < sprite.w; x++) {
          const c = sprite.px[y * sprite.w + x]!
          if (c >>> 24 === 0) continue
          const i = (Y0 - sprite.oy + y) * W + X0 + x
          expect(all.px[i], `${JSON.stringify(outfit)} ${x},${y}`).toBe(none.px[i])
          checked++
          if (none.px[i]! >>> 0 === c >>> 0) own++
        }
      expect(checked, JSON.stringify(outfit)).toBeGreaterThan(100)
      // and those really are the sprite's pixels (a costume's props in front cover a few)
      expect(own / checked, JSON.stringify(outfit)).toBeGreaterThan(0.8)
    }
  })

  it('puts fans on the steep bits and a band at the summit, nowhere on a flat road', () => {
    const flat: RoadShape = { height: () => 0, bridge: () => 0, poseGradePct: () => 0 }
    const changed = (a: Uint32Array, b: Uint32Array) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0)
    expect(changed(draw(scene({ crowd: NAMES })).px, draw(scene(null)).px)).toBeGreaterThan(200)
    expect(changed(draw(scene({ mariachi: true })).px, draw(scene(null)).px)).toBeGreaterThan(100)
    expect(changed(draw(scene({ crowd: NAMES, mariachi: true }, { road: flat })).px, draw(scene(null, { road: flat })).px)).toBe(0)
    expect(summitsIn(HILL, CAMERA_M - 20, CAMERA_M + 40)).toEqual([CAMERA_M + 15])
    expect(summitsIn(flat, 0, 100)).toEqual([])
  })

  it('never flashes: a burst opens from small, and from one frame to the next only a little of the picture changes', () => {
    const at = (ageS: number) => draw(scene({ bursts: [{ ageS, n: 3 }] })).px
    let prev = at(0)
    for (let t = 1 / 30; t <= BURST_S + 0.1; t += 1 / 30) {
      const cur = at(t)
      let n = 0
      for (let i = 0; i < cur.length; i++) if (cur[i] !== prev[i]) n++
      expect(n / cur.length, `at ${t.toFixed(2)} s`).toBeLessThan(0.01)
      prev = cur
    }
    // and goes over the road ahead of the rider, under the numbers' band
    const [x, y] = burstAt(3, W, RIDER_X)
    expect(x).toBeGreaterThan(RIDER_X)
    expect(y).toBeGreaterThan(40)
  })

  // The Pixel Road only: the 3D view's bursts and meteors are particles in the map's scene, which no test here draws
  it('never flashes with three bursts overlapping and a meteor shower overhead: the picture changes a little at a time', () => {
    // a show's three bursts 1.15 s apart, with their ages at time t, and the meteors moving on with the same clock
    const at = (t: number) =>
      draw(
        scene(
          {
            meteors: true,
            bursts: [0, 1, 2].map((n) => ({ ageS: t - n * 1.15, n: n + 4 })).filter((b) => b.ageS >= 0),
          },
          { animS: t },
        ),
      ).px
    const lum = (px: Uint32Array) => px.reduce((sum, c) => sum + 0.2126 * (c & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * ((c >>> 16) & 255), 0) / px.length
    let prev = at(0)
    let prevLum = lum(prev)
    for (let t = 1 / 30; t <= 2 * 1.15 + BURST_S + 0.1; t += 1 / 30) {
      const cur = at(t)
      let n = 0
      for (let i = 0; i < cur.length; i++) if (cur[i] !== prev[i]) n++
      // a few hundred pixels move each frame, the streaks and the sparks; a flash would change most of them at once
      expect(n / cur.length, `changed at ${t.toFixed(2)} s`).toBeLessThan(0.015)
      // and the picture as a whole never brightens or darkens at once
      const l = lum(cur)
      expect(Math.abs(l - prevLum), `brightness at ${t.toFixed(2)} s`).toBeLessThan(0.5)
      prev = cur
      prevLum = l
    }
  })

  it('holds a still symbol under Reduce Motion, whatever the burst’s age', () => {
    const a = draw(scene({ bursts: [{ ageS: 0.5, n: 1 }], still: true })).px
    const b = draw(scene({ bursts: [{ ageS: 2.5, n: 1 }], still: true })).px
    expect(b).toEqual(a)
    expect(draw(scene({ bursts: [{ ageS: 0.5, n: 1 }] })).px).not.toEqual(draw(scene({ bursts: [{ ageS: 2.5, n: 1 }] })).px)
  })

  it('gives golden hour whatever the clock says, and the moon its own sky, with no lights on the bikes', () => {
    const golden = draw(scene({ sunset: true }, { night: 1 })).px
    expect(draw(scene({ sunset: true }, { night: 0 })).px).toEqual(golden)
    const moon = draw(scene({ moon: true }, { night: 1 })).px
    expect(draw(scene({ moon: true }, { night: 0 })).px).toEqual(moon)
    // the moon's sky is black at the top
    expect(moon[2 * W + 5]! >>> 0).toBe(moonPalette().sky[0] >>> 0)
  })
})

describe('weather packs', () => {
  it('fade in and out at the weather’s own pace', () => {
    const snow = packWeather('snow')
    expect(snow.snow).toBe(1)
    expect(packWeather('sandstorm').dust).toBe(1)
    const half = easeWeather(CLEAR, snow, FADE_S / 2)
    expect(half.snow).toBeCloseTo(0.5)
    expect(easeWeather(half, snow, FADE_S)).toEqual(snow)
    expect(easeWeather(snow, CLEAR, 1).snow).toBeCloseTo(1 - 1 / FADE_S)
  })
})
