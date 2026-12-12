import { describe, expect, it } from 'vitest'
import { haversineM } from '../routes/geo'
import type { RoutePoint } from '../routes/model'
import { buildRoute } from '../routes/route'
import { courseFromRoute } from './course'
import type { TileLayer } from './mvt'
import {
  applyPrep,
  courseTiles,
  emptyCourseMap,
  finishPrep,
  planPrep,
  prepNotes,
  readCourseTile,
  terrainPositions,
  terrainSampler,
  terrainTiles,
  PLACE_ZOOM,
  PREP_VERSION,
  ROAD_ZOOM,
  TERRAIN_ZOOM,
  type CourseMap,
  type LonLat,
  type MapPlace,
  type RoutePrep,
  type TerrainSampler,
} from './prep'

// a road due east along 45° N from 7° E, a point every 10 m
const LAT = 45
const LON0 = 7
// as haversineM measures it, so a point every 10 m here is 10 m along the route
const M_PER_DEG = (Math.PI * 6371008.8) / 180
const MX = M_PER_DEG * Math.cos((LAT * Math.PI) / 180)
const lonAt = (m: number) => LON0 + m / MX
const pos = (m: number, offM = 0): LonLat => [lonAt(m), LAT + offM / M_PER_DEG]

function road(lengthM: number, ele: (m: number) => number | null, stepM = 10): RoutePoint[] {
  const out: RoutePoint[] = []
  for (let m = 0; m <= lengthM; m += stepM) {
    const [lon, lat] = pos(m)
    const prev = out[out.length - 1]
    out.push({ lat, lon, ele: ele(m), distM: prev ? prev.distM + haversineM(prev.lat, prev.lon, lat, lon) : 0 })
  }
  return out
}

/** A map line along the road from `a` to `b` m, `offM` north of it. */
const along = (a: number, b: number, offM = 0): LonLat[] => [pos(a, offM), pos((a + b) / 2, offM), pos(b, offM)]

const flatGround: TerrainSampler = () => 100
/** Ground at 100 m, with a river 80 m deep... at 80 m, between `a` and `b` along the road. */
const valley =
  (a: number, b: number, bottom = 80): TerrainSampler =>
  (lon) => {
    const m = (lon - LON0) * MX
    return m > a + 20 && m < b - 20 ? bottom : 100
  }

const map = (over: Partial<CourseMap>): CourseMap => ({ ...emptyCourseMap(), ...over })
/** A file's heights that don't dip anywhere (all the same would be no heights at all). */
const gently = (m: number) => 100 + m / 1000

