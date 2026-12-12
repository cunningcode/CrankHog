// Course prep: what a route the rider saved (an imported GPX or TCX, a crew
// race's course) needs from the map to ride and look like a shipped journey,
// worked out once and kept with the route.
//
//   bridges  The base map's vector tiles mark where a road is a bridge
//            (OpenMapTiles' `transportation` layer, `brunnel`). Where the
//            route runs on one, by the rule scripts/journeys/bridges.mjs uses
//            for the shipped journeys, and the ground drops away under it, it
//            is kept, so the 3D view builds the deck over the water or the
//            valley. A file whose heights come from a terrain model dips to
//            the water at every bridge; where it dips 4 m or more under the
//            line between the bridge's ends, its heights are laid straight
//            across, so the trainer doesn't feel a fake valley.
//   water    The same, where the route crosses the map's water and the file
//            dips there but the map has no bridge (the line a few metres off
//            the bridge, or a bridge not on the map yet): laid straight, and
//            built as a bridge.
//   heights  Where the file has no heights (none at all, all the same, or a
//            stretch without), they come from the terrain tiles the 3D view
//            uses, met to the file's own at either end.
//   towns    Milestones named from the map's place labels near the line, as
//            the shipped journeys have their towns; the start and the finish
//            are named after a place right there.
//
// Pure: the renderer fetches the tiles (routes/course-prep.ts) and hands them in.
// The route's points stay as the file had them (its id is a hash of them); the
// prep says what to change, and applyPrep changes it whenever the route is built.
import { haversineM, lerpLon } from '../routes/geo'
import type { RoutePoint } from '../routes/model'
import { formatElevation, formatSpan, type UnitSystem } from '../units'
import type { Bridge, Milestone } from './course'
import { tileAt, tileToLonLat, type TileLayer, type TileValue } from './mvt'

/**
 * Bump when the prep is worked out differently: routes prepared before it are prepared again. An app keeps a prep
 * from a newer version as it is (`v >= PREP_VERSION`), or an older and a newer device would take turns preparing a
 * synced route every sync; so a newer prep must stay readable by older apps: add fields, never change one's meaning.
 */
export const PREP_VERSION = 2

/** The zoom the roads, bridges and water are read at (the vector tiles' most detailed: nothing simplified away). */
export const ROAD_ZOOM = 14
/** The zoom the place names are read at: one tile covers ~10 km, and villages and hamlets are already in it. */
export const PLACE_ZOOM = 12
/** The terrain tiles' zoom: ~19 m a pixel, finer than the 30 m data under most of it. */
export const TERRAIN_ZOOM = 13

export type LonLat = readonly [number, number]

export interface MapLine {
  coords: LonLat[]
  name?: string
  /** OpenMapTiles' road class (primary, minor, path…): a bridge takes the name of a road of its own class. */
  cls?: string
}

export type PlaceClass = 'city' | 'town' | 'village' | 'hamlet'

export interface MapPlace {
  lon: number
  lat: number
  name: string
  cls: PlaceClass
  /** OpenMapTiles' rank: lower is more important. */
  rank: number
}

/** What the prep reads from the vector tiles, in degrees. */
export interface CourseMap {
  /** Roads (not railways, ferries or piers) where they are bridges. */
  bridges: MapLine[]
  /** Named roads: a bridge takes the name of the road on it. */
  roads: MapLine[]
  /** Water polygons, each a list of rings (even-odd: holes are rings too). */
  water: LonLat[][][]
  places: MapPlace[]
}

export interface TileKey {
  z: number
  x: number
  y: number
}

export type HeightFix = 'bridge' | 'water' | 'missing'

/**
 * New heights for a stretch of the route, in metres along it from its first point: evenly spaced from `fromM`,
 * `stepM` apart, or at `atM` where it's given (increasing; `fromM` is then its first and `stepM` 0). Points in the
 * stretch take the heights there, straight between samples; where the samples are further apart than the file's
 * points, points are added on the line.
 */
export interface HeightPatch {
  why: HeightFix
  fromM: number
  stepM: number
  atM?: number[]
  ele: number[]
  /** The most any height moved, m (how far the file dipped, for a bridge). */
  changeM: number
  /** The file had no heights at all: these are all of them. */
  whole?: true
}

/** A route's prep as stored with it (and synced): small, and only what was found. */
export interface RoutePrep {
  v: number
  /** When it was worked out, epoch ms. */
  at: number
  bridges: { fromM: number; toM: number; name?: string }[]
  towns: { atM: number; name: string }[]
  /** The place the route starts at or finishes at, when one is right there. */
  start?: string
  end?: string
  /** In the order they apply: missing heights first, then bridges and water laid straight over them. */
  heights: HeightPatch[]
}

// ---- the rule for bridges, as scripts/journeys/bridges.mjs has it ----

