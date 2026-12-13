import { describe, expect, it } from 'vitest'
import type { Moment, MomentKind } from '../hogbucks/moments'
import { ARRIVE_MS, arrivalEase, drawSkyProps, TICK_MS, type SkyPropsInput } from './sky-props'

const W = 240
const H = 160
const AT = 1_000_000
const dana = { id: 'dana', x: 120, y: 10, w: 52, h: 52 }
const target = { hands: [60, 140] as const, ahead: [80, 150] as const, head: [58, 128] as const }

const input = (over: Partial<SkyPropsInput> = {}): SkyPropsInput => ({ w: W, h: H, clouds: [dana], moments: [], greeted: { dana: AT - 60_000 }, arrived: { dana: AT - 60_000 }, now: AT, still: false, target, ...over })
const draw = (s: SkyPropsInput): Uint32Array => {
  const px = new Uint32Array(W * H)
  drawSkyProps(px, s)
  return px
}
const inked = (px: Uint32Array, x0 = 0, y0 = 0, x1 = W, y1 = H): number => {
  let n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (px[y * W + x]! >>> 24 > 0) n++
  return n
}
const moment = (kind: MomentKind, ms: number): Moment => ({ id: `${kind}-1`, kind, from: 'dana', at: AT - ms })

describe('the sky’s props', () => {
  it('draws nothing for a greeted watcher with nothing playing', () => {
    expect(inked(draw(input()))).toBe(0)
  })

  it('rings a cloud not yet waved at, breathing no faster than once every two seconds, and still under Reduce Motion', () => {
    const waiting = input({ greeted: {} })
    expect(inked(draw(waiting))).toBeGreaterThan(20)
    // a ring that breathes: a quarter second apart it has barely changed; under Reduce Motion it never changes
    const still = (now: number) => draw({ ...waiting, now, still: true })
    expect(still(AT).join()).toBe(still(AT + 1_300).join())
  })

  it('ticks a cloud that was waved at, for a while', () => {
    const ticked = draw(input({ greeted: { dana: AT - 1_000 } }))
    expect(inked(ticked, dana.x + 30, dana.y, dana.x + 60, dana.y + 30)).toBeGreaterThan(5)
    expect(inked(draw(input({ greeted: { dana: AT - TICK_MS - 1 } })))).toBe(0)
  })

  it('floats a newcomer in with a trail, and lands it with a puff', () => {
    expect(arrivalEase(AT - ARRIVE_MS / 2, AT, false)).toBeGreaterThan(0.5)
    expect(arrivalEase(AT - ARRIVE_MS / 2, AT, true)).toBe(1)
    const coming = draw(input({ arrived: { dana: AT - 400 }, clouds: [{ ...dana, arriving: { u: 0.5, fromX: W + 30, fromY: -60 } }] }))
    expect(inked(coming)).toBeGreaterThan(5)
    const landing = draw(input({ arrived: { dana: AT - ARRIVE_MS } }))
    expect(inked(landing, dana.x - 20, dana.y + 30, dana.x + 72, dana.y + 70)).toBeGreaterThan(5)
    // under Reduce Motion it's just there: no trail, no puff
    expect(inked(draw(input({ arrived: { dana: AT - ARRIVE_MS }, still: true })))).toBe(0)
  })

  it('lobs the bottle from the cloud into the rider’s hands', () => {
    const early = draw(input({ moments: [moment('bottle', 500)] }))
    const late = draw(input({ moments: [moment('bottle', 1_150)] }))
    // later in the throw it's down near the hands, earlier it's up by the cloud
    expect(inked(late, 40, 110, 90, 160)).toBeGreaterThan(5)
    expect(inked(early, 40, 120, 90, 160)).toBe(0)
  })

  it('swings the cowbell and hangs the disco ball under their sender’s cloud', () => {
    expect(inked(draw(input({ moments: [moment('cowbell', 500)] })), dana.x, dana.y + 40, dana.x + 60, dana.y + 90)).toBeGreaterThan(20)
    expect(inked(draw(input({ moments: [moment('disco', 10_000)] })), dana.x + 10, dana.y + 40, dana.x + 42, dana.y + 80)).toBeGreaterThan(20)
  })

  it('under Reduce Motion, shows what’s coming as a still picture beside the cloud, the same all the way through', () => {
    for (const kind of ['bottle', 'tip', 'banana', 'compliment', 'cowbell', 'disco'] as const) {
      const a = draw(input({ moments: [moment(kind, 300)], still: true }))
      const b = draw(input({ moments: [moment(kind, 700)], still: true }))
      expect(inked(a), kind).toBeGreaterThan(5)
      expect(a.join(), kind).toBe(b.join())
    }
  })

  it('brings what a UFO’s watcher sends down its tractor beam, stopping short of the rider', () => {
    const ufo = { ...dana, w: 60, ride: 'ufo' as const }
    const beam = draw(input({ clouds: [ufo], moments: [moment('bottle', 400)] }))
    // a soft column of light under the saucer, down toward the rider
    expect(inked(beam, ufo.x, ufo.y + 45, ufo.x + 60, ufo.y + 80)).toBeGreaterThan(40)
    // never on the rider: nothing round their head while it comes down the beam
    expect(inked(beam, target.head[0] - 12, target.head[1] - 8, target.head[0] + 12, H)).toBe(0)
    // a plain cloud throws it in an arc instead: no beam
    expect(inked(draw(input({ moments: [moment('bottle', 400)] })), dana.x, dana.y + 45, dana.x + 60, dana.y + 80)).toBeLessThan(20)
    // still: a short beam under the saucer with it in
    const a = draw(input({ clouds: [ufo], moments: [moment('tip', 300)], still: true }))
    expect(a.join()).toBe(draw(input({ clouds: [ufo], moments: [moment('tip', 900)], still: true })).join())
    expect(inked(a, ufo.x, ufo.y + 40, ufo.x + 60, ufo.y + 62)).toBeGreaterThan(10)
  })

  it('rains a little under a storm cloud as its watcher cheers, above the rider; nothing for a plain cloud', () => {
    const storm = { ...dana, ride: 'storm' as const, rumbleAt: AT - 300 }
    const rain = draw(input({ clouds: [storm] }))
    expect(inked(rain, dana.x, dana.y + 46, dana.x + 52, dana.y + 66)).toBeGreaterThan(3)
    expect(inked(rain, 0, target.head[1] - 9, W, H)).toBe(0)
    expect(inked(draw(input({ clouds: [{ ...dana, rumbleAt: AT - 300 }] })))).toBe(0)
    expect(inked(draw(input({ clouds: [{ ...storm, rumbleAt: AT - 5_000 }] })))).toBe(0)
  })
})