describe('bridges', () => {
  // a 300 m bridge from 1000 m to 1300 m; the file's heights (a terrain model's) dip 20 m to the water under it
  const dipping = road(3000, (m) => (m > 1020 && m < 1280 ? 80 : 100))
  const bridge = { coords: along(1000, 1300), cls: 'primary' }

  it('finds the stretch on a bridge and lays the dip straight across it', () => {
    const plan = planPrep(dipping, map({ bridges: [bridge], roads: [{ coords: along(0, 3000), name: 'Route du Lac', cls: 'primary' }] }))
    expect(plan.bridges).toHaveLength(1)
    // as bridges.mjs has it: on the bridge from within 10 m of its ends
    expect(plan.bridges[0]!.fromM).toBe(992.5)
    expect(plan.bridges[0]!.toM).toBe(1307.5)
    const prep = finishPrep(plan, valley(1000, 1300), 123)
    expect(prep.v).toBe(PREP_VERSION)
    expect(prep.at).toBe(123)
    expect(prep.bridges).toEqual([{ fromM: plan.bridges[0]!.fromM, toM: plan.bridges[0]!.toM, name: 'Route du Lac' }])
    expect(prep.heights).toHaveLength(1)
    // from 40 m short of the bridge to 40 m past it: the reach a terrain model smears the dip up the approaches
    expect(prep.heights[0]).toMatchObject({ why: 'bridge', atM: [952.5, 992.5, 1307.5, 1347.5], ele: [100, 100, 100, 100], changeM: 20 })
    // the trainer no longer feels the dip
    const before = buildRoute(dipping, { name: 'x', source: 'gpx' })
    const after = buildRoute(applyPrep(dipping, prep), { name: 'x', source: 'gpx' })
    expect(Math.min(...before.profile.map((p) => p.ele))).toBeLessThan(85)
    expect(Math.min(...after.profile.map((p) => p.ele))).toBeCloseTo(100, 5)
    expect(after.elevationGainM).toBe(0)
    expect(after.distanceM).toBeCloseTo(before.distanceM, 6)
  })

  it('takes the name of a road of its own class, not a path beside it', () => {
    const plan = planPrep(
      dipping,
      map({
        bridges: [bridge],
        roads: [
          { coords: along(900, 1400, 4), name: 'Lakeside Trail', cls: 'path' },
          { coords: along(0, 3000, 8), name: 'Route du Lac', cls: 'primary' },
        ],
      }),
    )
    expect(plan.bridges[0]!.name).toBe('Route du Lac')
  })

  it('ignores a bridge the road passes under, and one 30 m beside it', () => {
    const across = { coords: [pos(1150, -200), pos(1150, 200)], cls: 'primary' }
    const beside = { coords: along(1000, 1300, 30), cls: 'primary' }
    expect(planPrep(dipping, map({ bridges: [across, beside] })).bridges).toEqual([])
  })

  it('keeps a bridge whose file heights stay level when the terrain drops away under it, and changes no heights', () => {
    const level = road(3000, gently)
    const prep = finishPrep(planPrep(level, map({ bridges: [bridge] })), valley(1000, 1300), 0)
    expect(prep.bridges).toHaveLength(1)
    expect(prep.heights).toEqual([])
  })

  it('drops a bridge over nothing much (a stream, a road): no deck to build', () => {
    const level = road(3000, gently)
    const prep = finishPrep(planPrep(level, map({ bridges: [bridge] })), valley(1000, 1300, 98), 0)
    expect(prep.bridges).toEqual([])
    expect(prep.heights).toEqual([])
  })

  it('makes nothing of a broken map line (far across the world, or not numbers), and quickly', () => {
    const start = performance.now()
    const broken = [
      { coords: [pos(1000), [lonAt(1000) + 90, LAT + 40] as LonLat], cls: 'primary' },
      { coords: [pos(1000), [Number.NaN, LAT] as LonLat], cls: 'primary' },
      { coords: [[Number.POSITIVE_INFINITY, 0] as LonLat, pos(1300)], cls: 'primary' },
    ]
    expect(planPrep(dipping, map({ bridges: broken, roads: broken.map((b) => ({ ...b, name: 'X' })) })).bridges).toEqual([])
    expect(performance.now() - start).toBeLessThan(2000)
  })

  it('joins short breaks (an expansion joint, a node off the line)', () => {
    const pieces = [{ coords: along(1000, 1140), cls: 'minor' }, { coords: along(1165, 1300), cls: 'minor' }]
    const plan = planPrep(dipping, map({ bridges: pieces }))
    expect(plan.bridges).toHaveLength(1)
    expect(plan.bridges[0]!.toM - plan.bridges[0]!.fromM).toBeGreaterThan(290)
  })

  it('lays a bridge the route starts on level at its far end', () => {
    const start = road(3000, (m) => (m < 280 ? 70 : 100))
    const prep = finishPrep(planPrep(start, map({ bridges: [{ coords: along(0, 300), cls: 'primary' }] })), flatGround, 0)
    expect(prep.heights[0]).toMatchObject({ why: 'bridge', ele: [100, 100, 100] })
    expect(prep.heights[0]!.atM![0]).toBe(0)
  })

  it('leaves a steady climb or descent over a bridge alone: the line from end to end is the road', () => {
    for (const grade of [0.06, 0.11, -0.11, -0.14]) {
      const steady = road(2000, (m) => 500 + grade * m)
      const prep = finishPrep(planPrep(steady, map({ bridges: [{ coords: along(1000, 1060), cls: 'minor' }] })), () => 400, 0)
      expect(prep.heights).toEqual([])
      expect(prep.bridges).toEqual([])
    }
  })

  it('leaves a road that comes down to a river and climbs out again alone (a barometer has it right)', () => {
    // down at 8 % to the bridge, level across it, up at 8 % the other side
    const shape = (m: number) => (m < 1000 ? 200 - 0.08 * (1000 - m) : m < 1100 ? 200 : 200 + 0.08 * (m - 1100))
    const valley = road(3000, shape)
    // the terrain has the river 10 m down under the bridge
    const river: TerrainSampler = (lon) => {
      const m = (lon - LON0) * MX
      return shape(m) - (m > 1020 && m < 1080 ? 10 : 0)
    }
    const prep = finishPrep(planPrep(valley, map({ bridges: [{ coords: along(1000, 1100), cls: 'primary' }] })), river, 0)
    expect(prep.heights).toEqual([])
    // the ground drops away under it, though: the 3D view builds it
    expect(prep.bridges).toHaveLength(1)
  })

  describe('where the road bends at the bridge', () => {
    // a level 60 m bridge from 1000 m to 1060 m (the stretch on it is 992.5 to 1067.5)
    const short = { coords: along(1000, 1060), cls: 'minor' }
    /** Up at 12 % to `flat` m before the bridge, then level; with `both`, down at 12 % from `flat` m past it (an overpass). */
    const levelledOff = (flat: number, both: boolean) => (m: number) => 100 + 0.12 * Math.max(0, Math.min(m, 1000 - flat) - 500) - (both ? 0.12 * Math.max(0, m - (1060 + flat)) : 0)
    /** The ground under the road, with a river 10 m down under the bridge. */
    const river =
      (shape: (m: number) => number): TerrainSampler =>
      (lon) => {
        const m = (lon - LON0) * MX
        return shape(m) - (m > 1010 && m < 1050 ? 10 : 0)
      }
    /** How far a terrain model's heights dip, m: `depth` all the way under the bridge, easing out over `smear` m up each approach. */
    const dip = (depth: number, smear: number) => (m: number) =>
      depth * (m >= 1000 && m <= 1060 ? 1 : m < 1000 ? Math.max(0, 1 - (1000 - m) / smear) : Math.max(0, 1 - (m - 1060) / smear))

    it('leaves a level bridge alone where a steep climb levelled off 50 to 80 m before it: no hump carried onto the deck', () => {
      // the 60 m of road the trend is fitted to, past the 40 m reach, still has the climb in it
      for (const flat of [50, 60, 70, 80])
        for (const both of [false, true]) {
          const shape = levelledOff(flat, both)
          const pts = road(2000, shape, 5)
          const prep = finishPrep(planPrep(pts, map({ bridges: [short] })), river(shape), 0)
          expect(prep.heights).toEqual([])
          // the ground drops away under it, so the 3D view still builds it
          expect(prep.bridges).toHaveLength(1)
          // the deck rides at the file's own grade (it was +4.5 % then −4.5 % across it at 50 m)
          const onDeck = (points: RoutePoint[]) => buildRoute(points, { name: 'x', source: 'gpx' }).profile.filter((p) => p.distM > 990 && p.distM < 1070).map((p) => p.gradePct)
          const before = onDeck(pts)
          expect(before.length).toBeGreaterThan(3)
          expect(onDeck(applyPrep(pts, prep))).toEqual(before)
          for (const g of before) expect(Math.abs(g)).toBeLessThan(1)
        }
    })

    it('lays a terrain model’s dip there level too, within a metre of the road', () => {
      for (const flat of [50, 80]) {
        const shape = levelledOff(flat, true)
        const under = dip(15, 20)
        const dem = road(2000, (m) => shape(m) - under(m), 5)
        const prep = finishPrep(planPrep(dem, map({ bridges: [short] })), river(shape), 0)
        expect(prep.heights).toMatchObject([{ why: 'bridge' }])
        // the hump was 4.9 m at 50 m
        for (const p of applyPrep(dem, prep)) if (p.distM > 940 && p.distM < 1120) expect(Math.abs(p.ele! - shape(p.distM))).toBeLessThanOrEqual(1.05)
      }
    })

    it('still carries a steady climb or descent over a terrain model’s shallow dip smeared far up its approaches', () => {
      // 6 m down, eased over 35 m: the file is nearly level for the last 40 m before the bridge, but the deck goes on at the road's grade
      for (const grade of [0.11, 0.14, -0.14]) {
        const steady = (m: number) => 500 + grade * m
        const under = dip(6, 35)
        const dem = road(2000, (m) => steady(m) - under(m), 5)
        const prep = finishPrep(planPrep(dem, map({ bridges: [short] })), () => 400, 0)
        expect(prep.heights).toMatchObject([{ why: 'bridge' }])
        for (const p of applyPrep(dem, prep)) if (p.distM > 940 && p.distM < 1120) expect(Math.abs(p.ele! - steady(p.distM))).toBeLessThan(0.3)
      }
    })
  })

  it('lays the whole dip a terrain model smears past the ends, with no notch before the deck', () => {
    // the water at 80 m reaches 35 m up each approach
    const smeared = road(3000, (m) => (m > 965 && m < 1335 ? 80 : 100))
    const prep = finishPrep(planPrep(smeared, map({ bridges: [bridge] })), valley(1000, 1300), 0)
    const fixed = applyPrep(smeared, prep)
    const around = fixed.filter((p) => p.distM > 900 && p.distM < 1400).map((p) => p.ele!)
    expect(Math.min(...around)).toBeGreaterThan(99.5)
  })
})

