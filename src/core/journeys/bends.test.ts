import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { RoutePoint } from '../routes/model'
import { roundBends } from './bends'
import { courseFromData, type JourneyData } from './course'
import { headingAt, pointAt } from './map'

const M = 111_195
/** A line through east/north metres on the equator. */
const line = (xy: [number, number][]): RoutePoint[] => {
  let distM = 0
  return xy.map(([x, y], i) => {
    if (i) distM += Math.hypot(x - xy[i - 1]![0], y - xy[i - 1]![1])
    return { lat: y / M, lon: x / M, ele: distM / 10, distM }
  })
}
const apart = (a: readonly [number, number], b: readonly [number, number], lat: number) => Math.hypot((a[0] - b[0]) * Math.cos((lat * Math.PI) / 180), a[1] - b[1]) * M
/** How far the line turns at each of its points, degrees. */
const turns = (p: readonly RoutePoint[]) => {
  const out: number[] = []
  for (let i = 1; i < p.length - 1; i++) {
    const h = (a: RoutePoint, b: RoutePoint) => Math.atan2(b.lat - a.lat, (b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180))
    const d = h(p[i]!, p[i + 1]!) - h(p[i - 1]!, p[i]!)
    out.push(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * (180 / Math.PI))
  }
  return out
}
const sharpest = (p: readonly RoutePoint[]) => Math.max(...turns(p))
/** The corners turned on the spot, but for where the road doubles back on itself. */
const corners = (p: readonly RoutePoint[]) => turns(p).filter((t) => t > 30 && t < 169).length

describe('roundBends', () => {
  it('turns a right angle into an arc that stays near the corner and keeps the distances', () => {
    const road = line([[0, 0], [100, 0], [100, 100]])
    const round = roundBends(road, 6)
    expect(sharpest(road)).toBeCloseTo(90)
    expect(sharpest(round)).toBeLessThan(7)
    expect(round[0]).toEqual(road[0])
    expect(round.at(-1)).toEqual(road.at(-1))
    const off = Math.min(...round.map((p) => Math.hypot(p.lon * M - 100, p.lat * M)))
    expect(off).toBeGreaterThan(4)
    expect(off).toBeLessThan(6.1)
    for (const p of round) expect(p.ele).toBeCloseTo(p.distM / 10)
  })

  it('turns the same way as the road, left or right', () => {
    for (const y of [100, -100]) {
      const at = pointAt(roundBends(line([[0, 0], [100, 0], [100, y]]), 6), 100)
      expect(at[0] * M).toBeLessThan(100)
      expect(Math.sign(at[1])).toBe(Math.sign(y))
    }
  })

  it('gives a hairpin room to turn, joined smoothly to both roads', () => {
    for (const side of [1, -1]) {
      const a = (160 * side * Math.PI) / 180
      const round = roundBends(line([[0, 0], [100, 0], [100 + Math.cos(a) * 100, Math.sin(a) * 100]]), 6)
      expect(sharpest(round)).toBeLessThan(12)
      const y = round.map((p) => p.lat * M * side)
      // wide enough for the road to come back beside itself, and its far side where the corner was
      expect(Math.min(...y)).toBeLessThan(-3)
      expect(Math.max(...round.map((p) => p.lon * M))).toBeLessThan(101.5)
      expect(Math.max(...round.map((p) => p.lon * M))).toBeGreaterThan(98)
    }
  })

  it('leaves a straight road alone, and a missing height missing', () => {
    const road = line([[0, 0], [50, 0], [100, 0]])
    expect(roundBends(road, 6)).toEqual(road)
    const flat = line([[0, 0], [100, 0], [100, 100]]).map((p) => ({ ...p, ele: null }))
    expect(roundBends(flat, 6).every((p) => p.ele === null)).toBe(true)
  })

  const dir = 'src/renderer/src/journeys/data'
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json'))
    it(`keeps ${file} on its road`, () => {
      const course = courseFromData(JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) as JourneyData)
      const road = course.route.points
      const off = course.kind === 'grand' ? 12 : 6
      const round = roundBends(road, off)
      let last = -1
      for (const p of round) {
        expect(p.distM).toBeGreaterThan(last)
        last = p.distM
        expect(Number.isFinite(p.lat + p.lon)).toBe(true)
      }
      expect(last).toBe(road.at(-1)!.distM)
      expect(corners(round)).toBeLessThanOrEqual(corners(road) * 0.1)
      let far = 0
      for (let m = 0; m < Math.min(last, 60_000); m += 7) far = Math.max(far, apart(pointAt(round, m), pointAt(road, m), road[0]!.lat))
      expect(far).toBeLessThan(off + 6)
      expect(Number.isFinite(headingAt(round, 50, 10))).toBe(true)
    })
})
