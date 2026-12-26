import { describe, expect, it } from 'vitest'
import { ServerClock } from './clock'

const DAY = 24 * 3600_000

/** A device `ahead` ms ahead of the server, whose answers take `trip` ms. */
function setup(ahead: number, trip = 100) {
  const w = { t: 1_000_000_000, ahead, trip, asked: 0, has: true, fails: false }
  const clock = new ServerClock(
    async () => {
      w.asked++
      w.t += w.trip / 2
      const at = w.t
      w.t += w.trip / 2
      if (w.fails) throw new Error('offline')
      return w.has ? at : null
    },
    () => w.t + w.ahead,
    () => w.t,
  )
  return { w, clock }
}

describe("the server's clock", () => {
  it('says how far out a wrong clock is, either way', async () => {
    expect(await setup(DAY).clock.offset()).toBe(-DAY)
    expect(await setup(-DAY).clock.offset()).toBe(DAY)
  })

  it('leaves a clock alone that is close enough, or that a slow answer can’t tell from right', async () => {
    expect(await setup(30_000).clock.offset()).toBe(0)
    expect(await setup(-90_000, 120_000).clock.offset()).toBe(0)
  })

  it('asks once in a while, and again when the device’s clock is set', async () => {
    const { w, clock } = setup(DAY)
    await Promise.all([clock.offset(), clock.offset()])
    await clock.offset()
    expect(w.asked).toBe(1)
    w.ahead = 0
    expect(await clock.offset()).toBe(0)
    expect(w.asked).toBe(2)
    w.t += 11 * 60_000
    await clock.offset()
    expect(w.asked).toBe(3)
  })

  it('knows a server without the clock, and never takes a failure for one', async () => {
    const old = setup(DAY)
    old.w.has = false
    expect(await old.clock.offset()).toBeNull()
    const { w, clock } = setup(DAY)
    w.fails = true
    await expect(clock.offset()).rejects.toThrow('offline')
    w.fails = false
    expect(await clock.offset()).toBe(-DAY)
  })
})