describe('water with no bridge on the map', () => {
  const lake = (a: number, b: number): LonLat[][] => [[pos(a, -300), pos(b, -300), pos(b, 300), pos(a, 300), pos(a, -300)]]

  it('lays the dip straight and builds a bridge there', () => {
    const dipping = road(3000, (m) => (m > 1020 && m < 1280 ? 80 : 100))
    const prep = finishPrep(planPrep(dipping, map({ water: [lake(1000, 1300)] })), flatGround, 0)
    expect(prep.heights).toMatchObject([{ why: 'water', ele: [100, 100, 100, 100], changeM: 20 }])
    expect(prep.bridges).toHaveLength(1)
    expect(prep.bridges[0]!.name).toBeUndefined()
  })

  it('leaves a ferry crossing alone, and water the file does not dip over', () => {
    const ferry = road(6000, (m) => (m > 1020 && m < 4480 ? 0 : 10))
    expect(finishPrep(planPrep(ferry, map({ water: [lake(1000, 4500)] })), flatGround, 0)).toMatchObject({ bridges: [], heights: [] })
    const level = road(3000, gently)
    expect(finishPrep(planPrep(level, map({ water: [lake(1000, 1300)] })), flatGround, 0)).toMatchObject({ bridges: [], heights: [] })
  })

  it('leaves a lakeshore road alone where it runs a few metres inside the water on a steep descent', () => {
    // 11 % down the shore, 3 m inside the lake for 80 m
    const shore = road(2000, (m) => 300 - 0.11 * m)
    const lake: LonLat[][] = [[pos(960, -300), pos(1040, -300), pos(1040, 3), pos(960, 3), pos(960, -300)]]
    const plan = planPrep(shore, map({ water: [lake] }))
    expect(plan.water).toHaveLength(1)
    expect(finishPrep(plan, flatGround, 0)).toMatchObject({ bridges: [], heights: [] })
  })

  it('leaves water under a bridge on the map to the bridge', () => {
    const dipping = road(3000, (m) => (m > 1020 && m < 1280 ? 80 : 100))
    const plan = planPrep(dipping, map({ bridges: [{ coords: along(1000, 1300), cls: 'primary' }], water: [lake(1010, 1290)] }))
    expect(plan.water).toEqual([])
  })
})

