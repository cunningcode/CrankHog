import { describe, expect, it } from 'vitest'
import { TrainerZeroFilter, ZERO_HOLD_MS, type TrainerReading } from './trainer-zeros'

/** Feeds readings 250 ms apart (a KICKR's rate) and returns what got through, by time. */
function run(readings: TrainerReading[], filter = new TrainerZeroFilter(), start = 0) {
  return readings.map((r, i) => ({ t: start + i * 250, ...filter.filter(r, start + i * 250) }))
}
const pedalling = (n: number, powerW = 80, cadenceRpm = 104): TrainerReading[] => Array.from({ length: n }, () => ({ powerW, cadenceRpm }))

describe('TrainerZeroFilter', () => {
  it('drops a lone 0 W in the middle of a pedal stroke (the KICKR CORE glitch)', () => {
    const out = run([...pedalling(4), { powerW: 0, cadenceRpm: 104 }, ...pedalling(4)])
    expect(out.map((o) => o.powerW)).toEqual([80, 80, 80, 80, undefined, 80, 80, 80, 80])
    expect(out.every((o) => o.cadenceRpm === 104)).toBe(true)
  })

  it('drops half a second of 0 W too', () => {
    const out = run([...pedalling(2), { powerW: 0, cadenceRpm: 104 }, { powerW: 0, cadenceRpm: 104 }, ...pedalling(2)])
    expect(out.map((o) => o.powerW)).toEqual([80, 80, undefined, undefined, 80, 80])
  })

  it('never passes on 0 rpm while the trainer still reports power, however long it lasts', () => {
    // as on the ride that showed it: 0 rpm for 7 s at about 80 W, with a 0 W glitch inside it
    const zeroRpm = Array.from({ length: 28 }, (_, i): TrainerReading => ({ powerW: i === 10 ? 0 : 80, cadenceRpm: 0 }))
    const out = run([...pedalling(4, 80, 101), ...zeroRpm, ...pedalling(4, 80, 101)])
    expect(out.some((o) => o.cadenceRpm === 0)).toBe(false)
    expect(out.some((o) => o.powerW === 0)).toBe(false)
    expect(out.at(-1)).toMatchObject({ powerW: 80, cadenceRpm: 101 })
  })

  it('drops a moment of 0 W and 0 rpm together', () => {
    const out = run([...pedalling(4), { powerW: 0, cadenceRpm: 0 }, ...pedalling(4)])
    expect(out[4]).toEqual({ t: 1000 })
  })

  it('believes a real stop once it has lasted a second, power first, then cadence', () => {
    const stopped = Array.from({ length: 12 }, (): TrainerReading => ({ powerW: 0, cadenceRpm: 0 }))
    const out = run([...pedalling(4), ...stopped])
    const firstZero = out.findIndex((o) => o.powerW === 0)
    expect(out[firstZero]!.t - out[4]!.t).toBe(ZERO_HOLD_MS)
    expect(out[firstZero]!.cadenceRpm).toBe(0)
    expect(out.slice(firstZero).every((o) => o.powerW === 0 && o.cadenceRpm === 0)).toBe(true)
  })

  it('0 rpm waits for the 0 W to be believed when the legs stop before the power reads 0', () => {
    const out = run([...pedalling(4), { powerW: 40, cadenceRpm: 0 }, { powerW: 20, cadenceRpm: 0 }, ...Array.from({ length: 8 }, () => ({ powerW: 0, cadenceRpm: 0 }))])
    const firstRpm = out.findIndex((o) => o.cadenceRpm === 0)
    const firstW = out.findIndex((o) => o.powerW === 0)
    expect(firstRpm).toBe(firstW)
    expect(out[firstW]!.t - out[6]!.t).toBe(ZERO_HOLD_MS)
  })

  it('passes anything above zero at once, even right after a stop', () => {
    const f = new TrainerZeroFilter()
    run(Array.from({ length: 8 }, () => ({ powerW: 0, cadenceRpm: 0 })), f)
    expect(f.filter({ powerW: 35, cadenceRpm: 40 }, 2000)).toEqual({ powerW: 35, cadenceRpm: 40 })
  })

  it('keeps legs turning with no power (freewheeling) as they are, 0 W after a second', () => {
    const out = run(Array.from({ length: 6 }, () => ({ powerW: 0, cadenceRpm: 60 })))
    expect(out.every((o) => o.cadenceRpm === 60)).toBe(true)
    expect(out.map((o) => o.powerW)).toEqual([undefined, undefined, undefined, undefined, 0, 0])
  })

  it('a trainer that reports no power believes 0 rpm after a second', () => {
    const out = run([{ cadenceRpm: 90 }, ...Array.from({ length: 6 }, () => ({ cadenceRpm: 0 }))])
    expect(out.map((o) => o.cadenceRpm)).toEqual([90, undefined, undefined, undefined, undefined, 0, 0])
  })

  it('reset forgets a run of zeros, so a new connection waits its own second', () => {
    const f = new TrainerZeroFilter()
    run(Array.from({ length: 8 }, () => ({ powerW: 0 })), f)
    f.reset()
    expect(f.filter({ powerW: 0 }, 5000)).toEqual({})
    expect(f.filter({ powerW: 0 }, 6000)).toEqual({ powerW: 0 })
  })
})
