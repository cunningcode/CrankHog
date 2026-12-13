import { describe, expect, it } from 'vitest'
import { canStand, DEFAULT_OUTFIT, resolveLook, SHOP_FRAMES, type Look, type Outfit } from '../wardrobe'
import { hex } from './color'
import { bikeLift, bikePhase, drawExtras, FastCadence, glintAt, HOP_PX, Pen, previewMoment, SPIN_OFF, wearsExtras, type Moment } from './extras'
import { LAYERS } from './extras/pen'
import { BRAND } from './palettes'
import { OX, OY, W } from './sprite-parts'
import { PEDAL_FRAMES, rasterSprite, TILT_MAX, type Sprite } from './sprites'
import { extrasOffsets, SHOP_LAMPS, SHOP_SPRITES, shopSkeleton, unicycleArms } from './sprites-shop'

const look = (frame: string, o: Partial<Outfit> = {}): Look => resolveLook({ ...DEFAULT_OUTFIT, bike: `bike.${frame}`, ...o }, BRAND.stayer)
const sprite = (l: Look, k: { frame?: number; spoke?: number; tilt?: number; standing?: boolean; phase?: number } = {}): Sprite =>
  rasterSprite({ kind: 'rider', frame: k.frame ?? 2, spoke: k.spoke ?? 0, tilt: k.tilt ?? 0, standing: k.standing ?? false, look: l, phase: k.phase })
const has = (s: Sprite, c: string): boolean => s.px.includes(hex(c) >>> 0)
const riding = (over: Partial<Moment> = {}): Moment => ({ ...previewMoment(5), preview: false, effort: 0.7, speedKmh: 30, ...over })
const drawn = (pen: Pen): number => LAYERS.reduce((n, l) => n + pen.layers[l].reduce((k, p) => k + (p >>> 24 ? 1 : 0), 0), 0)
/** The lowest row with anything in it, from the sprite's anchor (the road under the wheels). */
const bottom = (s: Sprite): number => s.box.y1