/** How the road is sampled to match it against the bridges, m. */
const STEP_M = 5
/** A sample this close to a bridge's centre line, m, running the same way, is on it. */
const NEAR_M = 10
/** And "the same way" is within this, degrees (a road passing under a bridge crosses it). */
const ALIGN_DEG = 35
/** Breaks shorter than this in a run of samples on a bridge are joined over, m. */
const GAP_M = 25
/** Shorter than this, it's a culvert as far as anyone riding can tell, m. */
const MIN_M = 20
/** How far past a bridge's end a terrain model smears the valley up the approach, m: the deck's end heights come from beyond it. */
const END_REACH_M = 40
/** The road's own trend either side of a bridge is fitted over this much of it, past END_REACH_M, m. */
const TREND_M = 60
/** Less than this of road to fit a trend to, and the height at the reach is taken as it is, m. */
const TREND_MIN_M = 20
/** A deck that goes on from its end at less than this share of the approach's grade bends there (a crest, a sag, a road that levelled off before the bridge). */
const CARRIES_ON = 0.5
/** Where the deck bends, its end may move this much further from the height at the reach than the file's own heights go, m. */
const CARRY_SLACK_M = 1
/** A bridge is kept only where the ground drops at least this far under its deck, m; the file's heights are laid only where they do. */
const MIN_DROP_M = 4

/** Over water with no bridge on the map, longer than this is a ferry, not a bridge nobody mapped, m. */
const WATER_MAX_M = 2000
/** A stretch without heights shorter than this is left to the profile's straight line, m. */
const MISSING_MIN_M = 200
/** Terrain heights for a stretch without, this far apart, m. */
const FILL_STEP_M = 20
/** Terrain is read under a bridge this often, m. */
const UNDER_STEP_M = 10

/** How near the line a place must come to be passed, by its size, m. */
const PLACE_REACH: Record<PlaceClass, number> = { city: 3000, town: 2000, village: 1200, hamlet: 600 }
const PLACE_ORDER: Record<PlaceClass, number> = { city: 0, town: 1, village: 2, hamlet: 3 }
/** A place this near the start or the finish names it rather than being passed, m. */
const END_ZONE_M = 1000
const MAX_TOWNS = 40

const M_PER_DEG = 111_319.49
const RAD = Math.PI / 180

// ---- reading the tiles ----

/** Road classes in OpenMapTiles' `transportation` that a bike can be on (not rail, ferries, piers, lifts or works). */
const ROAD_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'path', 'busway', 'raceway'])
const PLACE_CLASSES = new Set<string>(['city', 'town', 'village', 'hamlet'])

export const emptyCourseMap = (): CourseMap => ({ bridges: [], roads: [], water: [], places: [] })

/** A feature's name as the app shows names: English where the map has it, else in Latin letters, else as written. */
function nameOf(props: Record<string, TileValue>): string | undefined {
  for (const k of ['name:en', 'name_en', 'name:latin', 'name']) {
    const v = props[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return undefined
}

/** Adds what one vector tile holds to `into`: roads, bridges and water from a ROAD_ZOOM tile, places from a PLACE_ZOOM one. */
export function readCourseTile(key: TileKey, layers: ReadonlyMap<string, TileLayer>, into: CourseMap): void {
  const { z, x, y } = key
  const toLonLat = (extent: number) => (p: readonly [number, number]): LonLat => tileToLonLat(z, x, y, extent, p[0], p[1])
  if (z === ROAD_ZOOM) {
    const roads = layers.get('transportation')
    for (const f of roads?.features ?? []) {
      const cls = String(f.props.class)
      if (f.type !== 'line' || f.props.brunnel !== 'bridge' || !ROAD_CLASSES.has(cls)) continue
      for (const g of f.geometry) if (g.length > 1) into.bridges.push({ coords: g.map(toLonLat(roads!.extent)), cls })
    }
    const names = layers.get('transportation_name')
    for (const f of names?.features ?? []) {
      const name = nameOf(f.props)
      const cls = String(f.props.class)
      if (f.type !== 'line' || !name || !ROAD_CLASSES.has(cls)) continue
      for (const g of f.geometry) if (g.length > 1) into.roads.push({ coords: g.map(toLonLat(names!.extent)), name, cls })
    }
    const water = layers.get('water')
    for (const f of water?.features ?? []) {
      if (f.type !== 'polygon' || f.props.class === 'swimming_pool' || f.props.brunnel === 'tunnel') continue
      const rings = f.geometry.filter((r) => r.length > 3).map((r) => r.map(toLonLat(water!.extent)))
      if (rings.length) into.water.push(rings)
    }
  }
  if (z === PLACE_ZOOM) {
    const places = layers.get('place')
    for (const f of places?.features ?? []) {
      const cls = String(f.props.class)
      const name = nameOf(f.props)
      const at = f.geometry[0]?.[0]
      if (f.type !== 'point' || !PLACE_CLASSES.has(cls) || !name || !at) continue
      const [lon, lat] = toLonLat(places!.extent)(at)
      const rank = typeof f.props.rank === 'number' ? f.props.rank : 99
      // a place near a tile's edge is in both tiles' buffers
      if (into.places.some((p) => p.name === name && Math.abs(p.lat - lat) < 1e-4 && Math.abs(p.lon - lon) < 1e-4)) continue
      into.places.push({ lon, lat, name, cls: cls as PlaceClass, rank })
    }
  }
}

// ---- the route, walked ----

interface Sample {
  lat: number
  lon: number
  /** Along the route from its first point, m. */
  m: number
  /** Heading, radians east of north. */
  brg: number
}

const along = (points: readonly RoutePoint[], i: number) => points[i]!.distM - points[0]!.distM

/** The route every `step` m (and its last point), with the heading of the stretch each is on. */
function walk(points: readonly RoutePoint[], step: number): Sample[] {
  const out: Sample[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const ma = along(points, i - 1)
    const seg = along(points, i) - ma
    if (seg <= 0) continue
    const brg = Math.atan2((b.lon - a.lon) * Math.cos(a.lat * RAD), b.lat - a.lat)
    for (let m = Math.ceil(ma / step) * step; m < ma + seg; m += step) {
      const f = (m - ma) / seg
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: lerpLon(a.lon, b.lon, f), m, brg })
    }
  }
  const n = points.length
  if (n > 1) {
    const a = points[n - 2]!
    const b = points[n - 1]!
    out.push({ lat: b.lat, lon: b.lon, m: along(points, n - 1), brg: Math.atan2((b.lon - a.lon) * Math.cos(a.lat * RAD), b.lat - a.lat) })
  }
  return out
}