describe('missing heights', () => {
  const terrain: TerrainSampler = (lon) => 200 + (lon - LON0) * MX * 0.02 // a steady 2 % climb from 200 m

  it('reads a file far too long for Math.max(...points)', () => {
    const long = Array.from({ length: 200_000 }, (_, i) => ({ lat: LAT, lon: lonAt(i * 0.5), ele: 100 + (i % 7), distM: i * 0.5 }))
    expect(planPrep(long, emptyCourseMap()).missing).toEqual([])
  })

  it('takes all of them from the terrain when the file has none, or has them all the same', () => {
    for (const ele of [() => null, () => 0]) {
      const pts = road(2000, ele)
      const prep = finishPrep(planPrep(pts, emptyCourseMap()), terrain, 0)
      expect(prep.heights).toHaveLength(1)
      expect(prep.heights[0]).toMatchObject({ why: 'missing', whole: true, fromM: 0 })
      const route = buildRoute(applyPrep(pts, prep), { name: 'x', source: 'gpx' })
      expect(route.profile[0]!.ele).toBeCloseTo(200, 0)
      expect(route.elevationGainM).toBeCloseTo(40, -1)
      expect(prepNotes(prep).changed).toEqual(['The file had no heights, so they all come from the terrain map.'])
    }
  })

  it('fills a long stretch without, met to the file at both ends, and leaves short gaps to the straight line', () => {
    // the file reads 50 m higher than the terrain (another datum)
    const pts = road(3000, (m) => (m > 1000 && m < 1500 ? null : m > 2000 && m < 2100 ? null : 250 + m * 0.02))
    const plan = planPrep(pts, emptyCourseMap())
    expect(plan.missing).toEqual([{ fromM: expect.closeTo(1000, 0), toM: expect.closeTo(1500, 0), all: false }])
    const prep = finishPrep(plan, terrain, 0)
    const fixed = applyPrep(pts, prep)
    const at = (m: number) => fixed.find((p) => Math.abs(p.distM - m) < 1)!.ele!
    expect(at(1000)).toBeCloseTo(270, 0)
    expect(at(1250)).toBeCloseTo(275, 0)
    expect(at(1500)).toBeCloseTo(280, 0)
    expect(prepNotes(prep).changed).toEqual(['500 m without heights in the file filled in from the terrain map.'])
  })

  it('takes the wobble out of the terrain beside the road', () => {
    const bumpy: TerrainSampler = (lon) => {
      const m = (lon - LON0) * MX
      return 100 + (Math.round(m / 20) % 2 === 0 ? 6 : -6)
    }
    const prep = finishPrep(planPrep(road(2000, () => null), emptyCourseMap()), bumpy, 0)
    const inner = prep.heights[0]!.ele.slice(5, -5)
    expect(Math.max(...inner) - Math.min(...inner)).toBeLessThan(3)
  })

  it('throws when the terrain it needs is not there, so the route stays as it is for now', () => {
    expect(() => finishPrep(planPrep(road(2000, () => null), emptyCourseMap()), () => null, 0)).toThrow(/terrain/)
  })
})

