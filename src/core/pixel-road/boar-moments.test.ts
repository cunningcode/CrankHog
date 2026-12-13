import { describe, expect, it } from 'vitest'
import { BOAR_SIZES, ChaseTrack, GAP_START_M, type BoarTag } from '../hogbucks/boars'
import { momentMs, type Moment, type MomentKind } from '../hogbucks/moments'
import { resolveLook } from '../wardrobe'
import { createWorld } from './biomes'
import { allFrames, boarColours, boarFrames, RASHER } from './boar-art'
import { boarShake } from './boar-moments'
import { pinkJersey } from './colour-rules'
import { renderFrame, type SceneInput } from './frame'
import { pixelLayout } from './layout'
import { blockColours } from './props'
import { Raster } from './raster'
import { FLAT_ROAD } from './road'
import { SpriteCache } from './sprites'
import { CLEAR } from './weather'

const layout = pixelLayout(640, 1)
const world = createWorld(4117)
const look = resolveLook({}, '#1e59cd')
const AT = 1_000_000
const GARY: BoarTag = { size: 'wild', name: 'Gary' }

const scene = (moments: SceneInput['moments'], cast: SceneInput['cast'] = [{ kind: 'rider', x: layout.riderX, crankRad: 0.3, wheelM: 500, standing: false, look }]): SceneInput => ({
  world,
  artW: layout.artW,
  riderX: layout.riderX,
  cameraM: 500,
  animS: 3,
  weather: CLEAR,
  night: 0,
  cast,
  boards: null,
  road: FLAT_ROAD,
  moments,
})
const draw = (s: SceneInput): Uint32Array => {
  const r = new Raster(layout.artW, 216)
  renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
  return r.px
}
/** A chase at `share` of the start's gap (its track held there). */
const chase = (kind: MomentKind, share: number, extra: Partial<Moment> = {}): Moment => {
  const track = new ChaseTrack(0)
  track.push(AT, share * GAP_START_M)
  return { id: `${kind}-1`, kind, from: 'w1', at: AT, boar: GARY, track, ...extra }
}
const at = (m: Moment, ms: number, still = false): SceneInput['moments'] => ({ list: [m], now: AT + ms, still })
/** Columns where the frame differs from the plain road's. */
function changed(a: Uint32Array, b: Uint32Array): number[] {
  const cols = new Set<number>()
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) cols.add(i % layout.artW)
  return [...cols].sort((x, y) => x - y)
}

describe('the boars’ pictures', () => {
  it('are brown and grey, never Sir Loin’s pink', () => {
    for (const c of boarColours()) expect(pinkJersey(c), `#${(c & 0xffffff).toString(16)}`).toBe(false)
    for (const size of BOAR_SIZES)
      for (const big of [false, true]) for (const f of allFrames(boarFrames(size, big))) for (const c of blockColours(f)) expect(pinkJersey(c), `${size} #${c.toString(16)}`).toBe(false)
    for (const c of blockColours(RASHER)) expect(pinkJersey(c), `rasher #${c.toString(16)}`).toBe(false)
  })

  it('bake a six-frame gallop for every size, the Hogfather about twice the wild boar, a sibling bigger', () => {
    for (const size of BOAR_SIZES) {
      const f = boarFrames(size)
      expect(f.run).toHaveLength(6)
      for (const x of allFrames(f)) {
        expect(x.ax).toBeGreaterThan(0)
        expect(x.ay).toBeGreaterThan(0)
      }
    }
    const wild = boarFrames('wild').run[0]!.w
    expect(boarFrames('hogfather').run[0]!.w / wild).toBeGreaterThan(1.6)
    expect(boarFrames('piglet').run[0]!.w).toBeLessThan(wild)
    expect(boarFrames('wild', true).run[0]!.w).toBeGreaterThan(wild)
    // the same size asked again is the same frames: baked once
    expect(boarFrames('wild')).toBe(boarFrames('wild'))
  })
})