describe('the shop’s bikes on the Pixel Road', () => {
  it('draws its own frame for every shop bike but the gold-plated and rocket bikes, which are road bikes', () => {
    expect(Object.keys(SHOP_SPRITES).sort()).toEqual(SHOP_FRAMES.filter((f) => f !== 'gold' && f !== 'rocket').sort())
  })

  it('stands every one on the road, in every pedal frame, as the road bike does', () => {
    // (tilted, a bike turns about where it meets the road, as the road bike does: the wheel behind goes down with a
    // climb's road behind it)
    const road = bottom(sprite(look('road')))
    expect(road).toBe(0)
    for (const f of SHOP_FRAMES)
      for (let frame = 0; frame < PEDAL_FRAMES; frame++)
        for (const spoke of [0, 1, 2]) {
          const b = bottom(sprite(look(f), { frame, spoke }))
          // the hoverboard floats, its glow strip a few pixels off the road
          if (f === 'hover') expect(b, `${f} frame ${frame}`).toBe(-4)
          else expect(b, `${f} frame ${frame}`).toBe(road)
        }
  })

  it('keeps every bike inside the sprite’s art, its outline and all, at every tilt and phase', () => {
    for (const f of SHOP_FRAMES)
      for (let tilt = -TILT_MAX; tilt <= TILT_MAX; tilt++)
        for (const phase of [0, 1, 2, 4, 8, 9, 10, 11, 12, 15]) {
          const { box } = sprite(look(f), { tilt, phase })
          const at = `${f} tilt ${tilt} phase ${phase}`
          expect(box.x0 + OX, at).toBeGreaterThanOrEqual(1)
          expect(box.x1 + OX, at).toBeLessThanOrEqual(W - 2)
          expect(box.y0 + OY, at).toBeGreaterThanOrEqual(1)
        }
    // 17 bikes at 11 tilts and 10 phases: a second or so alone, longer with the whole suite running
  }, 20_000)

  it('keeps the rider sat down on the bikes nobody stands on, and up out of the saddle on the ones they can', () => {
    for (const f of SHOP_FRAMES) {
      const same = sprite(look(f)).px.join() === sprite(look(f), { standing: true }).px.join()
      // frame.ts never asks a seated-only bike to stand; drawn standing anyway, it's still sat
      expect(same, f).toBe(!canStand(f))
    }
  })

  it('turns the penny-farthing’s big wheel and the unicycle’s wheel with the cranks, whatever the road does', () => {
    for (const f of ['penny', 'unicycle', 'bigwheel']) {
      const l = look(f)
      // the same spoke frame (the road), another pedal frame: the wheel has turned
      const a = sprite(l, { frame: 0 })
      const b = sprite(l, { frame: 1 })
      expect(a.px.join(), f).not.toBe(b.px.join())
    }
  })

  it('bobs the penny-farthing’s rider on the strokes, high over the road', () => {
    const up = shopSkeleton('penny', false, 0)!
    const down = shopSkeleton('penny', false, 2)!
    expect(up.hip[1]).toBe(down.hip[1] - 1)
    expect(down.hip[1]).toBeLessThan(-23)
  })

  it('puts a riding pet on the tandem’s back seat and in the cruiser’s basket, and walks it nowhere', () => {
    const dog = '#8b4a22'
    for (const f of ['tandem', 'cruiser']) {
      const l = look(f, { pet: 'pet.dog' })
      expect(has(sprite(l), dog), f).toBe(true)
      const pen = new Pen()
      pen.inks = new Set()
      drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, previewMoment(5))
      expect(pen.inks.has(hex(dog) & 0xffffff), f).toBe(false)
    }
    // on a bike with no seat for it, it walks behind as ever
    const pen = new Pen()
    pen.inks = new Set()
    drawExtras(pen, look('bmx', { pet: 'pet.dog' }), { standing: false, tilt: 0, bob: 0 }, previewMoment(5))
    expect(pen.inks.has(hex(dog) & 0xffffff)).toBe(true)
    expect(has(sprite(look('bmx', { pet: 'pet.dog' })), dog)).toBe(false)
  })

  it('keeps the ducklings walking behind their mother when she rides', () => {
    const l = look('tandem', { pet: 'pet.ducks' })
    expect(has(sprite(l), '#8a6a4a')).toBe(true)
    const pen = new Pen()
    pen.inks = new Set()
    drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, previewMoment(5))
    expect(pen.inks.has(hex('#f5d33a') & 0xffffff)).toBe(true)
    expect(pen.inks.has(hex('#8a6a4a') & 0xffffff)).toBe(false)
  })

  it('carries a baguette in the cruiser’s basket when no pet rides in it', () => {
    const bread = '#d9a44a'
    expect(has(sprite(look('cruiser')), bread)).toBe(true)
    expect(has(sprite(look('cruiser', { pet: 'pet.dragon' })), bread)).toBe(true)
    expect(has(sprite(look('cruiser', { pet: 'pet.pigeon' })), bread)).toBe(false)
  })

  it('moves the basket, the flag, the arms, the shimmying castor and the blur with the phase, and holds them all still under Reduce Motion', () => {
    for (const f of ['cruiser', 'recumbent', 'unicycle', 'cart', 'bigwheel']) {
      const l = look(f)
      const phases = new Set<number>()
      for (let t = 0; t < 120; t++) phases.add(bikePhase(f as Look['bike']['frame'], { ...previewMoment(t), step: t }))
      expect(phases.size, f).toBeGreaterThan(1)
      const drawings = new Set([...phases].map((phase) => sprite(l, { phase }).px.join()))
      expect(drawings.size, f).toBeGreaterThan(1)
      // at rest is phase 0, the sprite as it's drawn with none
      expect(sprite(l, { phase: 0 }).px.join(), f).toBe(sprite(l).px.join())
      for (let t = 0; t < 60; t++) expect(bikePhase(f as Look['bike']['frame'], { ...riding({ t, step: t, spinning: true, gradePct: 6 }), still: true }), f).toBe(0)
    }
    // the bikes that only pedal have no phase
    for (const f of ['penny', 'tandem', 'bmx', 'gold'] as const) expect(bikePhase(f, previewMoment(7))).toBe(0)
  })

  it('blurs the Big Wheel’s front wheel over 100 rpm, and windmills the unicycle’s arms on a climb', () => {
    expect(bikePhase('bigwheel', riding({ spinning: false }))).toBe(0)
    expect(bikePhase('bigwheel', riding({ spinning: true }))).toBe(1)
    expect(bikePhase('bigwheel', riding())).toBe(0)
    expect(bikePhase('unicycle', riding({ gradePct: 1 }))).toBeLessThan(8)
    expect(bikePhase('unicycle', riding({ gradePct: 5 }))).toBeGreaterThanOrEqual(8)
    // windmilling, the hands go all the way round the shoulder
    const ys = Array.from({ length: 8 }, (_, i) => unicycleArms(8 + i).near[1][1])
    expect(Math.min(...ys)).toBeLessThan(-10)
    expect(Math.max(...ys)).toBeGreaterThan(10)
  })

  it('latches the blur with some give, so a cadence hovering at 100 rpm never flickers it', () => {
    const spin = new FastCadence()
    expect(spin.update(98, 0)).toBe(false)
    expect(spin.update(null, 0.1)).toBe(false)
    expect(spin.update(100, 0.2)).toBe(true)
    // readings bobbing either side of 100 several times a second: on once, and it stays on
    let flips = 0
    let was = true
    for (let i = 1; i <= 60; i++) {
      const on = spin.update(i % 2 ? 99 : 101, 0.2 + i * 0.1)
      if (on !== was) flips++
      was = on
    }
    expect(flips).toBe(0)
    // under 95 it goes off, but not within 2 s of coming on
    const fresh = new FastCadence()
    fresh.update(102, 10)
    expect(fresh.update(80, 11)).toBe(true)
    expect(fresh.update(96, 12.5)).toBe(true)
    expect(fresh.update(SPIN_OFF - 1, 12.5)).toBe(false)
    expect(fresh.update(99, 13)).toBe(false)
  })

  it('whips the recumbent’s flag harder the faster the rider goes, and hangs it at a stop', () => {
    expect(Math.floor(bikePhase('recumbent', riding({ speedKmh: 3 })) / 4)).toBe(0)
    expect(Math.floor(bikePhase('recumbent', riding({ speedKmh: 15 })) / 4)).toBe(1)
    expect(Math.floor(bikePhase('recumbent', riding({ speedKmh: 40 })) / 4)).toBe(2)
  })

  it('bounces the basket only while rolling', () => {
    for (let s = 0; s < 200; s++) expect(bikePhase('cruiser', riding({ moving: false, step: s }))).toBe(0)
    expect(Array.from({ length: 200 }, (_, s) => bikePhase('cruiser', riding({ step: s }))).some((p) => p > 0)).toBe(true)
  })

  it('hops the BMX at a crest and on the Wardrobe, never another bike and never under Reduce Motion', () => {
    const crest = (m: number) => (m < 95 ? 5 : m < 105 ? 5 - (m - 95) : -5)
    expect(bikeLift('bmx', riding(), 100, crest)).toBe(HOP_PX)
    expect(bikeLift('bmx', riding({ still: true }), 100, crest)).toBe(0)
    expect(bikeLift('road', riding(), 100, crest)).toBe(0)
    expect(bikeLift('bmx', riding(), 300, crest)).toBe(0)
    expect(Array.from({ length: 60 }, (_, t) => bikeLift('bmx', previewMoment(t), 0, () => 0)).some((h) => h > 0)).toBe(true)
  })

  it('runs a glint round the gold bike now and then, slowly, and none under Reduce Motion', () => {
    const l = look('gold')
    expect(wearsExtras(l)).toBe(true)
    const at = (t: number, still = false) => {
      const pen = new Pen()
      drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, { ...previewMoment(t), still })
      return drawn(pen)
    }
    expect(at(6)).toBeGreaterThan(0)
    expect(at(40)).toBe(0)
    expect(at(6, true)).toBe(0)
    // it moves less than three pixels a tick
    for (let t = 1; t < 18; t++) {
      const a = glintAt(t - 1)!
      const b = glintAt(t)!
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThan(3.5)
    }
  })

  it('moves the hats and faces to wherever the bike seats the head, and lamps to where the bike has them', () => {
    for (const f of SHOP_FRAMES.filter((x) => x !== 'gold' && x !== 'rocket')) {
      const at = extrasOffsets(f, false, 2)!
      const sk = shopSkeleton(f, false, 2)!
      expect(at.head, f).toEqual([Math.round(sk.head[0] - 9), Math.round(sk.head[1] + 34)])
      expect(SHOP_LAMPS[f], f).toBeTruthy()
    }
    expect(extrasOffsets('road', false, 2)).toBeNull()
    expect(extrasOffsets('rocket', false, 2)).toBeNull()
    expect(SHOP_LAMPS.rocket, 'rocket').toBeTruthy()
    for (const f of ['unicycle', 'chair', 'horse', 'warhog'] as const) expect(SHOP_LAMPS[f]?.front, f).toBeNull()
  })
})