describe('towns', () => {
  const place = (m: number, offM: number, name: string, cls: MapPlace['cls'] = 'village', rank = 12): MapPlace => {
    const [lon, lat] = pos(m, offM)
    return { lon, lat, name, cls, rank }
  }
  const pts = road(30_000, () => 100, 50)

  it('names the places the route passes, where it comes nearest, and the ones it starts and finishes at', () => {
    const plan = planPrep(pts, map({ places: [place(0, 300, 'Startville'), place(8000, 500, 'Midburg'), place(15_000, 2500, 'Bigtown', 'town'), place(20_000, 1500, 'Farhamlet', 'hamlet'), place(30_000, -200, 'Endham')] }))
    const prep = finishPrep(plan, flatGround, 0)
    expect(prep.towns).toEqual([{ atM: 8000, name: 'Midburg' }])
    expect(prep.start).toBe('Startville')
    expect(prep.end).toBe('Endham')
  })

  it('keeps the bigger place when two are close together', () => {
    const plan = planPrep(pts, map({ places: [place(10_000, 200, 'Littleton', 'hamlet', 14), place(10_500, 900, 'Bigton', 'town', 10)] }))
    expect(finishPrep(plan, flatGround, 0).towns).toEqual([{ atM: 10_500, name: 'Bigton' }])
  })

  it('passes a town twice on a course that goes by it twice', () => {
    // out 10 km and back
    const out = road(10_000, () => 100, 50)
    const back = out.slice(0, -1).reverse().map((p, i) => ({ ...p, distM: 10_000 + (i + 1) * 50 }))
    const plan = planPrep([...out, ...back], map({ places: [place(4000, 200, 'Twiceford')] }))
    expect(finishPrep(plan, flatGround, 0).towns).toEqual([
      { atM: 4000, name: 'Twiceford' },
      { atM: 16_000, name: 'Twiceford' },
    ])
  })
})

