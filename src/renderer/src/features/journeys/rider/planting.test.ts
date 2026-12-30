import { describe, expect, it } from 'vitest'
import { herdsAlong } from './animals'
import { plant, type Land, type Site } from './planting'
import { roughMix } from './ground'
import { railAt, sharpBends } from './roadside'
import { MAX_TREES, split, treesNearM } from './trees'
import { sow, wrapInto, FIELD_M } from './meadow'

/** A straight road north through flat land of one kind (x east, z south): `off` m to the right of it is x. */
const site = (land: Land | null, over: Partial<Site> = {}): Site => ({
  atM: 1_000,
  dir: 1,
  lengthM: 10_000,
  beside: (m, off) => ({ lon: off, lat: m, x: off, z: -m }),
  headingAt: () => 0,
  ground: () => 0,
  above: (y) => y + 500,
  land: () => land,
  built: () => false,
  offRoad: (x) => Math.abs(x),
  otherRoad: () => false,
  bridged: () => false,
  ...over,
})

describe('plant', () => {
  it('fills the woods, a crown clear of the road, and keeps herds and walls out of them', () => {
    const p = plant(site('wood'))
    expect(p.trees.length).toBeGreaterThan(1_500)
    expect(p.trees.length).toBeLessThanOrEqual(MAX_TREES)
    for (const t of p.trees) expect(Math.abs(t.x)).toBeGreaterThan(4)
    expect(p.grazers).toHaveLength(0)
    expect(p.roadside.wall.length + p.roadside.fence.length).toBe(0)
  })

  it('has herds, walls and a tree here and there in the fields', () => {
    const p = plant(site('grass'))
    expect(p.grazers.length).toBeGreaterThan(5)
    expect(p.roadside.wall.length + p.roadside.fence.length).toBeGreaterThan(50)
    expect(p.trees.length).toBeGreaterThan(20)
    expect(p.trees.length).toBeLessThan(400)
    for (const g of p.grazers) expect(Math.abs(g.x)).toBeGreaterThan(6)
  })

  it('is the same each time, and where two passes overlap', () => {
    expect(plant(site('wood'))).toEqual(plant(site('wood')))
    const later = plant(site('grass', { atM: 1_250 }))
    const wall = plant(site('grass')).roadside.wall.filter((w) => -w.z > 1_200 && -w.z < 1_600)
    expect(wall.length).toBeGreaterThan(0)
    for (const w of wall) expect(later.roadside.wall).toContainEqual(w)
  })

  it("puts bushes on land the map says nothing about, and trees and walls only where there are woods about", () => {
    const bare = plant(site('rough'))
    expect(bare.trees.length).toBeGreaterThan(20)
    for (const t of bare.trees) expect(t.heightM).toBeLessThan(4)
    expect(bare.roadside.wall.length + bare.roadside.fence.length).toBe(0)
    const near = plant(site('rough', { wooded: true }))
    expect(near.trees.some((t) => t.heightM > 4)).toBe(true)
    expect(near.roadside.wall.length + near.roadside.fence.length).toBeGreaterThan(0)
  })

  it('leaves towns, water, other roads and ground where nothing grows alone', () => {
    for (const s of [site('water'), site(null), site('wood', { built: () => true }), site('grass', { otherRoad: () => true }), site('rough', { built: () => true }), site('rough', { otherRoad: () => true })]) {
      const p = plant(s)
      expect(p.trees).toHaveLength(0)
      expect(p.grazers).toHaveLength(0)
      expect(p.roadside.wall).toHaveLength(0)
    }
  })

  it('counts what has no ground yet rather than planting it', () => {
    const p = plant(site('wood', { ground: () => null }))
    expect(p.trees).toHaveLength(0)
    expect(p.missing).toBeGreaterThan(100)
  })

  it('puts a steel rail where the ground falls away, facing the road', () => {
    // falling away to the right only
    const p = plant(site('grass', { ground: (lon) => (lon > 6 ? -5 : 0) }))
    expect(p.roadside.steel.length).toBeGreaterThan(100)
    for (const r of p.roadside.steel) {
      expect(r.x).toBeGreaterThan(0)
      // its face is +z, turned by its yaw: back toward the road, west
      expect(Math.sin(r.yaw)).toBeCloseTo(-1)
    }
  })

  it('has none of it on a bridge', () => {
    const { roadside } = plant(site('grass', { bridged: () => true }))
    expect(Object.values(roadside).every((l) => l.length === 0)).toBe(true)
  })
})

describe('sharpBends', () => {
  it('finds the hairpin, with its outside', () => {
    // north, then round to the left to the south within 30 m
    const heading = (m: number) => (m < 100 ? 0 : m > 130 ? 180 : (360 - (m - 100) * 6) % 360)
    const [bend, ...more] = sharpBends(heading, 0, 300)
    expect(more).toHaveLength(0)
    expect(bend!.atM).toBeGreaterThan(105)
    expect(bend!.atM).toBeLessThan(125)
    expect(bend!.outside).toBe(1)
  })

  it('leaves a gentle road alone', () => {
    expect(sharpBends((m) => m * 0.5, 0, 700)).toHaveLength(0)
  })
})

describe('the rest of the scenery', () => {
  it('only walls off the fields', () => {
    for (let m = 0; m < 3_000; m += 30) expect(railAt(m, 1, { land: 'wood', dropM: 0 })).toBeNull()
  })

  it('has each herd in the same place whichever stretch is asked for', () => {
    const all = herdsAlong(0, 5_000)
    expect(all.length).toBeGreaterThan(5)
    const some = herdsAlong(1_000, 2_000)
    for (const h of some) expect(all).toContainEqual(h)
  })

  it('draws every tree near or far, both only across the dissolve', () => {
    const trees = plant(site('wood')).trees
    const { near, far } = split(trees, 0, -1_000, treesNearM(2048))
    const both = near.filter((t) => far.includes(t))
    expect(near.length + far.length - both.length).toBe(trees.length)
    expect(near.length).toBeLessThan(trees.length / 3)
  })

  it('wraps the meadow into its square', () => {
    expect(wrapInto(-3, 0, 10)).toBe(7)
    expect(wrapInto(25, 10, 10)).toBe(15)
    const { spot } = sow({ count: 200, size: 1, drifts: true, colours: ['#ffffff'] }, 3)
    for (let i = 0; i < spot.length; i += 4) {
      expect(spot[i]).toBeGreaterThanOrEqual(0)
      expect(spot[i]).toBeLessThanOrEqual(FIELD_M)
    }
    const wide = sow({ count: 400, size: 1, wide: true, colours: ['#ffffff'] }, 3).spot
    expect(Math.max(...wide.filter((_, i) => i % 4 === 0))).toBeGreaterThan(FIELD_M * 2)
  })

  it('makes rough ground grassy low down and stony high up', () => {
    expect(roughMix(800).grass).toBeGreaterThan(roughMix(800).rock)
    expect(roughMix(2_800).rock).toBeGreaterThan(roughMix(2_800).grass)
  })
})