/** The angle between two headings as lines (no direction), radians, 0..π/2. */
function lineAngle(a: number, b: number): number {
  const d = Math.abs(a - b) % Math.PI
  return Math.min(d, Math.PI - d)
}

/** The longest piece of a map line looked at, degrees (~11 km; a tile at ROAD_ZOOM is ~2.4 km across). */
const MAX_SEGMENT_DEG = 0.1

/** Map lines cut into segments, found by where they are (cells of 0.0005°, ~55 m). */
class SegmentIndex {
  private static readonly CELL = 0.0005
  private readonly cells = new Map<string, number[]>()
  readonly segs: { a: LonLat; b: LonLat; line: MapLine }[] = []
  constructor(lines: readonly MapLine[]) {
    for (const line of lines) {
      for (let k = 1; k < line.coords.length; k++) {
        const a = line.coords[k - 1]!
        const b = line.coords[k]!
        // a road's piece within a tile is under a few km; anything else is a broken tile, not a road
        if (![a[0], a[1], b[0], b[1]].every(Number.isFinite) || Math.abs(b[0] - a[0]) > MAX_SEGMENT_DEG || Math.abs(b[1] - a[1]) > MAX_SEGMENT_DEG) continue
        const n = this.segs.push({ a, b, line }) - 1
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / (SegmentIndex.CELL / 2)))
        const seen = new Set<string>()
        for (let s = 0; s <= steps; s++) {
          const key = this.key(a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps)
          if (seen.has(key)) continue
          seen.add(key)
          const list = this.cells.get(key)
          if (list) list.push(n)
          else this.cells.set(key, [n])
        }
      }
    }
  }
  private key(lon: number, lat: number): string {
    return `${Math.floor(lon / SegmentIndex.CELL)},${Math.floor(lat / SegmentIndex.CELL)}`
  }
  /** The segments in the cells around a point. */
  near(lon: number, lat: number): Set<number> {
    const out = new Set<number>()
    const cx = Math.floor(lon / SegmentIndex.CELL)
    const cy = Math.floor(lat / SegmentIndex.CELL)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const n of this.cells.get(`${cx + dx},${cy + dy}`) ?? []) out.add(n)
    return out
  }
  /** The nearest line within `within` m of the sample that runs the same way (and is of class `cls`, when given), or null. */
  nearest(s: Sample, within: number, cls?: string): MapLine | null {
    const mx = M_PER_DEG * Math.cos(s.lat * RAD)
    let best = within
    let line: MapLine | null = null
    for (const n of this.near(s.lon, s.lat)) {
      const g = this.segs[n]!
      if (cls !== undefined && g.line.cls !== cls) continue
      const ax = (g.a[0] - s.lon) * mx
      const ay = (g.a[1] - s.lat) * M_PER_DEG
      const bx = (g.b[0] - s.lon) * mx
      const by = (g.b[1] - s.lat) * M_PER_DEG
      if (lineAngle(Math.atan2(bx - ax, by - ay), s.brg) > ALIGN_DEG * RAD) continue
      const dx = bx - ax
      const dy = by - ay
      const len2 = dx * dx + dy * dy || 1e-9
      const t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / len2))
      const d = Math.hypot(ax + t * dx, ay + t * dy)
      if (d <= best) {
        best = d
        line = g.line
      }
    }
    return line
  }
}

/** Whether a point is inside a polygon's rings (even-odd, so holes count). */
function inPolygon(lon: number, lat: number, rings: readonly (readonly LonLat[])[]): boolean {
  let yes = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!
      const b = ring[j]!
      if (a[1] > lat !== b[1] > lat && lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes
    }
  }
  return yes
}

interface Stretch {
  fromM: number
  toM: number
  name?: string
}

/** Runs of flagged samples, joined over breaks shorter than GAP_M and kept from MIN_M up; each named after the name most of it has. */
function runs(samples: readonly Sample[], flag: readonly (string | true | null)[], lengthM: number): Stretch[] {
  const out: Stretch[] = []
  let run: { first: number; last: number; names: string[] } | null = null
  const close = () => {
    if (!run) return
    const fromM = Math.max(0, run.first - STEP_M / 2)
    const toM = Math.min(lengthM, run.last + STEP_M / 2)
    if (toM - fromM >= MIN_M) {
      const counts = new Map<string, number>()
      for (const n of run.names) counts.set(n, (counts.get(n) ?? 0) + 1)
      const name = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
      out.push({ fromM, toM, ...(name ? { name } : {}) })
    }
    run = null
  }
  for (let i = 0; i < samples.length; i++) {
    const f = flag[i]
    if (f === null || f === undefined) continue
    const m = samples[i]!.m
    if (run && m - run.last > GAP_M) close()
    run ??= { first: m, last: m, names: [] }
    run.last = m
    if (typeof f === 'string') run.names.push(f)
  }
  close()
  return out
}