describe('the dares in the sky', () => {
  const near = (px: Uint32Array, x: number, y: number, r: number, pred: (p: number) => boolean): number => {
    let n = 0
    for (let j = Math.max(0, y - r); j < Math.min(H, y + r); j++) for (let i = Math.max(0, x - r); i < Math.min(W, x + r); i++) if (pred(px[j * W + i]!)) n++
    return n
  }
  const white = (p: number) => p >>> 24 > 150 && (p & 0xffffff) === 0xffffff
  const dare = (kind: MomentKind, ms: number, more: Partial<Moment> = {}): Moment => ({ ...moment(kind, ms), ...more })

  it('lights the sender’s cloud through a dare’s warning, steadily, and not once it’s under way', () => {
    const warn = draw(input({ moments: [dare('headwind', 1_500)] }))
    const after = draw(input({ moments: [dare('headwind', 12_000)] }))
    const ring = (px: Uint32Array) => inked(px, dana.x - 6, dana.y, dana.x + dana.w + 6, dana.y + dana.h + 4)
    expect(ring(warn)).toBeGreaterThan(ring(after) + 40)
    // under Reduce Motion it's simply lit, the same all through the warning
    expect(draw(input({ moments: [dare('wall', 1_000)], still: true })).join()).toBe(draw(input({ moments: [dare('wall', 2_200)], still: true })).join())
  })

  it('strikes with one small white flash where the bolt lands, gone in a tenth of a second', () => {
    const [hx, hy] = target.head
    const flash = draw(input({ moments: [dare('bolt', 3_000 + 30)] }))
    const after = draw(input({ moments: [dare('bolt', 3_000 + 180)] }))
    expect(near(flash, hx, hy - 4, 6, white)).toBeGreaterThan(near(after, hx, hy - 4, 6, white))
    // small: the flash is a few dozen pixels over the bolt's own, never the screen
    const whites = (px: Uint32Array) => px.reduce((n, p) => n + (white(p) ? 1 : 0), 0)
    const gone = draw(input({ moments: [dare('bolt', 3_000 + 125)] }))
    expect(whites(flash) - whites(gone)).toBeGreaterThan(10)
    expect(whites(flash) - whites(gone)).toBeLessThan(80)
    // the bolt itself runs from the cloud down to the rider
    expect(inked(flash, 40, 60, 140, 130)).toBeGreaterThan(10)
    // and under Reduce Motion there's no flash and no bolt: a symbol beside the cloud
    const still = draw(input({ moments: [dare('bolt', 3_000 + 30)], still: true }))
    expect(near(still, hx, hy - 4, 6, white)).toBe(0)
    expect(inked(still, dana.x + dana.w, dana.y + 20, dana.x + dana.w + 12, dana.y + 45)).toBeGreaterThan(5)
  })

  it('gathers a storm cloud over the rider through the warning', () => {
    const [hx, hy] = target.head
    const early = draw(input({ moments: [dare('bolt', 300)] }))
    const late = draw(input({ moments: [dare('bolt', 2_800)] }))
    expect(inked(late, hx - 30, hy - 50, hx + 30, hy - 20)).toBeGreaterThan(inked(early, hx - 30, hy - 50, hx + 30, hy - 20))
  })

  it('sends a bolt off the lightning rod straight back up to the sender', () => {
    const strike = draw(input({ moments: [dare('rod', 200)] }))
    const back = draw(input({ moments: [dare('rod', 600 + 300)] }))
    expect(inked(strike)).toBeGreaterThan(10)
    // coming back, it reaches up toward the sender's cloud
    expect(inked(back, dana.x, dana.y + 30, dana.x + 60, dana.y + 70)).toBeGreaterThan(3)
  })

  it('darkens the top of the sky in the storm and rains to just over the riders', () => {
    const storm = draw(input({ moments: [dare('storm', 20_000, { from: null })] }))
    expect(inked(storm, 0, 0, W, 16)).toBeGreaterThan(W * 8)
    // never rain over the riders
    expect(inked(storm, 0, target.head[1] - 20, W, H)).toBe(0)
    const still = (now: number) => draw(input({ moments: [dare('storm', 20_000, { from: null })], still: true, now }))
    expect(still(AT).join()).toBe(still(AT + 900).join())
  })

  it('holds up a ×2 over a double dare’s sender, and badges their cloud while it plays', () => {
    const offer = draw(input({ moments: [dare('double', 2_000)] }))
    expect(inked(offer, dana.x + 10, dana.y - 8, dana.x + 42, dana.y + 3)).toBeGreaterThan(20)
    const playing = draw(input({ moments: [dare('bolt', 6_000, { double: true })] }))
    expect(inked(playing, dana.x, dana.y + 15, dana.x + 16, dana.y + 30)).toBeGreaterThan(20)
  })

  it('passes coins to the rider for a dare ridden, and up to the sender for one failed', () => {
    const [hx, hy] = target.head
    const ridden = draw(input({ moments: [dare('pass', 450, { dare: 'headwind' })] }))
    const failed = draw(input({ moments: [dare('fail', 1_350, { dare: 'headwind' })] }))
    // late in each flight the coins are at the far end of it
    expect(inked(ridden, hx - 14, hy - 40, hx + 14, hy)).toBeGreaterThan(5)
    expect(inked(failed, dana.x, dana.y + 30, dana.x + dana.w, dana.y + 75)).toBeGreaterThan(5)
  })

  it('under Reduce Motion, shows each dare as a still picture, the same all the way through', () => {
    for (const [kind, ms, more] of [
      ['bolt', 6_000, {}],
      ['rod', 300, {}],
      ['headwind', 1_000, {}],
      ['tailwind', 5_000, {}],
      ['double', 3_000, {}],
      ['pass', 500, { dare: 'bolt' }],
      ['fail', 500, { dare: 'bolt' }],
    ] as const) {
      const a = draw(input({ moments: [dare(kind, ms, more)], still: true }))
      const b = draw(input({ moments: [dare(kind, ms + 700, more)], still: true }))
      expect(inked(a), kind).toBeGreaterThan(5)
      expect(a.join(), kind).toBe(b.join())
    }
  })
})

