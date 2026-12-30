import { describe, expect, it } from 'vitest'
import type { Footprint } from './buildings'
import { builtUp, gardens, yards, verges } from './town-ground'

const M = 111_319.49
const house = (x: number, y: number, size = 10, height = 7): Footprint => {
  const p = (a: number, b: number): [number, number] => [(x + a) / M, (y + b) / M]
  return { parts: [{ rings: [[p(0, 0), p(size, 0), p(size, size), p(0, size), p(0, 0)]] }], height, minHeight: 0, seed: x + y }
}
// a road north along x = 0
const beside = (m: number, off: number): [number, number] => [off / M, m / M]

describe('builtUp', () => {
  it('is a town between houses in a row, on their side only, and not out in the country', () => {
    const at = builtUp([0, 25, 50, 75, 100].map((y) => house(14, y)), beside)
    expect(at(50, 1)).toBe(1)
    expect(at(50, -1)).toBe(0)
    expect(at(400, 1)).toBe(0)
  })

  it("isn't a town for one house on its own", () => {
    expect(builtUp([house(20, 50, 6)], beside)(110, 1)).toBeLessThan(0.5)
  })
})

describe('gardens', () => {
  it('go round a house, not a block of flats or a hall', () => {
    const [ring, ...more] = gardens([house(14, 0), house(60, 0, 40), house(14, 40, 12, 24)])
    expect(more).toEqual([])
    const xs = ring!.map((p) => p[0] * M)
    expect(Math.min(...xs)).toBeCloseTo(8, 1)
    expect(Math.max(...xs)).toBeCloseTo(30, 1)
  })
})

describe('yards', () => {
  it('go round what has no garden, wider round something tall', () => {
    const rings = yards([house(14, 0), house(60, 0, 40), house(14, 40, 12, 24)])
    expect(rings).toHaveLength(2)
    const left = rings.map((r) => Math.min(...r.map((p) => p[0] * M)))
    expect(60 - left[0]!).toBeCloseTo(9.8, 1)
    expect(14 - left[1]!).toBeCloseTo(24, 1)
  })
})

describe('the verge along a town', () => {
  // the road north along x = 0, spots in metres
  const beside = (m: number, off: number): [number, number] => [off, m]
  const along = (over: { town?: (m: number, side: 1 | -1) => number; color?: (x: number, y: number) => string | null; off?: (x: number) => number } = {}) =>
    verges(0, 120, over.town ?? (() => 1), beside, over.color ?? (() => 'green'), over.off ?? ((x) => Math.abs(x)))

  it('runs beside the pavement on both sides, thinner further out, never over the road', () => {
    const v = along()
    expect(new Set(v.map((s) => s.ring[0]![0])).size).toBe(8)
    for (const { ring } of v) {
      expect(ring[0]).toEqual(ring.at(-1))
      for (const [x] of ring) expect(Math.abs(x)).toBeGreaterThan(4)
    }
    // halfway along, clear of its ends
    const right = v.filter((s) => s.ring[0]![0] > 0 && Math.min(...s.ring.map((p) => p[1])) < 60 && Math.max(...s.ring.map((p) => p[1])) > 60).map((s) => s.share)
    expect(right).toHaveLength(4)
    expect(right).toEqual([...right].sort((a, b) => b - a))
  })

  it('is only in a town, never over water, and not folded over inside a tight bend', () => {
    expect(along({ town: () => 0 })).toEqual([])
    expect(along({ town: (_m, side) => (side > 0 ? 1 : 0) }).every((v) => v.ring[0]![0] > 0)).toBe(true)
    expect(along({ color: () => null })).toEqual([])
    for (const { ring } of along({ color: (_x, y) => (y < 60 ? 'green' : null) })) for (const [, y] of ring) expect(y).toBeLessThan(60)
    expect(along({ off: () => 3 })).toEqual([])
  })

  it('fades out at its ends rather than stopping at a line, and changes from green to paved with no gap between', () => {
    const near = along({ town: (_m, side) => (side > 0 ? 1 : 0), color: (_x, y) => (y < 60 ? 'green' : 'paved') }).filter((v) => v.ring[0]![0] < 5)
    const strips = near.map((v) => ({ color: v.color, share: v.share, from: Math.min(...v.ring.map((p) => p[1])), to: Math.max(...v.ring.map((p) => p[1])) }))
    for (const [i, s] of strips.slice(1).entries()) expect(s.from).toBe(strips[i]!.to)
    const full = Math.max(...strips.map((s) => s.share))
    expect(strips[0]!.share).toBeLessThan(full / 2)
    expect(strips.at(-1)!.share).toBeLessThan(full / 2)
    const change = strips.findIndex((s) => s.color === 'paved')
    expect([strips[change - 1]!.share, strips[change]!.share]).toEqual([full, full])
  })
})