// ---- stage one: what the map says, and which terrain that needs ----

export interface PrepPlan {
  points: readonly RoutePoint[]
  lengthM: number
  /** Where the route is on a bridge on the map (not yet checked for a drop under it). */
  bridges: Stretch[]
  /** Where it's over water with no bridge on the map. */
  water: Stretch[]
  /** Stretches without heights; `all` when the file has none worth the name. */
  missing: { fromM: number; toM: number; all: boolean }[]
  places: readonly MapPlace[]
}

/** The stretches of the route with no heights, or all of it when the file's are missing or all the same. */
function missingStretches(points: readonly RoutePoint[], lengthM: number): PrepPlan['missing'] {
  const known = points.filter((p) => p.ele !== null).map((p) => p.ele!)
  // a loop, not Math.max(...): a long file has more points than a call takes arguments
  let lo = Infinity
  let hi = -Infinity
  for (const h of known) {
    lo = Math.min(lo, h)
    hi = Math.max(hi, h)
  }
  if (known.length === 0 || hi - lo < 0.01) return [{ fromM: 0, toM: lengthM, all: true }]
  const out: PrepPlan['missing'] = []
  for (let i = 0; i < points.length; i++) {
    if (points[i]!.ele !== null) continue
    let j = i
    while (j + 1 < points.length && points[j + 1]!.ele === null) j++
    const fromM = i > 0 ? along(points, i - 1) : 0
    const toM = j + 1 < points.length ? along(points, j + 1) : lengthM
    if (toM - fromM >= MISSING_MIN_M) out.push({ fromM, toM, all: false })
    i = j
  }
  return out
}

/** Reads the map along the route: its bridges, its water crossings, its missing heights and the places near it. */
export function planPrep(points: readonly RoutePoint[], map: CourseMap): PrepPlan {
  const lengthM = points.length > 1 ? along(points, points.length - 1) : 0
  const samples = walk(points, STEP_M)
  const bridgeIndex = new SegmentIndex(map.bridges)
  const nameIndex = new SegmentIndex(map.roads)
  const onBridge = samples.map((s) => {
    const bridge = bridgeIndex.nearest(s, NEAR_M)
    return bridge ? (nameIndex.nearest(s, NEAR_M * 2, bridge.cls)?.name ?? true) : null
  })
  const bridges = runs(samples, onBridge, lengthM)
  // water, where the map has no bridge
  const boxes = map.water.map((rings) => {
    let w = Infinity
    let s = Infinity
    let e = -Infinity
    let n = -Infinity
    for (const r of rings)
      for (const [lon, lat] of r) {
        w = Math.min(w, lon)
        e = Math.max(e, lon)
        s = Math.min(s, lat)
        n = Math.max(n, lat)
      }
    return { w, s, e, n, rings }
  })
  const overWater = samples.map((p) => (boxes.some((b) => p.lon >= b.w && p.lon <= b.e && p.lat >= b.s && p.lat <= b.n && inPolygon(p.lon, p.lat, b.rings)) ? true : null))
  const water = runs(samples, overWater, lengthM).filter((w) => !bridges.some((b) => b.fromM < w.toM + GAP_M && b.toM > w.fromM - GAP_M))
  return { points, lengthM, bridges, water, missing: missingStretches(points, lengthM), places: map.places }
}

/** Where along the route the prep will read the terrain: the stretches without heights, and around each bridge and crossing. */
export function terrainPositions(plan: PrepPlan): LonLat[] {
  const out: LonLat[] = []
  const at = locator(plan.points)
  const add = (from: number, to: number, step: number) => {
    for (let m = Math.max(0, from); m < Math.min(plan.lengthM, to); m += step) out.push(at(m))
    out.push(at(Math.max(0, Math.min(plan.lengthM, to))))
  }
  for (const s of plan.missing) add(s.fromM, s.toM, FILL_STEP_M)
  for (const b of plan.bridges) add(b.fromM - END_REACH_M - TREND_M, b.toM + END_REACH_M + TREND_M, UNDER_STEP_M)
  return out
}

/** The vector tiles to read for a route: at ROAD_ZOOM along the line, at PLACE_ZOOM out to where a city could be passed. */
export function courseTiles(points: readonly RoutePoint[]): TileKey[] {
  const keys = new Map<string, TileKey>()
  const add = (z: number, lon: number, lat: number) => {
    const { x, y } = tileAt(z, lon, lat)
    keys.set(`${z}/${x}/${y}`, { z, x, y })
  }
  for (const s of walk(points, STEP_M)) {
    const dLat = (NEAR_M * 2) / M_PER_DEG
    const dLon = dLat / Math.max(0.05, Math.cos(s.lat * RAD))
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]] as const) add(ROAD_ZOOM, s.lon + dx * dLon, s.lat + dy * dLat)
  }
  const reach = PLACE_REACH.city
  for (const s of walk(points, 250)) {
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const dLat = (reach * j) / 2 / M_PER_DEG
        const dLon = (reach * i) / 2 / M_PER_DEG / Math.max(0.05, Math.cos(s.lat * RAD))
        add(PLACE_ZOOM, s.lon + dLon, s.lat + dLat)
      }
  }
  return [...keys.values()]
}

