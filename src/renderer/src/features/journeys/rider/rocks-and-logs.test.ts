import { describe, expect, it } from 'vitest'
import { TURF, type Country } from './country'
import { PLANTS } from './meadow'
import { plant, type Land, type Site } from './planting'
import { CYPRESS, PALM } from './trees'

/** A straight road north through flat land of one kind in one country, somewhere on the globe (`lon`, `lat`) for what asks. */
const site = (land: Land, country: Country, over: Partial<Site> = {}): Site => ({
  atM: 1_000,
  dir: 1,
  lengthM: 10_000,
  beside: (m, off) => ({ lon: -115.4 + off * 1e-6, lat: 36.1 + m * 1e-6, x: off, z: -m }),
  headingAt: () => 0,
  ground: () => 0,
  above: (y) => y + 900,
  land: () => land,
  built: () => false,
  offRoad: (x) => Math.abs(x),
  otherRoad: () => false,
  bridged: () => false,
  country: () => country,
  farmed: () => false,
  ...over,
})

describe('what lies about', () => {
  it('has fallen trunks and stumps in the woods, and nowhere else', () => {
    const woods = plant(site('wood', 'temperate')).roadside
    expect(woods.log.length).toBeGreaterThan(0)
    expect(woods.stump.length).toBeGreaterThan(0)
    const field = plant(site('grass', 'temperate')).roadside
    expect(field.log.length + field.stump.length).toBe(0)
  })

  it('has bales only on farmland, and none high up', () => {
    const farmed = { farmed: () => true }
    const bales = (over: Partial<Site>) => [1_000, 2_000, 3_000].reduce((n, atM) => n + plant(site('grass', 'temperate', { atM, ...over })).roadside.bale.length, 0)
    expect(bales(farmed)).toBeGreaterThan(0)
    expect(bales({})).toBe(0)
    expect(bales({ ...farmed, above: (y) => y + 1_500 })).toBe(0)
  })

  it('has Joshua trees in the Mojave alone', () => {
    expect(plant(site('rough', 'desert')).roadside.joshua.length).toBeGreaterThan(0)
    const beside: Site['beside'] = (m, off) => ({ lon: -106 + off * 1e-6, lat: 35 + m * 1e-6, x: off, z: -m })
    expect(plant(site('rough', 'desert', { beside })).roadside.joshua).toHaveLength(0)
  })

  it('keeps all of it off the road, out of towns and off steep ground, and the same each time', () => {
    const rocky = plant(site('rock', 'alpine')).roadside
    expect(rocky.boulder.length).toBeGreaterThan(20)
    for (const b of rocky.boulder) expect(Math.abs(b.x)).toBeGreaterThan(4 + (b.size ?? 0))
    expect(plant(site('rock', 'alpine')).roadside.boulder).toEqual(rocky.boulder)
    expect(plant(site('rock', 'alpine', { built: () => true })).roadside.boulder).toHaveLength(0)
    // a street with houses along one side, and gaps between them
    const street = plant(site('rock', 'alpine', { town: (_m, side) => (side > 0 ? 0.25 : 0) })).roadside.boulder
    expect(street.some((b) => b.x < 0)).toBe(true)
    for (const b of street) if (b.x > 0) expect(b.x).toBeGreaterThan(40)
    expect(plant(site('rock', 'alpine', { ground: (lon) => lon * 1e6 * 2 })).roadside.boulder).toHaveLength(0)
  })
})

describe('a boulder by another road', () => {
  it('keeps its whole width off it', () => {
    // a path 3 m wide alongside, 24 m off
    const boulders = [1_000, 2_000, 3_000, 4_000].flatMap((atM) => plant(site('rock', 'alpine', { atM, otherRoad: (x) => Math.abs(x - 24) < 1.5 })).roadside.boulder)
    expect(boulders.some((b) => (b.size ?? 0) > 1)).toBe(true)
    for (const b of boulders) expect(Math.abs(b.x - 24)).toBeGreaterThan((b.size ?? 0) * 1.1 + 1.5)
  })
})

describe('what grows where', () => {
  it('has palms in the tropics and cypresses in the south, and neither in the north', () => {
    const kinds = (c: Country) => new Set(plant(site('wood', c)).trees.map((t) => t.kind))
    expect(kinds('tropical').has(PALM)).toBe(true)
    expect(new Set(['wood', 'grass'].flatMap((l) => plant(site(l as Land, 'mediterranean')).trees.map((t) => t.kind))).has(CYPRESS)).toBe(true)
    for (const k of [PALM, CYPRESS]) expect(kinds('heath').has(k)).toBe(false)
  })

  it('has plants of its own in every country, and grass, wood and rock never empty in any', () => {
    for (const country of Object.keys(TURF) as Country[]) {
      const here = PLANTS.filter((p) => !p.in || p.in.includes(country))
      expect(here.some((p) => p.in)).toBe(true)
      for (const land of ['grass', 'rock', 'wood'] as const) expect(here.some((p) => p.on[land] > 0)).toBe(true)
    }
  })
})
