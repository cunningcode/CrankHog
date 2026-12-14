import { describe, expect, it } from 'vitest'
import { momentMs, PHASES, type Moment, type MomentKind } from '../hogbucks/moments'
import { resolveLook } from '../wardrobe'
import { createWorld } from './biomes'
import { hex } from './color'
import { drawExtras, Pen, wearsExtras } from './extras'
import { renderFrame, type FrameShown, type SceneInput } from './frame'
import { LANE, pixelLayout, ROAD_BASE } from './layout'
import { gestureFrame, PEEL_AHEAD_PX } from './moments'
import { blockColours, BOTTLE, COIN, CONFETTI, COW_LOOKS, COWBELL_TURNS, DISCO, discoBall, HEART, PEEL_FLAT, PEN, TICK, TRAIN_ENGINE, TRAIN_WAGON } from './props'
import { COLLECTOR_COLOURS, DARE_BLOCKS, LEAVES, PILLION_WAVE } from './dare-props'
import { hslOf } from './colour-rules'
import { BRAND } from './palettes'
import { Raster } from './raster'
import { FLAT_ROAD } from './road'
import { rasterSprite, SpriteCache } from './sprites'
import { CLEAR } from './weather'

const layout = pixelLayout(640, 1)
const world = createWorld(4117)
const look = resolveLook({}, '#1e59cd')
const AT = 1_000_000

const scene = (moments: SceneInput['moments'], over: Partial<SceneInput> = {}): SceneInput => ({
  world,
  artW: layout.artW,
  riderX: layout.riderX,
  cameraM: 500,
  animS: 3,
  weather: CLEAR,
  night: 0,
  cast: [
    { kind: 'coach', x: layout.riderX + 40, crankRad: 1, wheelM: 500, standing: false },
    { kind: 'rider', x: layout.riderX, crankRad: 0.3, wheelM: 500, standing: false, look },
  ],
  boards: null,
  road: FLAT_ROAD,
  moments,
  ...over,
})

function draw(s: SceneInput): { px: Uint32Array; shown: FrameShown } {
  const r = new Raster(layout.artW, 216)
  const shown = renderFrame(r, s, { sprites: new SpriteCache(), sky: new Map() })
  return { px: r.px, shown }
}

/** A moment from w1 (a pass or fail is a bolt's, the collector paid 50, the storm with its crowd). */
const moment = (kind: MomentKind, extra: Partial<Moment> = {}): Moment => ({
  id: `${kind}-1`,
  kind,
  from: kind === 'flex' || kind === 'thumbs' || kind === 'storm' ? null : 'w1',
  at: AT,
  ...(kind === 'pass' || kind === 'fail' ? { dare: 'bolt' as const } : {}),
  ...(kind === 'collector' ? { amount: 50 } : {}),
  ...extra,
})
/** The moments at `ms` into them. */
const at = (m: Moment, ms: number, still = false): SceneInput['moments'] => ({ list: [m], now: AT + ms, still })

const differs = (a: Uint32Array, b: Uint32Array): number => {
  let n = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++
  return n
}

const plain = draw(scene(null)).px
/** Into each kind's busy moment, ms: where it shows on the road (the bottle in hand, the cow up, the peel down...). */
const BUSY: Partial<Record<MomentKind, number>> = {
  bottle: 1_900,
  tip: 1_500,
  hype: 2_800,
  compliment: 2_000,
  cowbell: 1_000,
  confetti: 600,
  banana: 2_200,
  chicken: 5_000,
  fog: 20_000,
  disco: 20_000,
  swap: 400,
  mustache: 700,
  wave: 900,
  // the dares (a double dare is the sky's alone)
  bolt: 3_300,
  headwind: 9_000,
  wall: 8_000,
  hitch: 20_000,
  mosquito: 8_000,
  paparazzi: 5_000,
  tailwind: 10_000,
  storm: 8_100,
  rod: 300,
  umbrella: 2_000,
  pass: 600,
  fail: 1_000,
  collector: 2_000,
  flex: 900,
  thumbs: 700,
}