/** The terrain tiles (TERRAIN_ZOOM) that hold these positions. */
export function terrainTiles(positions: readonly LonLat[]): TileKey[] {
  const keys = new Map<string, TileKey>()
  for (const [lon, lat] of positions) {
    const { x, y } = tileAt(TERRAIN_ZOOM, lon, lat)
    keys.set(`${x}/${y}`, { z: TERRAIN_ZOOM, x, y })
  }
  return [...keys.values()]
}

/** Heights at a position, m; null where there's no tile for it. */
export type TerrainSampler = (lon: number, lat: number) => number | null

/** Reads heights from square terrain tiles of zoom `z` (rows from the north), bilinear between pixel centres as the map does. */
export function terrainSampler(z: number, tile: (x: number, y: number) => { size: number; heights: Float32Array } | undefined): TerrainSampler {
  return (lon, lat) => {
    const { x, y, fx, fy } = tileAt(z, lon, lat)
    const t = tile(x, y)
    if (!t) return null
    const px = Math.min(t.size - 1, Math.max(0, fx * t.size - 0.5))
    const py = Math.min(t.size - 1, Math.max(0, fy * t.size - 0.5))
    const i = Math.min(t.size - 2, Math.floor(px))
    const j = Math.min(t.size - 2, Math.floor(py))
    const u = px - i
    const v = py - j
    const h = (a: number, b: number) => t.heights[b * t.size + a]!
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v
  }
}

// ---- stage two: the heights, the bridges kept, the towns ----

/** Where along the route a distance is, as [lon, lat]. */
function locator(points: readonly RoutePoint[]): (m: number) => LonLat {
  return (m) => {
    const i = upperIndex(points, m)
    if (i <= 0) return [points[0]!.lon, points[0]!.lat]
    if (i >= points.length) return [points[points.length - 1]!.lon, points[points.length - 1]!.lat]
    const a = points[i - 1]!
    const b = points[i]!
    const ma = along(points, i - 1)
    const seg = along(points, i) - ma
    const f = seg > 0 ? (m - ma) / seg : 0
    return [lerpLon(a.lon, b.lon, f), a.lat + (b.lat - a.lat) * f]
  }
}

/** The first point further along than `m` (points.length when none is). */
function upperIndex(points: readonly RoutePoint[], m: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (along(points, mid) <= m) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Heights along the route, as the profile reads them: missing ones on the straight line between known ones, held flat past the ends. */
function heights(points: readonly RoutePoint[]): (m: number) => number {
  const known = points.map((p, i) => ({ m: along(points, i), ele: p.ele })).filter((k): k is { m: number; ele: number } => k.ele !== null)
  return (m) => {
    if (known.length === 0) return 0
    let lo = 0
    let hi = known.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (known[mid]!.m <= m) lo = mid + 1
      else hi = mid
    }
    if (lo === 0) return known[0]!.ele
    if (lo >= known.length) return known[known.length - 1]!.ele
    const a = known[lo - 1]!
    const b = known[lo]!
    return b.m > a.m ? a.ele + ((b.ele - a.ele) * (m - a.m)) / (b.m - a.m) : a.ele
  }
}

const round1 = (v: number) => Math.round(v * 10) / 10

/**
 * Terrain read along a road is the ground beside it as much as the road (a cutting, an embankment, the slope of
 * the hill the road is cut into): a median over 5 samples (100 m) takes out single bumps, then a mean over 9
 * (180 m) the rest of the wobble, as the shipped journeys' heavier smoothing does for theirs.
 */
function smoothTerrain(v: readonly number[]): number[] {
  const window = (k: number, half: number) => v.slice(Math.max(0, k - half), Math.min(v.length, k + half + 1))
  const med = v.map((_, k) => {
    const w = window(k, 2).sort((a, b) => a - b)
    return w[w.length >> 1]!
  })
  return med.map((_, k) => {
    const w = med.slice(Math.max(0, k - 4), Math.min(med.length, k + 5))
    return w.reduce((a, b) => a + b, 0) / w.length
  })
}

/**
 * A bridge's (or a water crossing's) heights from its approach to its far side. Each end's height comes from the road's
 * own trend just beyond the reach a terrain model smears a valley up the approach: a straight line fitted to the
 * heights over TREND_M past END_REACH_M, carried to the end. So a steady climb carries straight on over the bridge, and
 * a road that comes down to a river and climbs out again has its real valley, while a file that dives to the water
 * gets the deck. Where the deck bends at an end (a crest, a sag, a road that levelled off before the bridge), a trend
 * fitted over the bend carries past it, so the end is held to what the file does there (`held`). The line runs from
 * the height at the reach, to the deck's ends, to the height at the far reach: what a patch over the whole span lays.
 * A stretch the route starts or ends on is level at its other end's height. Null when neither end is known. `skip`:
 * heights not to fit to (another bridge's dip).
 */
