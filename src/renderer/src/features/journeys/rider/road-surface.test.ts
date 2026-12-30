import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { RoadSurface, SURFACE_HALF_M, type RoadSource } from './road-surface'

const M = 111_319.49
/** A road north along the prime meridian, level at 100 m, with a bridge from 40 to 60 m. */
const src = (over: Partial<RoadSource> = {}): RoadSource => ({
  at: (m, off) => ({ lon: off / M, lat: m / M, ele: 100 }),
  lengthM: 1_000,
  bridged: (m) => m > 40 && m < 60,
  stripeAt: () => '#ffffff',
  side: (_, s) => ({ town: s > 0 ? 1 : 0, joins: false }),
  ...over,
})
const local = (lon: number, lat: number, ele: number) => new THREE.Vector3(lon * M, ele, -lat * M)
const laid = (atM: number, dir: 1 | -1 = 1, over: Partial<RoadSource> = {}) => {
  const r = new RoadSurface(src(over))
  r.update(atM, dir, 100, 1, local, new THREE.Vector3(), new THREE.Vector3())
  const get = (name: string) => r.mesh.geometry.getAttribute(name)
  const rows = Array.from({ length: get('position').count }, (_, i) => ({ m: -(get('position').getZ(i) + r.mesh.position.z), x: get('position').getX(i), y: get('position').getY(i), off: get('road').getY(i), solid: get('solid').getX(i), right: get('sides').getY(i) }))
  return rows
}

describe('RoadSurface', () => {
  it('lies on the ground from behind the rider to well ahead, whichever way they ride', () => {
    for (const dir of [1, -1] as const) {
      const on = laid(500, dir).filter((p) => p.solid === 1)
      const ahead = on.map((p) => (p.m - 500) * dir)
      expect(Math.min(...ahead)).toBeCloseTo(-70, -1)
      expect(Math.max(...ahead)).toBeCloseTo(260, -1)
      for (const p of on) {
        expect(p.y).toBeCloseTo(0.04, 3)
        expect(p.x).toBeCloseTo(p.off, 2)
        expect(Math.abs(p.off)).toBeLessThanOrEqual(SURFACE_HALF_M + 1e-4)
      }
    }
  })

  it("isn't there on a bridge, past the road's ends, or before the ground has loaded", () => {
    const rows = laid(10)
    expect(rows.filter((p) => p.m > 42 && p.m < 58).every((p) => p.solid === 0)).toBe(true)
    expect(laid(980).filter((p) => p.solid === 1).every((p) => p.m <= 1_000.5)).toBe(true)
    expect(laid(500, 1, { at: (m, off) => ({ lon: off / M, lat: m / M, ele: null }) }).every((p) => p.solid === 0)).toBe(true)
  })

  it('keeps the tarmac level beside a steep bank, and only its margin climbs it', () => {
    const rows = laid(500, 1, { at: (m, off) => ({ lon: off / M, lat: m / M, ele: off > 4 ? 102 : 100 }) }).filter((p) => p.solid === 1)
    for (const p of rows.filter((p) => Math.abs(p.off) < 2.6)) expect(p.y).toBeCloseTo(0.04, 3)
    for (const p of rows.filter((p) => p.off > 4)) expect(p.y).toBeCloseTo(2.04, 3)
  })

  it('is drawn through ground that stands over its edge, a little way either side of it', () => {
    const r = new RoadSurface(src({ at: (m, off) => ({ lon: off / M, lat: m / M, ele: off > 2 && m > 520 && m < 530 ? 101 : 100 }) }))
    r.update(500, 1, 100, 1, local, new THREE.Vector3(), new THREE.Vector3())
    const [under, road, position] = ['under', 'road', 'position'].map((n) => r.mesh.geometry.getAttribute(n)) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute]
    for (let i = 0; i < under.count; i++) {
      const m = -(position.getZ(i) + r.mesh.position.z)
      if (road.getY(i) < 0 || m < 500 || m > 550) expect(under.getX(i)).toBe(0)
      else if (road.getY(i) > 2.4 && m > 512 && m < 538) expect(under.getX(i)).toBeCloseTo(1, 3)
    }
  })

  it('has a pavement on the built-up side, with a gap where a street comes in', () => {
    const rows = laid(500, 1, { side: (m, s) => ({ town: s > 0 ? 1 : 0, joins: m > 520 && m < 530 }) })
    expect(rows.filter((p) => p.m > 540).every((p) => p.right === 1)).toBe(true)
    expect(rows.filter((p) => p.m > 522 && p.m < 528).every((p) => p.right === 0)).toBe(true)
  })
})