describe('applyPrep', () => {
  it('adds the patch samples between sparse points, on the line, with times between theirs', () => {
    const sparse: RoutePoint[] = road(1000, () => 100, 500).map((p, i) => ({ ...p, t: 1000 * i }))
    const prep: Pick<RoutePrep, 'heights'> = { heights: [{ why: 'missing', fromM: 0, stepM: 250, ele: [100, 110, 120, 130, 140], changeM: 40 }] }
    const out = applyPrep(sparse, prep)
    expect(out.map((p) => Math.round(p.distM))).toEqual([0, 250, 500, 750, 1000])
    ;[100, 110, 120, 130, 140].forEach((ele, i) => expect(out[i]!.ele).toBeCloseTo(ele, 6))
    expect(out[1]!.t).toBeCloseTo(500, 6)
    expect(out[1]!.lat).toBeCloseTo(LAT, 9)
    // the file's own points are untouched
    expect(sparse.map((p) => p.ele)).toEqual([100, 100, 100])
  })

  it('lays a patch at the positions it lists, straight between them', () => {
    const pts = road(1000, () => 100, 100)
    const out = applyPrep(pts, { heights: [{ why: 'bridge', fromM: 250, stepM: 0, atM: [250, 300, 700, 750], ele: [100, 120, 120, 100], changeM: 20 }] })
    const at = (m: number) => out.find((p) => Math.abs(p.distM - m) < 0.6)!.ele!
    expect(at(250)).toBeCloseTo(100, 6)
    expect(at(300)).toBeCloseTo(120, 6)
    expect(at(500)).toBeCloseTo(120, 6)
    expect(at(750)).toBeCloseTo(100, 6)
    expect(at(900)).toBe(100)
  })

  it('ignores a patch that makes no sense rather than bending the route', () => {
    const pts = road(500, () => 100)
    for (const bad of [
      { why: 'bridge' as const, fromM: 0, stepM: 0, atM: [300, 200], ele: [1, 2], changeM: 0 },
      { why: 'bridge' as const, fromM: 0, stepM: 0, atM: [100, 200, 300], ele: [1, 2], changeM: 0 },
      { why: 'missing' as const, fromM: 0, stepM: 0, ele: [1, 2], changeM: 0 },
      { why: 'missing' as const, fromM: 0, stepM: 10, ele: [1, Number.NaN], changeM: 0 },
    ])
      expect(applyPrep(pts, { heights: [bad] })).toEqual(pts)
  })

  it('changes nothing without a prep', () => {
    const pts = road(500, () => 100)
    expect(applyPrep(pts, undefined)).toEqual(pts)
  })
})

describe('the course', () => {
  it('builds an imported route with the prep: its bridges, its towns, its start and finish', () => {
    const route = buildRoute(road(30_000, () => 100, 50), { id: 'gpx-1', name: 'Lake loop', source: 'gpx' })
    const prep: RoutePrep = { v: 1, at: 0, bridges: [{ fromM: 1000, toM: 1300, name: 'Route du Lac' }], towns: [{ atM: 8000, name: 'Midburg' }], start: 'Startville', end: 'Endham', heights: [] }
    const c = courseFromRoute(route, prep)
    expect(c.bridges).toEqual([{ fromM: 1000, toM: 1300, name: 'Route du Lac' }])
    expect(c.start).toBe('Startville')
    expect(c.end).toBe('Endham')
    expect(c.milestones.map((m) => [m.name, m.kind])).toEqual([
      ['Midburg', 'place'],
      ['Halfway', 'halfway'],
      ['Endham', 'finish'],
    ])
    expect(courseFromRoute(route).bridges).toEqual([])
    expect(courseFromRoute(route).end).toBe('the finish')
  })
})