function deckOver(
  eleAt: (m: number) => number | null,
  a: number,
  b: number,
  lengthM: number,
  skip: (m: number) => boolean = () => false,
): { atM: number[]; ele: number[]; from: number; to: number } | null {
  // the height at `to`, from a line fitted to the heights in [lo, hi]; the height at the reach itself when there's too little
  const trend = (lo: number, hi: number, reach: number, to: number): number | null => {
    const from = Math.max(0, lo)
    const until = Math.min(lengthM, hi)
    let n = 0
    let sx = 0
    let sy = 0
    let sxx = 0
    let sxy = 0
    for (let m = from; m <= until + 1e-6; m += STEP_M) {
      const h = skip(m) ? null : eleAt(m)
      if (h === null) continue
      n++
      sx += m
      sy += h
      sxx += m * m
      sxy += m * h
    }
    const den = n * sxx - sx * sx
    if (until - from >= TREND_MIN_M && n >= 3 && Math.abs(den) > 1e-9) {
      const slope = (n * sxy - sx * sy) / den
      return (sy - slope * sx) / n + slope * to
    }
    return eleAt(Math.max(0, Math.min(lengthM, reach)))
  }
  /**
   * An end's carried height, held where the deck bends there. The trend's line is the road only where the road keeps
   * its grade: a road eases into a crest or a sag, and one that climbed steeply and levelled off 50 m before a level
   * bridge still has the climb in the fitted 60 m, which, carried 40 m on, humps the deck. So where the deck doesn't
   * go on from the end at CARRIES_ON of the approach's grade, the end moves from the height at the reach no further
   * than the file's own heights go that way between the reach and the end, or CARRY_SLACK_M. A steady climb or descent
   * never bends, so a terrain model's dip smeared up its approach can't cut its carry short.
   */
  const held = (end: number, side: -1 | 1, carried: number, other: number | null): number => {
    const reach = Math.max(0, Math.min(lengthM, end + side * END_REACH_M))
    const atReach = eleAt(reach)
    if (atReach === null) return carried
    const approach = (carried - atReach) / Math.max(1, Math.abs(end - reach))
    const deck = other === null ? 0 : (other - carried) / Math.max(1, b - a)
    if (deck * approach >= CARRIES_ON * approach * approach) return carried
    const way = Math.sign(carried - atReach)
    let goes = 0
    for (let k = 0; k <= Math.abs(end - reach); k += STEP_M) {
      const m = reach - side * k
      const h = skip(m) ? null : eleAt(m)
      if (h !== null) goes = Math.max(goes, way * (h - atReach))
    }
    return atReach + way * Math.min(Math.abs(carried - atReach), Math.max(goes, CARRY_SLACK_M))
  }
  const A = Math.max(0, a - END_REACH_M)
  const B = Math.min(lengthM, b + END_REACH_M)
  const carriedA = a <= 0 ? null : trend(a - END_REACH_M - TREND_M, a - END_REACH_M, a - END_REACH_M, a)
  const carriedB = b >= lengthM ? null : trend(b + END_REACH_M, b + END_REACH_M + TREND_M, b + END_REACH_M, b)
  const atA = carriedA === null ? null : held(a, -1, carriedA, carriedB)
  const atB = carriedB === null ? null : held(b, 1, carriedB, carriedA)
  const from = atA ?? atB
  const to = atB ?? atA
  if (from === null || to === null) return null
  const atM: number[] = []
  const ele: number[] = []
  const add = (m: number, h: number | null) => {
    if (h === null || (atM.length && m <= atM[atM.length - 1]! + 0.5)) return
    atM.push(m)
    ele.push(h)
  }
  if (A < a) add(A, eleAt(A))
  add(a, from)
  add(b, to)
  if (B > b) add(B, eleAt(B))
  return atM.length >= 2 ? { atM, ele, from, to } : null
}

/** The height on a piecewise-straight line (`atM` increasing) at `m`, held flat past its ends. */
function lineAt(atM: readonly number[], ele: readonly number[], m: number): number {
  if (m <= atM[0]!) return ele[0]!
  for (let i = 1; i < atM.length; i++) {
    if (m <= atM[i]!) {
      const span = atM[i]! - atM[i - 1]!
      return span > 0 ? ele[i - 1]! + ((ele[i]! - ele[i - 1]!) * (m - atM[i - 1]!)) / span : ele[i]!
    }
  }
  return ele[ele.length - 1]!
}

/** How far heights fall below the line strictly inside its span, at most. */
function dropUnder(line: { atM: number[]; ele: number[] }, at: readonly { m: number; ele: number | null }[]): number {
  const lo = line.atM[0]!
  const hi = line.atM[line.atM.length - 1]!
  let drop = 0
  for (const { m, ele } of at) {
    if (m <= lo || m >= hi || ele === null) continue
    drop = Math.max(drop, lineAt(line.atM, line.ele, m) - ele)
  }
  return drop
}

/**
 * Works out the prep: the heights to change, the bridges to build and the towns to pass. Throws when the terrain
 * it needs isn't there (the tiles didn't load); the route then rides as it is until the next try.
 */