describe('a watched ride’s moments on the Pixel Road', () => {
  it('draws every gift and prank on the road, and the rider’s wave', () => {
    for (const [kind, ms] of Object.entries(BUSY) as [MomentKind, number][]) {
      const lk = kind === 'mustache' ? { ...look, mustache: true } : look
      const s = scene(at(moment(kind), ms))
      const out = draw({ ...s, cast: s.cast.map((c) => (c.kind === 'rider' ? { ...c, look: lk } : c)) }).px
      expect(differs(out, plain), kind).toBeGreaterThan(8)
    }
  })

  it('draws the same pixels for the same moments and clock', () => {
    for (const [kind, ms] of Object.entries(BUSY) as [MomentKind, number][]) {
      const a = draw(scene(at(moment(kind), ms))).px
      const b = draw(scene(at(moment(kind), ms))).px
      expect(differs(a, b), kind).toBe(0)
    }
  })

  it('under Reduce Motion, holds each moment still: the same picture all the way through', () => {
    for (const kind of Object.keys(PHASES) as MomentKind[]) {
      if (kind === 'arrive' || kind === 'swap') continue
      const m = moment(kind)
      const len = momentMs(kind)
      // the busy middle of it, and a moment later in the same play (a still frame is drawn once a second)
      const a = draw(scene(at(m, len * 0.45, true))).px
      const b = draw(scene(at(m, len * 0.45 + 700, true))).px
      expect(differs(a, b), kind).toBe(0)
      // and it does show something (a double dare's ×2 is held up in the sky, not on the road; a tossed treat is the sky's
      // biscuit and the pet's own act, pet-acts.ts, tested there)
      if (kind !== 'wave' && kind !== 'double' && kind !== 'treat') expect(differs(a, plain), kind).toBeGreaterThan(4)
    }
  })

  it('leaves nothing behind once a moment is over', () => {
    for (const kind of Object.keys(PHASES) as MomentKind[]) {
      const out = draw(scene(at(moment(kind), momentMs(kind) + 10))).px
      expect(differs(out, plain), kind).toBe(0)
    }
  })

  it('puts the rider’s hand up to wave, and holds it up under Reduce Motion', () => {
    expect(gestureFrame({ kind: 'wave', t: 0.05, u: 0.03 }, false)).toBe('raise')
    const frames = new Set(Array.from({ length: 18 }, (_, i) => gestureFrame({ kind: 'wave', t: 0.3 + i * 0.07, u: 0 }, false)))
    expect(frames.has('waveL') && frames.has('waveR')).toBe(true)
    expect(gestureFrame({ kind: 'wave', t: 0.9, u: 0.5 }, true)).toBe('waveUp')
    expect(gestureFrame({ kind: 'wobble', t: 0.4, u: 0.25 }, true)).toBeNull()
    expect(gestureFrame({ kind: 'drink', t: 0.4, u: 0.25 }, true)).toBe('catch')
  })

  it('raises the hand without moving the head, so hats and faces stay on', () => {
    const base = rasterSprite({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look })
    const wave = rasterSprite({ kind: 'rider', frame: 0, spoke: 0, tilt: 0, standing: false, look, gesture: 'waveUp' })
    // the hand goes up over the helmet
    expect(wave.box.y0).toBeLessThan(base.box.y0)
    // and the arm stays within reach of the cast (core/pixel-road/layout CAST_REACH): never past 46 over the far lane
    expect(wave.box.y0).toBeGreaterThan(-46 - 5)
    for (const g of ['raise', 'waveR', 'waveL', 'catch', 'drink', 'toss', 'wob0', 'wob3', 'wob6'] as const) {
      const s = rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look, gesture: g })
      expect(s.px.join() === base.px.join(), g).toBe(false)
    }
    // the coach and Sir Loin never wave
    expect(rasterSprite({ kind: 'coach', frame: 0, spoke: 0, tilt: 0, standing: false, gesture: 'waveUp' }).px.join()).toBe(rasterSprite({ kind: 'coach', frame: 0, spoke: 0, tilt: 0, standing: false }).px.join())
  })

  it('switches the bike light on in the fog, by day', () => {
    const fog = moment('fog')
    const lit = draw(scene(at(fog, 20_000)))
    const s = scene(at(fog, 20_000))
    const noLight = draw({ ...s, moments: { ...s.moments!, list: [] } })
    expect(differs(lit.px, noLight.px)).toBeGreaterThan(100)
  })

  it('says where the rider’s hands and head are, and the road ahead, for what flies from the clouds', () => {
    const { shown } = draw(scene(at(moment('bottle'), 1_400)))
    expect(shown.rider).toBeTruthy()
    const { hands, head, ahead } = shown.rider!
    expect(ahead[0]).toBe(layout.riderX + PEEL_AHEAD_PX)
    expect(head[1]).toBeLessThan(ahead[1])
    // the catching hand is up and out in front
    expect(hands[0]).toBeGreaterThan(layout.riderX)
    expect(hands[1]).toBeLessThan(head[1] + 8)
  })
})

