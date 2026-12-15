import { describe, expect, it } from 'vitest'
import { ENGINE_TICK_MS, snapshotDue } from './live-engine'

/** How far apart the ride's numbers go to the screen, ms, with engine ticks at `tickAt(k)`. */
function snapshotGaps(tickAt: (k: number) => number, n = 200): number[] {
  let last = -Infinity
  const sent: number[] = []
  for (let k = 0; k < n; k++) {
    const now = tickAt(k)
    if (!snapshotDue(now, last)) continue
    last = now
    sent.push(now)
  }
  return sent.slice(1).map((t, i) => Math.round(t - sent[i]!))
}

describe('the ride’s numbers on the screen', () => {
  it('go every fourth tick, a second apart, even when the ticks come a hair early', () => {
    // setInterval as a ride in the web app showed it: 249.9 ms apart, so four ticks fall just short of a second
    expect(new Set(snapshotGaps((k) => k * (ENGINE_TICK_MS - 0.1)))).toEqual(new Set([1000]))
    expect(new Set(snapshotGaps((k) => k * ENGINE_TICK_MS))).toEqual(new Set([1000]))
  })

  it('and a second apart give or take a late tick, never a second and a quarter as a habit', () => {
    const late = (k: number) => k * ENGINE_TICK_MS + ((k * 7919) % 13) + (k % 37 === 0 ? 60 : 0)
    const gaps = snapshotGaps(late)
    for (const g of gaps) {
      expect(g).toBeGreaterThan(ENGINE_TICK_MS * 3)
      expect(g).toBeLessThan(ENGINE_TICK_MS * 5)
    }
    expect(gaps.filter((g) => g > 1100).length).toBeLessThan(gaps.length / 10)
  })
})