export function finishPrep(plan: PrepPlan, terrain: TerrainSampler, at: number): RoutePrep {
  const { points, lengthM } = plan
  const pos = locator(points)
  const ground = (m: number): number => {
    const [lon, lat] = pos(m)
    const h = terrain(lon, lat)
    if (h === null || !Number.isFinite(h)) throw new Error('course prep: no terrain there')
    return h
  }
  const patches: HeightPatch[] = []
  // 1. heights the file hasn't got, from the terrain, met to the file's own at either end
  const fileAt = heights(points)
  for (const s of plan.missing) {
    const offA = s.all || s.fromM <= 0 ? null : fileAt(s.fromM) - ground(s.fromM)
    const offB = s.all || s.toM >= lengthM ? null : fileAt(s.toM) - ground(s.toM)
    const n = Math.max(2, Math.ceil((s.toM - s.fromM) / FILL_STEP_M) + 1)
    const step = (s.toM - s.fromM) / (n - 1)
    const raw = Array.from({ length: n }, (_, k) => {
      const f = k / (n - 1)
      const off = offA === null ? (offB ?? 0) : offB === null ? offA : offA + (offB - offA) * f
      return ground(s.fromM + k * step) + off
    })
    const ele: number[] = []
    let changeM = 0
    smoothTerrain(raw).forEach((h, k) => {
      // the ends stay where they meet the file
      const v = k === 0 || k === n - 1 ? raw[k]! : h
      ele.push(round1(v))
      changeM = Math.max(changeM, s.all ? 0 : Math.abs(v - fileAt(s.fromM + k * step)))
    })
    patches.push({ why: 'missing', fromM: round1(s.fromM), stepM: step, ele, changeM: round1(changeM), ...(s.all ? { whole: true as const } : {}) })
  }
  const filled = patches.length ? applyPrep(points, { heights: patches }) : points
  const eleAt = heights(filled)
  const filledAt = filled.map((p, i) => ({ m: along(filled, i), ele: p.ele }))

  // 2. bridges: kept where the ground drops under the deck, laid straight where the file dips
  const kept: RoutePrep['bridges'] = []
  // a stretch's fit leaves out every other stretch, with its reach: their dips aren't the road's trend
  const stretches = [...plan.bridges, ...plan.water]
  const skipOthers = (s: Stretch) => (m: number) => stretches.some((o) => o !== s && m >= o.fromM - END_REACH_M && m <= o.toM + END_REACH_M)
  const lay = (s: Stretch, why: 'bridge' | 'water'): boolean => {
    const skip = skipOthers(s)
    const deck = deckOver(eleAt, s.fromM, s.toM, lengthM, skip)
    if (!deck) return false
    const fileDrop = dropUnder(deck, filledAt)
    if (fileDrop >= MIN_DROP_M) {
      patches.push({ why, fromM: round1(deck.atM[0]!), stepM: 0, atM: deck.atM.map(round1), ele: deck.ele.map(round1), changeM: round1(fileDrop) })
      return true
    }
    if (why === 'water') return false
    // the file's heights don't dip (a barometer, or a model with the bridge in it): the terrain says whether the ground drops away
    const under: { m: number; ele: number }[] = []
    const lo = Math.max(0, s.fromM - END_REACH_M - TREND_M)
    const hi = Math.min(lengthM, s.toM + END_REACH_M + TREND_M)
    for (let m = lo; m <= hi; m += UNDER_STEP_M) under.push({ m, ele: ground(m) })
    const groundAt = (m: number) => {
      const k = Math.max(0, Math.min(under.length - 1, Math.round((m - lo) / UNDER_STEP_M)))
      return under[k]?.ele ?? null
    }
    const groundDeck = deckOver(groundAt, s.fromM, s.toM, lengthM, skip)
    return !!groundDeck && dropUnder(groundDeck, under) >= MIN_DROP_M
  }
  for (const b of plan.bridges) if (lay(b, 'bridge')) kept.push({ fromM: round1(b.fromM), toM: round1(b.toM), ...(b.name ? { name: b.name } : {}) })
  for (const w of plan.water) if (w.toM - w.fromM <= WATER_MAX_M && w.fromM > 0 && w.toM < lengthM && lay(w, 'water')) kept.push({ fromM: round1(w.fromM), toM: round1(w.toM) })
  kept.sort((a, b) => a.fromM - b.fromM)

  return { v: PREP_VERSION, at, bridges: kept, ...towns(plan), heights: patches }
}

/** The places the route passes, each where it comes nearest; and the ones it starts and finishes at. */
function towns(plan: PrepPlan): Pick<RoutePrep, 'towns' | 'start' | 'end'> {
  const { lengthM } = plan
  const samples = walk(plan.points, 50)
  const first = samples[0]
  const last = samples[samples.length - 1]
  if (!first || !last) return { towns: [] }
  type Pass = { atM: number; d: number; place: MapPlace }
  const passes: Pass[] = []
  for (const place of plan.places) {
    const reach = PLACE_REACH[place.cls]
    // each time the route comes within reach (a loop course passes a town twice), where it's nearest
    let best: Pass | null = null
    for (const s of samples) {
      const d = haversineM(s.lat, s.lon, place.lat, place.lon)
      if (d <= reach) {
        if (!best || d < best.d) best = { atM: s.m, d, place }
      } else if (best && d > reach * 1.5) {
        passes.push(best)
        best = null
      }
    }
    if (best) passes.push(best)
  }
  const better = (a: Pass, b: Pass) => PLACE_ORDER[a.place.cls] - PLACE_ORDER[b.place.cls] || a.place.rank - b.place.rank || a.d - b.d
  const nameAt = (s: Sample) =>
    plan.places
      .map((place) => ({ place, d: haversineM(s.lat, s.lon, place.lat, place.lon) }))
      .filter((p) => p.d <= Math.min(PLACE_REACH[p.place.cls], END_ZONE_M * 1.5))
      .sort((a, b) => PLACE_ORDER[a.place.cls] - PLACE_ORDER[b.place.cls] || a.d - b.d)[0]?.place.name
  const start = nameAt(first)
  const end = nameAt(last)
  const gap = Math.max(1500, lengthM / 50)
  const picked: Pass[] = []
  for (const p of passes.sort(better)) {
    if (picked.length >= MAX_TOWNS) break
    if (p.atM < END_ZONE_M || p.atM > lengthM - END_ZONE_M) continue
    // the town the route starts or finishes in, on the way out of it or back in
    const reach = PLACE_REACH[p.place.cls] + END_ZONE_M
    if ((p.place.name === start && p.atM < reach) || (p.place.name === end && p.atM > lengthM - reach)) continue
    if (picked.some((q) => Math.abs(q.atM - p.atM) < gap)) continue
    picked.push(p)
  }
  return {
    towns: picked.sort((a, b) => a.atM - b.atM).map((p) => ({ atM: Math.round(p.atM), name: p.place.name })),
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
  }
}