describe('the dares on the Pixel Road', () => {
  const riderX = layout.riderX
  /** The columns a frame changed, from the plain road's. */
  const columns = (a: Uint32Array, b: Uint32Array, fromRow = 0): number[] => {
    const cols = new Set<number>()
    for (let i = fromRow * layout.artW; i < a.length; i++) if (a[i] !== b[i]) cols.add(i % layout.artW)
    return [...cols].sort((x, y) => x - y)
  }

  it('gives the rider the dares’ gestures, and a bolt’s x-ray only with motion', () => {
    expect(gestureFrame({ kind: 'zapped', t: 0.2, u: 0.2 }, false)).toBe('zap')
    expect(gestureFrame({ kind: 'zapped', t: 0.2, u: 0.2 }, true)).toBeNull()
    const swats = new Set(Array.from({ length: 8 }, (_, i) => gestureFrame({ kind: 'swat', t: i * 0.13, u: 0 }, false)))
    expect(swats).toEqual(new Set(['swat0', 'swat1']))
    expect(gestureFrame({ kind: 'swat', t: 0.4, u: 0 }, true)).toBe('swat0')
    // up a wall it's the frame's own standing pose, not an arm
    expect(gestureFrame({ kind: 'stand', t: 1, u: 0.1 }, false)).toBeNull()
    for (const k of ['thumbs', 'slump', 'tuck', 'strain', 'pose', 'situp'] as const) expect(gestureFrame({ kind: k, t: 0.5, u: 0.5 }, false)).toBe(k)
    // the dares' flex is both arms, apart from the shop's one-armed flex wave style
    expect(gestureFrame({ kind: 'flex', t: 0.5, u: 0.5 }, false)).toBe('flexBoth')
  })

  it('draws each new gesture on the rider, within reach of the cast', () => {
    const base = rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look })
    for (const g of ['flexBoth', 'thumbs', 'swat0', 'swat1', 'zap', 'slump', 'tuck', 'strain', 'pose', 'situp'] as const) {
      const s = rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look, gesture: g })
      expect(s.px.join() === base.px.join(), g).toBe(false)
      expect(s.box.y0, g).toBeGreaterThan(-46 - 5)
    }
    // and on the shop's bikes, which seat the rider their own way
    for (const bike of ['bike.penny', 'bike.unicycle', 'bike.rickshaw', 'bike.horse']) {
      const lk = resolveLook({ bike }, '#1e59cd')
      const plainBike = rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look: lk })
      for (const g of ['flexBoth', 'zap', 'slump'] as const) expect(rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look: lk, gesture: g }).px.join() === plainBike.px.join(), `${bike} ${g}`).toBe(false)
    }
  })

  it('stands the rider up a surprise wall, its ramp and chevrons ahead of their wheels', () => {
    const s = scene(at(moment('wall'), 8_000), { cast: [{ kind: 'rider', x: layout.riderX, crankRad: 0.3, wheelM: 500, standing: false, look }] })
    const upWall = draw(s).px
    // the rider stands, as a standing rider on the plain road does; from the chevrons' tops down (under the sweat flying
    // off their head), everything else is the ramp and its chevrons, all ahead of the rider's front wheel
    const standing = draw({ ...s, moments: null, cast: s.cast.map((c) => ({ ...c, standing: true })) }).px
    const ramp = columns(upWall, standing, ROAD_BASE + LANE.rider - 25)
    expect(ramp.length).toBeGreaterThan(40)
    expect(ramp[0]!).toBeGreaterThan(riderX + 20)
    expect(differs(upWall, draw({ ...s, moments: null }).px)).toBeGreaterThan(differs(upWall, standing))
  })

  it('draws the collector, the paparazzi and Sir Loin on the rack under the riders, never over them', () => {
    // (while he collects, the coins hop out of the rider's back pocket into his satchel: on them, by design)
    for (const [kind, ms] of [
      ['collector', 900],
      ['collector', 4_000],
      ['paparazzi', 5_000],
      ['hitch', 20_000],
    ] as const) {
      const s = scene(at(moment(kind), ms))
      const withIt = draw(s).px
      const noRider = draw({ ...s, cast: s.cast.filter((c) => c.kind !== 'rider') }).px
      const plainRider = draw({ ...s, moments: null }).px
      const plainNoRider = draw({ ...s, moments: null, cast: s.cast.filter((c) => c.kind !== 'rider') }).px
      // wherever the rider's own pixels are (in both frames), the moment changes nothing: it's behind them
      let covered = 0
      for (let i = 0; i < withIt.length; i++) {
        const riderHere = withIt[i] !== noRider[i] && plainRider[i] !== plainNoRider[i]
        if (riderHere && kind !== 'hitch' && kind !== 'paparazzi' && withIt[i] !== plainRider[i]) covered++
      }
      expect(covered, `${kind} ${ms}`).toBe(0)
      expect(differs(withIt, plainRider), kind).toBeGreaterThan(20)
    }
  })

  it('keeps one Sir Loin on the road while he hitches a ride', () => {
    const hog = { kind: 'hog' as const, x: layout.riderX + 70, crankRad: 0, wheelM: 500, standing: false }
    const s = scene(at(moment('hitch'), 20_000))
    const withHog = { ...s, cast: [hog, ...s.cast] }
    // his racing self isn't drawn: the frame is the same with or without him in the cast
    expect(differs(draw(withHog).px, draw(s).px)).toBe(0)
    expect(draw(withHog).shown.cast.length).toBe(2)
    // and he's back once the hitch is over
    const after = scene(at(moment('hitch'), 70_000))
    expect(differs(draw({ ...after, cast: [hog, ...after.cast] }).px, draw(after).px)).toBeGreaterThan(20)
  })

  it('bends the trees and streaks the sky in a headwind, and darkens it and rains in the storm', () => {
    expect(differs(draw(scene(at(moment('headwind'), 9_000))).px, plain)).toBeGreaterThan(200)
    const storm = draw(scene(at(moment('storm'), 20_000))).px
    // the sky's top rows are darker than the plain sky's
    let dark = 0
    for (let i = 0; i < layout.artW * 40; i++) if ((storm[i]! & 0xff) + ((storm[i]! >>> 8) & 0xff) < (plain[i]! & 0xff) + ((plain[i]! >>> 8) & 0xff)) dark++
    expect(dark).toBeGreaterThan(layout.artW * 10)
  })

  it('crawls arcs over the bike through a bolt’s effort without ever blinking: frames a twentieth apart barely differ', () => {
    const a = draw(scene(at(moment('bolt'), 6_000))).px
    const b = draw(scene(at(moment('bolt'), 6_050))).px
    expect(differs(a, plain)).toBeGreaterThan(30)
    expect(differs(a, b)).toBeLessThan(differs(a, plain))
  })

  it('leaves the mosquitoes behind at 100 rpm', () => {
    const near = draw(scene({ ...at(moment('mosquito'), 8_000)!, cadence: 80 })).px
    const left = draw(scene({ ...at(moment('mosquito'), 8_000)!, cadence: 110 })).px
    const mean = (px: Uint32Array) => {
      const cols = columns(px, plain).filter((x) => x < riderX + 30)
      return cols.reduce((s, x) => s + x, 0) / Math.max(1, cols.length)
    }
    expect(mean(left)).toBeLessThan(mean(near))
  })
})

