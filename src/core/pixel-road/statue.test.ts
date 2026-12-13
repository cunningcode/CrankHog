import { describe, expect, it } from 'vitest'
import { BOARD_REACH, boardCentreM, PREVIEW_EVERY_M, SLOT_M, START_BOARD_M } from './billboards'
import { createWorld } from './biomes'
import { hslOf } from './colour-rules'
import { renderFrame, type CastInput, type SceneInput } from './frame'
import { OBJ_BASE } from './layout'
import { seedFromId } from './noise'
import { blockColours } from './props'
import { Raster } from './raster'
import { PX_PER_M } from './road'
import { SpriteCache } from './sprites'
import { START_STATUE_M, STATUE, STATUE_EVERY_M, STATUE_PARALLAX, STATUE_REACH, statueAtM, statuesInView } from './statue'
import { CLEAR } from './weather'

/** Sir Loin's own pink, as the palettes' test has it. */
const hogPink = (c: number) => {
  const { h, s, l } = hslOf(c)
  return s >= 0.3 && l >= 0.6 && (h >= 325 || h <= 5)
}
/** Gold: a warm yellow, as the Hogbucks coin is. */
const golden = (c: number) => {
  const { h, s } = hslOf(c)
  return h >= 30 && h <= 55 && s >= 0.3
}

const W = 384
const RIDER_X = 120
const world = createWorld(seedFromId('golden-statue-test'))
const scale = PX_PER_M * STATUE_PARALLAX
/** A camera that puts statue `k` at `x` on screen. */
const cameraFor = (k: number, x: number) => (statueAtM(k) * scale - x + RIDER_X * STATUE_PARALLAX) / scale

describe('the golden hog statue', () => {
  it('stands in the same places on every ride: one just after the start, then one every 2 km', () => {
    expect(statueAtM(0)).toBe(START_STATUE_M)
    expect(statueAtM(1)).toBe(STATUE_EVERY_M)
    expect(statueAtM(3)).toBe(3 * STATUE_EVERY_M)
    const a = new Float64Array(4)
    const b = new Float64Array(4)
    expect(statuesInView(W, RIDER_X, 1_234, a)).toBe(statuesInView(W, RIDER_X, 1_234, b))
    expect([...a]).toEqual([...b])
    // the one after the start comes on screen in the first few metres of the ride
    const n = statuesInView(W, RIDER_X, 10, a)
    expect(n).toBe(1)
    expect(a[0]).toBeGreaterThan(0)
    expect(a[0]).toBeLessThan(W)
    // and the next ones come by, each in turn
    expect(statuesInView(W, RIDER_X, cameraFor(2, 200), a)).toBe(1)
    expect(a[0]).toBeCloseTo(200, 6)
    // most of the way, nothing
    expect(statuesInView(W, RIDER_X, 1_000, a)).toBe(0)
  })

  it('never stands where a billboard does, before recording or on the ride', () => {
    const gap = (STATUE_REACH + BOARD_REACH) / scale
    for (const seed of [0, 7, 99_999, 12_345])
      for (let n = 0; n < 60; n++) {
        const board = boardCentreM(seed, n)
        for (let k = 0; k < 20; k++) expect(Math.abs(board - statueAtM(k)), `seed ${seed} slot ${n} statue ${k}`).toBeGreaterThan(gap)
      }
    for (let k = 0; k < 40; k++) expect(Math.abs(START_BOARD_M + k * PREVIEW_EVERY_M - START_STATUE_M)).toBeGreaterThan(gap)
    expect(STATUE_EVERY_M % SLOT_M).toBe(0)
  })

  it('is gold on stone, never pink, by day and after dark', () => {
    for (const b of [STATUE.day, STATUE.night]) {
      const cs = [...blockColours(b)]
      for (const c of cs) expect(hogPink(c), `#${c.toString(16)}`).toBe(false)
      expect(cs.filter(golden).length).toBeGreaterThanOrEqual(3)
    }
  })

  it('stands back in the tree line, behind the riders and the coach, and only when the community has unlocked it', () => {
    const cameraM = cameraFor(1, RIDER_X + 10)
    const cast: CastInput[] = [
      { kind: 'coach', x: RIDER_X + 30, crankRad: 1, wheelM: cameraM + 3, standing: false, jerseyHue: 150 },
      { kind: 'rider', x: RIDER_X, crankRad: 2, wheelM: cameraM, standing: false, ride: { effort: 0.6, speedKmh: 30, moving: true, still: false } },
    ]
    const scene = (statue: boolean): SceneInput => ({ world, artW: W, riderX: RIDER_X, cameraM, animS: 2, weather: CLEAR, night: 0, cast, boards: null, statue })
    const draw = (s: SceneInput) => {
      const r = new Raster(W, 216)
      return { px: r.px, shown: renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() }) }
    }
    const off = draw(scene(false))
    const on = draw(scene(true))
    let changed = 0
    let lowest = 0
    for (let i = 0; i < off.px.length; i++)
      if (off.px[i] !== on.px[i]) {
        changed++
        lowest = Math.max(lowest, Math.floor(i / W))
      }
    expect(changed).toBeGreaterThan(80)
    // standing on the tree line's ground, nothing lower
    expect(lowest).toBeLessThanOrEqual(OBJ_BASE)
    // and wherever the riders' pixels are (where they change the empty road), they're drawn over it, untouched
    const empty = draw({ ...scene(false), cast: [] })
    let riders = 0
    for (let i = 0; i < off.px.length; i++) {
      if (off.px[i] === empty.px[i]) continue
      riders++
      expect(on.px[i], `pixel ${i % W},${Math.floor(i / W)}`).toBe(off.px[i])
    }
    expect(riders).toBeGreaterThan(100)
  })
})