describe('reading the map', () => {
  const layer = (name: string, features: TileLayer['features']): [string, TileLayer] => [name, { name, extent: 4096, features }]

  it('takes road bridges, named roads and water from a road tile, and leaves railways, ferries and pools', () => {
    const into = emptyCourseMap()
    const line = [[[0, 0], [4096, 4096]]] as [number, number][][]
    const ring = [[[0, 0], [100, 0], [100, 100], [0, 0]]] as [number, number][][]
    readCourseTile(
      { z: ROAD_ZOOM, x: 8508, y: 5913 },
      new Map([
        layer('transportation', [
          { type: 'line', props: { class: 'primary', brunnel: 'bridge' }, geometry: line },
          { type: 'line', props: { class: 'rail', brunnel: 'bridge' }, geometry: line },
          { type: 'line', props: { class: 'ferry', brunnel: 'bridge' }, geometry: line },
          { type: 'line', props: { class: 'primary' }, geometry: line },
        ]),
        layer('transportation_name', [{ type: 'line', props: { class: 'primary', name: 'Pont du Lac', 'name:en': 'Lake Bridge' }, geometry: line }]),
        layer('water', [
          { type: 'polygon', props: { class: 'lake' }, geometry: ring },
          { type: 'polygon', props: { class: 'swimming_pool' }, geometry: ring },
        ]),
        layer('place', [{ type: 'point', props: { class: 'town', name: 'Ignored' }, geometry: [[[1, 1]]] }]),
      ]),
      into,
    )
    expect(into.bridges).toHaveLength(1)
    expect(into.bridges[0]!.cls).toBe('primary')
    expect(into.bridges[0]!.coords[0]![0]).toBeCloseTo(6.94, 1)
    expect(into.roads.map((r) => r.name)).toEqual(['Lake Bridge'])
    expect(into.water).toHaveLength(1)
    expect(into.places).toEqual([])
  })

  it('takes villages and bigger places from a place tile, once each', () => {
    const into = emptyCourseMap()
    const places = new Map([
      layer('place', [
        { type: 'point', props: { class: 'village', name: 'Keene', rank: 11 }, geometry: [[[2048, 2048]]] },
        { type: 'point', props: { class: 'suburb', name: 'Downtown' }, geometry: [[[100, 100]]] },
        { type: 'point', props: { class: 'country', name: 'France' }, geometry: [[[100, 100]]] },
      ]),
    ])
    readCourseTile({ z: PLACE_ZOOM, x: 2126, y: 1478 }, places, into)
    readCourseTile({ z: PLACE_ZOOM, x: 2126, y: 1478 }, places, into)
    expect(into.places).toMatchObject([{ name: 'Keene', cls: 'village', rank: 11 }])
  })

  it('lists the tiles along the line, the place tiles around it, and the terrain it needs', () => {
    const pts = road(3000, (m) => (m > 1020 && m < 1280 ? 80 : 100))
    const keys = courseTiles(pts)
    expect(keys.filter((k) => k.z === ROAD_ZOOM).length).toBeGreaterThanOrEqual(2)
    expect(keys.filter((k) => k.z === PLACE_ZOOM).length).toBeGreaterThanOrEqual(1)
    const plan = planPrep(pts, map({ bridges: [{ coords: along(1000, 1300), cls: 'primary' }] }))
    const where = terrainPositions(plan)
    // the bridge, its reach either side, and the road beyond the reach its trend is fitted to
    expect(Math.min(...where.map(([lon]) => (lon - LON0) * MX))).toBeCloseTo(plan.bridges[0]!.fromM - 40 - 60, 3)
    expect(terrainTiles(where).every((k) => k.z === TERRAIN_ZOOM)).toBe(true)
    expect(terrainPositions(planPrep(road(3000, gently), emptyCourseMap()))).toEqual([])
  })

  it('reads terrain heights between pixel centres', () => {
    const size = 4
    const heights = Float32Array.from({ length: size * size }, (_, n) => n % size) // rising west to east, a metre a pixel
    const sample = terrainSampler(TERRAIN_ZOOM, () => ({ size, heights }))
    const z = TERRAIN_ZOOM
    const lonOf = (fx: number) => ((Math.floor(((LON0 + 180) / 360) * 2 ** z) + fx) / 2 ** z) * 360 - 180
    expect(sample(lonOf(0.5), LAT)).toBeCloseTo(1.5, 1)
    expect(sample(lonOf(0.01), LAT)).toBeCloseTo(0, 5)
    expect(terrainSampler(z, () => undefined)(LON0, LAT)).toBeNull()
  })
})

describe('prepNotes', () => {
  it('says what changed and what was found', () => {
    const prep: RoutePrep = {
      v: 1,
      at: 0,
      bridges: [{ fromM: 0, toM: 1 }, { fromM: 5, toM: 9 }],
      towns: [{ atM: 1, name: 'A' }],
      heights: [
        { why: 'bridge', fromM: 0, stepM: 1, ele: [1, 1], changeM: 12.4 },
        { why: 'bridge', fromM: 0, stepM: 1, ele: [1, 1], changeM: 6 },
        { why: 'water', fromM: 0, stepM: 1, ele: [1, 1], changeM: 7 },
      ],
    }
    expect(prepNotes(prep)).toEqual({
      changed: [
        "Laid straight across 2 bridges, where the file dipped toward what's under it (up to 12 m).",
        'Laid straight across 1 water crossing the map has no bridge for (the file dipped up to 7 m).',
      ],
      found: 'From the map: 2 bridges and 1 place along the way.',
    })
    expect(prepNotes(prep, 'imperial').changed[0]).toBe("Laid straight across 2 bridges, where the file dipped toward what's under it (up to 41 ft).")
    expect(prepNotes({ v: 1, at: 0, bridges: [], towns: [], heights: [] })).toEqual({ changed: [], found: 'The map has no bridges or places along it.' })
  })
})
