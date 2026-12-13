import { describe, expect, it } from 'vitest'
import { DEFAULT_OUTFIT, flameAt, hasWheels, resolveLook, SHOP_FRAMES, SPIN, type Look, type Outfit } from '../wardrobe'
import { alpha } from './color'
import { hex } from './color'
import { bikeLift, bikePhase, drawExtras, flameLength, hoverBob, Pen, previewMoment, wearsExtras, type Moment } from './extras'
import { LAYERS } from './extras/pen'
import { BRAND } from './palettes'
import { OX, PART, W } from './sprite-parts'
import { PEDAL_FRAMES, rasterSprite, type Sprite } from './sprites'
import { extrasOffsets, shopSkeleton, wheelSpots } from './sprites-shop'
import { chairFoot, moreSkeleton, sirLoinWave, turnOf } from './sprites-shop-more'

// The shop's second shelf on the Pixel Road (sprites-shop-more.ts, extras/bikes.ts): the office chair, the mower, the
// horse, the hoverboard, the rocket bike, the bathtub, the rickshaw with Sir Loin and the war hog.

const look = (frame: string, o: Partial<Outfit> = {}): Look => resolveLook({ ...DEFAULT_OUTFIT, bike: `bike.${frame}`, ...o }, BRAND.stayer)
const sprite = (l: Look, k: { frame?: number; tilt?: number; phase?: number } = {}): Sprite =>
  rasterSprite({ kind: 'rider', frame: k.frame ?? 2, spoke: 0, tilt: k.tilt ?? 0, standing: false, look: l, phase: k.phase })
const riding = (over: Partial<Moment> = {}): Moment => ({ ...previewMoment(5), preview: false, effort: 0.7, speedKmh: 30, ...over })
/** What the extras draw for a look at a moment: how many pixels, and every colour. */
function extras(l: Look, m: Moment): { n: number; inks: Set<number> } {
  const pen = new Pen()
  pen.inks = new Set()
  drawExtras(pen, l, { standing: false, tilt: 0, bob: 0 }, m)
  return { n: LAYERS.reduce((n, k) => n + pen.layers[k].reduce((c, p) => c + (p >>> 24 ? 1 : 0), 0), 0), inks: pen.inks }
}
const SECOND = ['chair', 'mower', 'horse', 'hover', 'rocket', 'tub', 'rickshaw', 'warhog'] as const
/** A road up a steady climb to a crest at 200 m and down the other side. */
const crest = (m: number): number => (m < 190 ? 5 : m < 210 ? 5 - (m - 190) * 0.5 : -5)

