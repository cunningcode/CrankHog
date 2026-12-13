import { describe, expect, it } from 'vitest'
import { ARRIVE_MS, arrivalMs, arrivalPose, BOLT, ENTRANCE_MS, ENTRANCE_STILL_MS, RAINBOW, ROCKET_TURNS, SKY_ENTRANCE_KINDS, type ArrivalGeo, type SkyEntrance } from './sky-entrances'
import { drawSkyProps, type SkyCloud } from './sky-props'
import { hex } from './color'

// How a watcher's cloud arrives (Hogbucks' entrances): short, in the band and never over its top or down among the
// riders, the bolt drawn once with no flash, nothing pink, and a still picture under Reduce Motion.

const W = 240
const H = 160
const AT = 1_000_000
const CEILING = 20
const FLOOR = 110
const home = { x: 140, y: CEILING }
const geo: ArrivalGeo = { boxW: W, left: home.x, top: home.y, w: 52, h: 52, ceiling: CEILING, floor: FLOOR }
const target = { hands: [60, 140] as const, ahead: [80, 150] as const, head: [58, 128] as const }

const draw = (entrance: SkyEntrance | null, ms: number, still = false): Uint32Array => {
  const now = AT + ms
  const p = arrivalPose(entrance, AT, now, still, geo)
  const cloud: SkyCloud = { id: 'dana', x: home.x + p.dx, y: home.y + p.dy, w: 52, h: 52, arriving: p.landed ? null : { u: p.u, fromX: W + 30, fromY: -60 }, entrance, homeX: home.x, homeY: home.y }
  const px = new Uint32Array(W * H)
  drawSkyProps(px, { w: W, h: H, clouds: [cloud], moments: [], greeted: { dana: AT - 60_000 }, arrived: { dana: AT }, now, still, target, ceiling: CEILING, floor: FLOOR })
  return px
}
const inked = (px: Uint32Array, y0 = 0, y1 = H, x0 = 0, x1 = W): number => {
  let n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (px[y * W + x]! >>> 24 > 0) n++
  return n
}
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
const steps = (ms: number) => Array.from({ length: 41 }, (_, i) => (i / 40) * ms)

describe('entrances', () => {
  it('are short, and land the cloud where it belongs', () => {
    for (const e of SKY_ENTRANCE_KINDS) {
      expect(ENTRANCE_MS[e], e).toBeLessThanOrEqual(2_000)
      expect(ENTRANCE_MS[e], e).toBeGreaterThanOrEqual(1_000)
      expect(arrivalPose(e, AT, AT + ENTRANCE_MS[e], false, geo), e).toMatchObject({ dx: 0, dy: 0, shown: 1, landed: true })
      // under Reduce Motion it's simply there
      expect(arrivalPose(e, AT, AT, true, geo), e).toMatchObject({ dx: 0, dy: 0, shown: 1, landed: true })
      expect(arrivalMs(e, false)).toBeGreaterThanOrEqual(ENTRANCE_MS[e])
    }
    // and floating in, as everyone's does without one
    expect(arrivalPose(null, AT, AT + ARRIVE_MS, false, geo).landed).toBe(true)
    expect(arrivalPose(null, AT, AT + ARRIVE_MS / 2, false, geo).dx).toBeGreaterThan(0)
  })

  it('draw nothing over the band’s top (the window’s controls, the panel’s numbers), whatever the moment', () => {
    for (const e of [...SKY_ENTRANCE_KINDS, null]) for (const ms of steps(arrivalMs(e, false))) expect(inked(draw(e, ms), 0, CEILING), `${e} at ${ms}`).toBe(0)
  })

  it('never come down among the riders: a rocket rises from the band’s bottom, never below it', () => {
    for (const ms of steps(ENTRANCE_MS.rocket)) {
      const p = arrivalPose('rocket', AT, AT + ms, false, geo)
      expect(home.y + p.dy + geo.h, `${ms}`).toBeLessThanOrEqual(FLOOR + 0.5)
      expect(inked(draw('rocket', ms), FLOOR + 1), `${ms}`).toBe(0)
    }
    // it starts low and to the left
    const start = arrivalPose('rocket', AT, AT + 1, false, geo)
    expect(start.dx).toBeLessThan(-home.x)
    expect(start.dy).toBeGreaterThan(0)
  })

  it('come by their own way: a bolt, a canopy, a rocket, a rainbow', () => {
    expect(inked(draw('lightning', ENTRANCE_MS.lightning * 0.25))).toBeGreaterThan(10)
    expect(inked(draw('parachute', ENTRANCE_MS.parachute * 0.6))).toBeGreaterThan(30)
    expect(inked(draw('rocket', ENTRANCE_MS.rocket * 0.4))).toBeGreaterThan(20)
    expect(inked(draw('rainbow', ENTRANCE_MS.rainbow * 0.5))).toBeGreaterThan(60)
    // the lightning's cloud isn't there until the strike; the rainbow's comes out on top of it
    expect(arrivalPose('lightning', AT, AT + 100, false, geo).shown).toBe(0)
    expect(arrivalPose('rainbow', AT, AT + 100, false, geo).shown).toBe(0)
  })

  it('strike once and fade, with no flash: the bolt shows over one stretch, small', () => {
    const shows = steps(ENTRANCE_MS.lightning).map((ms) => inked(draw('lightning', ms), CEILING, home.y + 26, home.x - 40, home.x + 30))
    const on = shows.map((n) => (n > 0 ? 'T' : '.')).join('')
    // one run of frames with the bolt, never coming back
    expect(on).toMatch(/T/)
    expect(on).not.toMatch(/T\.+T/)
    // never more than a sliver of the sky lit
    expect(Math.max(...steps(ENTRANCE_MS.lightning).map((ms) => inked(draw('lightning', ms))))).toBeLessThan(W * H * 0.05)
  })

  it('under Reduce Motion, show a still picture of how it came for a couple of seconds, the same all the way through', () => {
    for (const e of SKY_ENTRANCE_KINDS) {
      const a = draw(e, 300, true)
      expect(inked(a), e).toBeGreaterThan(5)
      expect(a.join(), e).toBe(draw(e, 1_500, true).join())
      expect(inked(draw(e, ENTRANCE_STILL_MS + 10, true)), e).toBe(0)
    }
  })

  it('have nothing pink: the rainbow is blue', () => {
    for (const c of RAINBOW) expect(pink(hex(c)), c).toBe(false)
    for (const b of [BOLT, ...ROCKET_TURNS]) for (const c of b.px) if (c >>> 24) expect(pink(c), `#${c.toString(16)}`).toBe(false)
    for (const e of SKY_ENTRANCE_KINDS) for (const ms of steps(ENTRANCE_MS[e])) for (const c of draw(e, ms)) if (c >>> 24) expect(pink(c), e).toBe(false)
  })
})