// ---- using a prep ----

/**
 * The route's points with the prep's heights: each patch's samples where the points are further apart, and the
 * points in its stretch at its heights. The rest stays as the file had it.
 */
export function applyPrep(points: readonly RoutePoint[], prep: Pick<RoutePrep, 'heights'> | null | undefined): RoutePoint[] {
  let out: RoutePoint[] = points.map((p) => ({ ...p }))
  for (const patch of prep?.heights ?? []) out = applyPatch(out, patch)
  return out
}

function applyPatch(points: RoutePoint[], patch: HeightPatch): RoutePoint[] {
  const n = patch.ele.length
  const at = patchPositions(patch)
  if (points.length < 2 || n < 2 || !at) return points
  const base = points[0]!.distM
  const out: RoutePoint[] = []
  let k = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const m = p.distM - base
    // the patch's samples before this point, on the line from the previous one
    const prev = points[i - 1]
    while (k < n && at[k]! < m - 0.5) {
      const sm = at[k]!
      const pm = prev ? prev.distM - base : -Infinity
      if (prev && sm > pm + 0.5) {
        const f = (sm - pm) / (m - pm)
        const q: RoutePoint = { lat: prev.lat + (p.lat - prev.lat) * f, lon: lerpLon(prev.lon, p.lon, f), ele: patch.ele[k]!, distM: base + sm }
        if (prev.t !== undefined && p.t !== undefined) q.t = prev.t + (p.t - prev.t) * f
        out.push(q)
      }
      k++
    }
    if (k < n && Math.abs(at[k]! - m) <= 0.5) k++
    out.push(m >= at[0]! - 0.5 && m <= at[n - 1]! + 0.5 ? { ...p, ele: lineAt(at, patch.ele, m) } : p)
  }
  return out
}

/** A patch's sample positions, or null when they don't make sense (not increasing, not finite, not one per height). */
function patchPositions(patch: HeightPatch): number[] | null {
  const n = patch.ele.length
  const at = patch.atM ?? (patch.stepM > 0 ? Array.from({ length: n }, (_, k) => patch.fromM + k * patch.stepM) : null)
  if (!at || at.length !== n) return null
  for (let k = 0; k < n; k++) if (!Number.isFinite(at[k]!) || !Number.isFinite(patch.ele[k]!) || (k > 0 && !(at[k]! > at[k - 1]!))) return null
  return at
}

/** The prep's bridges and milestones for the course (courseFromRoute). */
export function prepCourse(prep: RoutePrep): { bridges: Bridge[]; places: Milestone[]; start?: string; end?: string } {
  return {
    bridges: prep.bridges.map((b) => ({ fromM: b.fromM, toM: b.toM, ...(b.name ? { name: b.name } : {}) })),
    places: prep.towns.map((t) => ({ atM: t.atM, name: t.name, kind: 'place' as const })),
    ...(prep.start ? { start: prep.start } : {}),
    ...(prep.end ? { end: prep.end } : {}),
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What the prep changed and found, in a sentence or two each, for the route's page, in the rider's units. */
export function prepNotes(prep: RoutePrep, units: UnitSystem = 'metric'): { changed: string[]; found: string } {
  const changed: string[] = []
  const of = (why: HeightFix) => prep.heights.filter((h) => h.why === why)
  const missing = of('missing')
  if (missing.length) {
    const lengthM = missing.reduce((sum, h) => sum + (patchPositions(h)?.at(-1) ?? h.fromM) - h.fromM, 0)
    changed.push(missing.some((h) => h.whole) ? 'The file had no heights, so they all come from the terrain map.' : `${formatSpan(lengthM, units)} without heights in the file filled in from the terrain map.`)
  }
  const bridges = of('bridge')
  if (bridges.length) {
    const most = bridges.reduce((m, h) => Math.max(m, h.changeM), 0)
    changed.push(`Laid straight across ${count(bridges.length, 'bridge')}, where the file dipped toward what's under it (up to ${formatElevation(most, units)}).`)
  }
  const water = of('water')
  if (water.length) {
    const most = water.reduce((m, h) => Math.max(m, h.changeM), 0)
    changed.push(`Laid straight across ${count(water.length, 'water crossing')} the map has no bridge for (the file dipped up to ${formatElevation(most, units)}).`)
  }
  const found = [prep.bridges.length ? count(prep.bridges.length, 'bridge') : null, prep.towns.length ? count(prep.towns.length, 'place') : null].filter(Boolean).join(' and ')
  return { changed, found: found ? `From the map: ${found} along the way.` : 'The map has no bridges or places along it.' }
}