describe('the hype train', () => {
  const hype = (ms: number): Moment => ({ id: 'hype-1', kind: 'hype', from: 'dana', at: AT - ms, amount: 120 })
  it('rolls out of the sender’s cloud and down to over the rider’s head, never onto them', () => {
    const early = draw(input({ moments: [hype(300)] }))
    const pulledUp = draw(input({ moments: [hype(2_100)] }))
    // early it's near the cloud, late it's over the rider (the stop is over their head and a little ahead)
    expect(inked(early, dana.x - 40, dana.y + 30, dana.x + 30, dana.y + 80)).toBeGreaterThan(20)
    expect(inked(early, 40, 90, 110, 125)).toBe(0)
    expect(inked(pulledUp, 50, 90, 140, 118)).toBeGreaterThan(20)
    // nothing of it on the rider's head itself
    expect(inked(pulledUp, target.head[0] - 3, target.head[1] - 2, target.head[0] + 3, target.head[1] + 6)).toBeLessThan(6)
  })

  it('turns its wheels as it rolls, and goes in a puff of steam once the coins are off', () => {
    const a = draw(input({ moments: [hype(900)] }))
    const b = draw(input({ moments: [hype(1_030)] }))
    expect(a.join()).not.toBe(b.join())
    // the coins phase: a fading puff where it pulled up, then nothing
    expect(inked(draw(input({ moments: [hype(2_450)] })))).toBeGreaterThan(10)
    expect(inked(draw(input({ moments: [hype(2_400 + 600)] })))).toBe(0)
  })

  it('under Reduce Motion, is a still train parked beside the sender’s cloud, the same all the way through', () => {
    const a = draw(input({ moments: [hype(300)], still: true }))
    const b = draw(input({ moments: [hype(3_000)], still: true }))
    expect(inked(a)).toBeGreaterThan(30)
    expect(a.join()).toBe(b.join())
  })
})