describe('the shop’s second shelf of bikes on the Pixel Road', () => {
  it('is in the shop’s list of bikes, every one', () => {
    for (const f of SECOND) expect(SHOP_FRAMES, f).toContain(f)
  })

  it('gallops the horse and the war hog a stride to each turn of the cranks, a hoof always down and the rider rising with the body', () => {
    for (const f of ['horse', 'warhog'] as const) {
      const drawn = new Set<string>()
      for (let frame = 0; frame < PEDAL_FRAMES; frame++) {
        drawn.add(sprite(look(f), { frame }).px.join())
        // up a pixel on the frames one hoof carries it
        expect(shopSkeleton(f, false, frame)!.hip[1], `${f} ${frame}`).toBe(shopSkeleton(f, false, 0)!.hip[1] - (frame % 2))
      }
      expect(drawn.size, f).toBe(PEDAL_FRAMES)
    }
    expect(hasWheels('horse') || hasWheels('warhog') || hasWheels('hover')).toBe(false)
    expect(hasWheels('chair') && hasWheels('rocket') && hasWheels('tub')).toBe(true)
  })

  it('streams the mane and the banner in the wind of riding, hangs them at a stop, and holds them under Reduce Motion', () => {
    for (const f of ['horse', 'warhog'] as const) {
      expect(bikePhase(f, riding({ moving: false })), f).toBe(0)
      expect(bikePhase(f, riding({ still: true })), f).toBe(0)
      const fast = new Set(Array.from({ length: 24 }, (_, t) => bikePhase(f, riding({ t, speedKmh: 35 }))))
      const slow = new Set(Array.from({ length: 6 }, (_, t) => bikePhase(f, riding({ t, speedKmh: 8 }))))
      expect([...fast].every((p) => p >= 1 && p <= 4), f).toBe(true)
      expect(fast.size, f).toBe(4)
      expect(slow.size, f).toBeLessThan(4)
      // the flag and the mane look different streaming and hanging
      expect(sprite(look(f), { phase: 2 }).px.join(), f).not.toBe(sprite(look(f), { phase: 0 }).px.join())
    }
  })

  it('pushes the office chair along with the feet in turn: planted and pulled back, then lifted forward', () => {
    let planted = 0
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2
      const [x, y] = chairFoot(a)
      const [x2] = chairFoot(a + 0.05)
      if (y === -2) {
        planted++
        // on the road, the foot goes back as the chair goes forward
        if (k < 31) expect(x2, `at ${k}`).toBeLessThan(x)
      } else expect(y, `at ${k}`).toBeLessThan(-2)
    }
    // half the stroke on the road (the turn's first sample, where it lifts, counted on it)
    expect(planted).toBeGreaterThanOrEqual(32)
    expect(planted).toBeLessThanOrEqual(33)
    // the two feet push in turn
    expect(chairFoot(0)[0]).not.toBe(chairFoot(Math.PI)[0])
  })

  it('spins the office chair a full turn at the top of a climb, on a loop off the bike, and never under Reduce Motion', () => {
    const grade = (d: number) => crest(d)
    const steps = new Set<number>()
    for (let m = 195; m <= 205; m += 0.25) steps.add(bikePhase('chair', riding(), m, grade))
    // every eighth of the way round, the last back to facing down the road
    for (let s = 0; s < 8; s++) expect(steps.has(s), `step ${s}`).toBe(true)
    for (let m = 0; m <= 180; m += 1) expect(bikePhase('chair', riding(), m, grade)).toBe(0)
    expect(bikePhase('chair', riding({ still: true }), 200, grade)).toBe(0)
    const loop = Array.from({ length: Math.round(SPIN.previewS / 0.11) }, (_, t) => bikePhase('chair', previewMoment(t)))
    expect(loop.some((p) => p > 0)).toBe(true)
    expect(loop.filter((p) => p === 0).length).toBeGreaterThan(loop.length / 2)
    // half way round, the rider faces back up the road: the sprite turned about the gas lift, mirrored
    expect(turnOf('chair', 4)?.angle).toBeCloseTo(Math.PI)
    expect(turnOf('chair', 0)).toBeUndefined()
    expect(turnOf('road', 4)).toBeUndefined()
    const facing = sprite(look('chair'), { phase: 0 })
    const back = sprite(look('chair'), { phase: 4 })
    expect(back.box.x0).toBeLessThanOrEqual(-facing.box.x1 + 1)
    expect(back.box.x1).toBeGreaterThanOrEqual(-facing.box.x0 - 1)
    // and the hats go round with the head
    expect(extrasOffsets('chair', false, 2, 4)!.head[0]).toBeLessThan(extrasOffsets('chair', false, 2, 0)!.head[0])
  })

  it('bobs the hoverboard slowly over a pulsing shadow and a faint glow, none of it moving under Reduce Motion', () => {
    // up and down, no faster than once a second at the road's nine ticks a second
    let flips = 0
    for (let t = 1; t < 900; t++) if (hoverBob(t) !== hoverBob(t - 1)) flips++
    expect(flips).toBeGreaterThan(20)
    expect(flips).toBeLessThan(100)
    expect(Array.from({ length: 60 }, (_, t) => bikeLift('hover', riding({ t }), 0, () => 0)).some((h) => h > 0)).toBe(true)
    expect(Array.from({ length: 60 }, (_, t) => bikeLift('hover', riding({ t, still: true }), 0, () => 0)).every((h) => h === 0)).toBe(true)
    expect(wearsExtras(look('hover'))).toBe(true)
    const a = extras(look('hover'), riding({ t: 3, still: true }))
    const b = extras(look('hover'), riding({ t: 40, still: true }))
    expect(a.n).toBeGreaterThan(0)
    expect(a.n).toBe(b.n)
  })

  it('grows the rocket’s flame with the watts, and smokes only over FTP while rolling, never under Reduce Motion', () => {
    expect(flameAt(0)).toBeGreaterThan(0)
    expect(flameAt(1.3)).toBe(1)
    const lengths = [0, 0.4, 0.8, 1.1, 1.4].map((effort) => flameLength(riding({ effort })))
    for (let i = 1; i < lengths.length; i++) expect(lengths[i]!).toBeGreaterThanOrEqual(lengths[i - 1]!)
    expect(lengths[4]!).toBeGreaterThan(lengths[0]! + 8)
    const smoke = hex('#b8bec8') & 0xffffff
    expect(extras(look('rocket'), riding({ overFtp: true })).inks.has(smoke)).toBe(true)
    // the latch says when: under it (or at a stop, or held still) no smoke, however hard
    expect(extras(look('rocket'), riding({ overFtp: false, effort: 1.5 })).inks.has(smoke)).toBe(false)
    expect(extras(look('rocket'), riding({ overFtp: true, moving: false })).inks.has(smoke)).toBe(false)
    expect(extras(look('rocket'), riding({ overFtp: true, still: true })).inks.has(smoke)).toBe(false)
    // under Reduce Motion the flame still burns, steady
    expect(extras(look('rocket'), riding({ t: 3, still: true })).n).toBe(extras(look('rocket'), riding({ t: 4, still: true })).n)
    expect(extras(look('rocket'), riding({ t: 3, still: true })).n).toBeGreaterThan(0)
  })

  it('sprays the mower’s clippings and leaves its cut stripe, and the tub its bubbles, only while it’s all moving', () => {
    for (const f of ['mower', 'tub'] as const) {
      expect(wearsExtras(look(f)), f).toBe(true)
      expect(extras(look(f), riding()).n, f).toBeGreaterThan(0)
      expect(extras(look(f), riding({ still: true })).n, f).toBe(0)
    }
    expect(extras(look('mower'), riding({ moving: false })).n).toBe(0)
    expect(extras(look('mower'), previewMoment(4)).n).toBeGreaterThan(0)
  })

  it('carries Sir Loin in the rickshaw in his own colours, waving while it rolls and resting at a stop', () => {
    const hog = hex(BRAND.hog) >>> 0
    expect(sprite(look('rickshaw')).px.includes(hog)).toBe(true)
    for (const f of SHOP_FRAMES.filter((x) => x !== 'rickshaw')) expect(sprite(look(f)).px.includes(hog), f).toBe(false)
    expect(bikePhase('rickshaw', riding({ moving: false }))).toBe(0)
    expect(bikePhase('rickshaw', riding({ still: true }))).toBe(0)
    const waves = new Set(Array.from({ length: 24 }, (_, t) => bikePhase('rickshaw', riding({ t }))))
    expect(waves.size).toBe(4)
    expect(sirLoinWave(0)).toBeNull()
    // resting, and the wave's three places (it passes the middle going and coming back)
    const drawn = new Set([0, 1, 2, 3, 4].map((phase) => sprite(look('rickshaw'), { phase }).px.join()))
    expect(drawn.size).toBe(4)
    // the puller sits clear in front of him: the rider's back well ahead of his snout
    expect(moreSkeleton('rickshaw', false, 0)!.hip[0]).toBeGreaterThan(4)
  })

  it('puts nothing on wheels the horse, the war hog and the hoverboard haven’t got', () => {
    const neon = (f: string) => extras(look(f, { wheels: 'wheels.neon' }), riding()).n
    expect(neon('road')).toBeGreaterThan(0)
    for (const f of ['horse', 'warhog']) expect(neon(f), f).toBe(0)
  })

  it('keeps all of it inside the sprite tilted either way', () => {
    for (const f of SECOND)
      for (const tilt of [-5, 5]) {
        const { box } = sprite(look(f), { tilt, phase: 2 })
        expect(box.x0 + OX, `${f} ${tilt}`).toBeGreaterThanOrEqual(1)
        expect(box.x1 + OX, `${f} ${tilt}`).toBeLessThanOrEqual(W - 2)
      }
  })

  it('burns nothing under or through the rickshaw’s cab, whatever fire the rider wears, and starts every trail behind it', () => {
    // the fire palettes' yellows and oranges (their red tips are the same red as a jetpack's band, so it's left out)
    const FIRE = new Set(['#ffe27a', '#ff9a3a', '#fff6c8', '#fff3c4', '#ffd04a', '#ff8a2a', '#e8501a', '#ffb347'].map((c) => hex(c) & 0xffffff))
    /** Pixels the extras drew inside a box round the cab, its hood and Sir Loin (rider space), of a colour `pick` picks. */
    const inCab = (pen: Pen, pick: (rgb: number) => boolean, layers: readonly (keyof Pen['layers'])[] = LAYERS) => {
      let n = 0
      for (const l of layers)
        pen.layers[l].forEach((p, i) => {
          if (!alpha(p) || !pick(p & 0xffffff)) return
          const x = (i % pen.w) - pen.ox
          const y = Math.floor(i / pen.w) - pen.oy
          if (x >= -26 && x <= 3 && y >= -48 && y <= 2) n++
        })
      return n
    }
    const draw = (frame: string, o: Partial<Outfit>, m: Moment) => {
      const pen = new Pen()
      drawExtras(pen, look(frame, o), { standing: false, tilt: 0, bob: 0, ...extrasOffsets(frame as Look['bike']['frame'], false, 2) }, m)
      return pen
    }
    const hot = [riding({ overFtp: true, effort: 1.4, gradePct: 6 }), previewMoment(5), previewMoment(23)]
    const fires: Partial<Outfit>[] = [{ trail: 'trail.flames' }, { wheels: 'wheels.flames' }, { back: 'back.jetpack' }, { back: 'back.greatsword' }, { pet: 'pet.dragon' }, { pet: 'pet.elder' }, { pet: 'pet.phoenix' }]
    const burns = (pen: Pen) => LAYERS.some((l) => pen.layers[l].some((p) => alpha(p) > 0 && FIRE.has(p & 0xffffff)))
    for (const o of fires) {
      // on a road bike each of them burns (so the check below would see it)
      expect(hot.some((m) => burns(draw('road', o, m))), JSON.stringify(o)).toBe(true)
      for (const m of hot) expect(inCab(draw('rickshaw', o, m), (c) => FIRE.has(c)), `rickshaw ${JSON.stringify(o)}`).toBe(0)
    }
    // every trail starts behind the cab (on the road bike they start just behind its back wheel, inside that box)
    for (const trail of ['trail.dust', 'trail.bubbles', 'trail.rainbow', 'trail.lightning', 'trail.sixseven']) {
      const m = riding({ t: 0 })
      expect(inCab(draw('road', { trail }, m), () => true, ['backfx']), `road ${trail}`).toBeGreaterThan(0)
      expect(inCab(draw('rickshaw', { trail }, m), () => true, ['backfx']), `rickshaw ${trail}`).toBe(0)
    }
  })

  it('rings only real wheels with the wheels extras, on every bike, and nothing where there are none', () => {
    for (const f of ['road', ...SHOP_FRAMES] as const) {
      const l = look(f)
      const spr = sprite(l)
      const spots = hasWheels(f) ? wheelSpots(f) : []
      // each spot is a wheel the sprite draws: its tyre round most of the circle
      for (const { at, r } of spots) {
        let on = 0
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2
          let hit = false
          for (let dy = -1; dy <= 1 && !hit; dy++)
            for (let dx = -1; dx <= 1 && !hit; dx++) {
              const x = Math.round(spr.ox + at[0] + Math.cos(a) * r) + dx
              const y = Math.round(spr.oy + at[1] + Math.sin(a) * r) + dy
              hit = spr.part[y * spr.w + x] === PART.wheel
            }
          if (hit) on++
        }
        expect(on, `${f} wheel at ${at}`).toBeGreaterThanOrEqual(8)
      }
      for (const wheels of ['wheels.neon', 'wheels.hover', 'wheels.flames']) {
        // what the wheels extra adds over the bike's own extras (the mower's clippings, the hoverboard's glow)
        const pen = new Pen()
        const bare = new Pen()
        const pose = { standing: false, tilt: 0, bob: 0, ...extrasOffsets(f, false, 2) }
        drawExtras(pen, look(f, { wheels }), pose, previewMoment(5))
        drawExtras(bare, look(f), pose, previewMoment(5))
        let drawn = 0
        let stray = 0
        for (const layer of LAYERS)
          pen.layers[layer].forEach((p, i) => {
            if (!alpha(p) || p === bare.layers[layer][i]) return
            drawn++
            const x = (i % pen.w) - pen.ox
            const y = Math.floor(i / pen.w) - pen.oy
            // a ring and its glow round a wheel and on the road under it, flames trailing back and up off it
            const fl = wheels === 'wheels.flames'
            if (!spots.some(({ at, r }) => x >= at[0] - r - (fl ? 12 : 3.5) && x <= at[0] + r + 3.5 && y >= at[1] - r - (fl ? 8 : 3.5) && y <= at[1] + r + 3.5)) stray++
          })
        const none = spots.length === 0 || (f === 'rickshaw' && wheels === 'wheels.flames')
        if (none) expect(drawn, `${f} ${wheels}`).toBe(0)
        else {
          expect(drawn, `${f} ${wheels}`).toBeGreaterThan(0)
          expect(stray, `${f} ${wheels}`).toBe(0)
        }
      }
    }
  })
})