describe('a chase on the road', () => {
  const plain = draw(scene(null))

  it('draws the hedge behind the rider through the warning, and the boar in their lane behind them', () => {
    // (the rider's own sprite changes too, tucked for the chase: look only behind their back wheel)
    const behind = (cols: number[]) => cols.filter((x) => x < layout.riderX - 18)
    const warn = behind(changed(draw(scene(at(chase('wildboar', 1), 1_500))), plain))
    expect(warn.length).toBeGreaterThan(0)
    const near = behind(changed(draw(scene(at(chase('wildboar', 0.2), 10_000))), plain))
    const far = behind(changed(draw(scene(at(chase('wildboar', 1), 10_000))), plain))
    // nearer the rider at a smaller gap
    expect(Math.min(...near)).toBeGreaterThan(Math.min(...far))
    expect(Math.max(...near)).toBeGreaterThanOrEqual(Math.max(...far))
  })

  it('holds one still picture under Reduce Motion', () => {
    const a = draw(scene(at(chase('wildboar', 0.5), 10_000, true)))
    const b = draw(scene(at(chase('wildboar', 0.5), 10_100, true)))
    expect(changed(a, b)).toEqual([])
    // and moves when it may
    const c = draw(scene(at(chase('wildboar', 0.5), 10_000)))
    const d = draw(scene(at(chase('wildboar', 0.5), 10_100)))
    expect(changed(c, d).length).toBeGreaterThan(0)
  })

  it('draws every beat of each size, a stampede, a sibling, the catch, the escape and the decoy, still or not', () => {
    const herd: BoarTag[] = [GARY, { size: 'razorback', name: 'Spike' }, { size: 'piglet', name: 'Kevin' }]
    const moments: Moment[] = [
      chase('piglet', 0.5, { boar: { size: 'piglet', name: 'Kevin' } }),
      chase('razorback', 0.1, { boar: { size: 'razorback', name: 'Spike' } }),
      chase('hogfather', 0.6, { boar: { size: 'hogfather', name: 'Sir Oinksalot' } }),
      chase('stampede', 0.5, { boar: undefined, herd }),
      chase('wildboar', 0.4, { boar: { size: 'wild', name: 'Gareth', of: 'Gary', rel: 'brother' } }),
      chase('caught', 0),
      chase('escaped', 0.6),
      chase('decoy', 1),
    ]
    // a point in each beat: the hedge, the burst, the chase; the end's phases; the decoy's toss, veer and exit
    const points = [300, 900, 1_500, 2_600, 3_400, 10_000]
    for (const m of moments)
      for (const ms of points.filter((x) => x < momentMs(m.kind)))
        for (const still of [false, true]) expect(changed(draw(scene(at(m, ms, still))), plain).length, `${m.kind} ${ms} ${still}`).toBeGreaterThan(0)
  })

  it('never draws over the other riders: the coach riding just where the boar runs stays as they are', () => {
    // the boar's snout at a quarter of the start's gap (boar-moments.ts snoutAt), the coach over its middle
    const span = Math.max(40, Math.min(160, layout.riderX - 46))
    const snout = layout.riderX - 17 - 2 - 0.25 * span
    const coach: SceneInput['cast'][number] = { kind: 'coach', x: snout - 15, crankRad: 1, wheelM: 500, standing: false }
    const rider = scene(null).cast[0]!
    const withCoach = draw(scene(null, [coach, rider]))
    const without = draw(scene(null, [rider]))
    const chased = draw(scene(at(chase('wildboar', 0.25), 10_000), [coach, rider]))
    // the boar is really there: it changes the frame round the coach
    expect(changed(chased, withCoach).filter((x) => Math.abs(x - (snout - 15)) < 12).length).toBeGreaterThan(0)
    let covered = 0
    for (let i = 0; i < withCoach.length; i++) {
      const x = i % layout.artW
      if (x >= layout.riderX - 18 || withCoach[i] === without[i]) continue
      // a coach pixel: the boar under them never shows through
      expect(chased[i]).toBe(withCoach[i])
      covered++
    }
    expect(covered).toBeGreaterThan(50)
  })

  it('shakes the ground only for the Hogfather, now and then, and never under Reduce Motion', () => {
    const shakes = (kind: MomentKind, still: boolean) => {
      let n = 0
      for (let ms = 3_000; ms < 13_000; ms += 10) if (boarShake({ list: [chase(kind, 0.5)], now: AT + ms, still }) > 0) n++
      return n
    }
    expect(shakes('hogfather', false)).toBeGreaterThan(0)
    // at most about once a second, briefly
    expect(shakes('hogfather', false)).toBeLessThan(10 * 12)
    expect(shakes('hogfather', true)).toBe(0)
    expect(shakes('wildboar', false)).toBe(0)
  })

})