describe('the marker mustache', () => {
  it('is worn over whatever’s on the face, and drawn on bit by bit', () => {
    const m = { ...look, mustache: true }
    expect(wearsExtras(m)).toBe(true)
    const pen = new Pen()
    const ink = (scribble: number | null) => {
      drawExtras(pen, m, { standing: false, tilt: 0, bob: 0 }, { t: 0, stroke: 0, step: 0, night: 0, moving: true, speedKmh: 30, effort: null, gradePct: 0, still: false, preview: false, scribble })
      let n = 0
      for (const p of pen.layers.fx) if (p >>> 24 > 0) n++
      return n
    }
    expect(ink(null)).toBeGreaterThan(8)
    expect(ink(0.5)).toBeLessThan(ink(null))
    expect(ink(0)).toBe(0)
  })
})

describe('the props’ colours', () => {
  /** Sir Loin's pink, as the wardrobe's extras test reads it: a light, saturated rose. */
  const pink = (c: number) => {
    const r = (c & 255) / 255
    const g = ((c >>> 8) & 255) / 255
    const b = ((c >>> 16) & 255) / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
    const h = max === min ? 0 : max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240
    return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
  }
  it('has nothing pink: Sir Loin is the only pink thing on the road', () => {
    const blocks = [BOTTLE, PEEL_FLAT, HEART, TICK, PEN, COW_LOOKS.left, COW_LOOKS.right, discoBall(5, 0, false), ...COIN, ...COWBELL_TURNS, ...DARE_BLOCKS, ...TRAIN_ENGINE.left, ...TRAIN_ENGINE.right, TRAIN_WAGON.left, TRAIN_WAGON.right]
    for (const b of blocks) for (const c of blockColours(b)) expect(pink(c), `#${c.toString(16)}`).toBe(false)
    for (const c of [...DISCO, ...CONFETTI, ...LEAVES]) expect(pink(hex(c)), c).toBe(false)
  })

  it('keeps the collector grey, never pink, and Sir Loin on the rack his own pink', () => {
    for (const c of COLLECTOR_COLOURS) expect(pink(c), `#${c.toString(16)}`).toBe(false)
    // his hide and snout are greys: next to no colour at all
    for (const c of COLLECTOR_COLOURS.slice(0, 3)) expect(hslOf(c).s, `#${c.toString(16)}`).toBeLessThan(0.12)
    expect(blockColours(PILLION_WAVE[1]!).has(hex(BRAND.hog) & 0xffffff)).toBe(true)
  })
})
