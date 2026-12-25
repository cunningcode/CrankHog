import { describe, expect, it } from 'vitest'
import { ClimbFollower, type ClimbInputs } from './climb-follower'

const slope = { uphillPct: 100, downhillPct: 50, limitPct: 20 }
const base = { riding: true, follow: true, mode: 'erg', gradePct: 0, slope } satisfies Omit<ClimbInputs, 'now'>

/** Ticks every 250 ms for `s` seconds and says what went out. */
function ride(f: ClimbFollower, s: number, over: Partial<ClimbInputs>, from = 0): { sent: number[]; now: number } {
  const sent: number[] = []
  let now = from
  for (; now < from + s * 1000; now += 250) {
    const v = f.update({ ...base, ...over, now })
    if (v !== null) sent.push(v)
  }
  return { sent, now }
}

describe('ClimbFollower', () => {
  it('eases onto a hill in ERG, a step at a time, and settles on it', () => {
    const f = new ClimbFollower()
    const flat = ride(f, 5, {})
    expect(flat.sent).toEqual([0])
    const hill = ride(f, 20, { gradePct: 8 }, flat.now)
    expect(hill.sent.at(-1)).toBeCloseTo(8, 0)
    expect(hill.sent.length).toBeLessThanOrEqual(8)
    expect([...hill.sent]).toEqual([...hill.sent].sort((a, b) => a - b))
    expect(ride(f, 20, { gradePct: 8.2 }, hill.now).sent).toEqual([])
  })

  it('tilts as Road would: half a descent, by the rider’s Trainer feel', () => {
    expect(ride(new ClimbFollower(), 20, { gradePct: -8 }).sent.at(-1)).toBeCloseTo(-4, 0)
  })

  it('leaves Road and Slope to the KICKR, and comes level once when the ride ends', () => {
    const f = new ClimbFollower()
    const road = ride(f, 10, { mode: 'sim', gradePct: 6 })
    expect(road.sent).toEqual([])
    expect(ride(f, 5, { riding: false, mode: 'idle', gradePct: null }, road.now).sent).toEqual([0])
  })

  it('stays silent when asked to stay level, with no road, or with no ride', () => {
    expect(ride(new ClimbFollower(), 5, { follow: false, gradePct: 9 }).sent).toEqual([])
    expect(ride(new ClimbFollower(), 5, { gradePct: null }).sent).toEqual([])
    expect(ride(new ClimbFollower(), 5, { riding: false, gradePct: 9 }).sent).toEqual([])
  })

  it('comes level when following is turned off part way up', () => {
    const f = new ClimbFollower()
    const up = ride(f, 15, { gradePct: 7 })
    expect(ride(f, 5, { follow: false, gradePct: 7 }, up.now).sent).toEqual([0])
  })
})
