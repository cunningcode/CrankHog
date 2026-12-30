import * as THREE from 'three'
import { featuresNear, tileBox, type Box } from './features'
import type { Map as MapLibre } from 'maplibre-gl'
import { insideParts, roofRects, tentOver, type Pt, type RoofPart, type RoofRect } from './roof-shapes'
import { regionAt, STYLES } from './town-style'

// The buildings near the rider in the 3D view, built from the base map's
// building outlines (OpenStreetMap, through OpenMapTiles): walls with a window
// every bay and a floor every 3 m, a stone foot, and a roof. Houses get a
// pitched roof, one gable for each of their wings (roof-shapes.ts), and so do
// the blocks of a mountain village or a southern town; anything else gets a
// flat one with a parapet round it. Colours, timber, balconies and pitch go by
// where in the world it is (town-style.ts). MapLibre's own extrusions are
// plain blocks, so up close these take their place.

const FLOOR_M = 3
/** Walls go this far below the lowest corner, so a house on a slope doesn't float. */
const SINK_M = 3
/** At most this much of a slope under a building is made up by extra wall downhill, m; any more and the uphill side goes into the hill. */
const MAX_STEP_M = 9
/** A house: under this floor area, m2, and this tall, m. It has a pitched roof wherever it is. */
const HOUSE_AREA_M2 = 420
const HOUSE_TALL_M = 18
/** Up here, m, big blocks have shallow pitched roofs too, for the snow (a ski village's hotels and flats)... */
const MOUNTAIN_M = 900
/** ...and in a region whose blocks have them, unless a wing is wider or taller than this, m. */
const BLOCK_WIDE_M = 30
const BLOCK_TALL_M = 27
const BLOCK_OVERHANG_M = 0.9
/** How far up the walls their stone foot goes, m, and how far off the road a wall can be and still have a shop in it. */
const PLINTH_M = 0.55
const SHOP_OFF_M = 15
/** A balcony's depth and its rail's height, m. */
const BALCONY_M = 1.15
const BALCONY_RAIL_M = 0.95
/** The wall round a flat roof's edge, and the least roof, m2, with a stair head standing on it. */
const PARAPET_M = 0.55
const STAIR_HEAD_AREA_M2 = 150
/** A spot in every facade texture that's plain plaster, clear of the window (8 px in from its top left of 128). */
const PLASTER_UV: [number, number, number, number, number, number] = [0.06, 0.94, 0.06, 0.94, 0.06, 0.94]
/**
 * A part of a building that starts this far up, m, needs another part under it to stand on, or it's left out: the
 * Eiffel Tower's platforms are in the map as buildings 57 m and 115 m up, and their iron lattice isn't.
 */
const FLOATING_M = 12
/**
 * In a town the map's heights can be the tops of the buildings (radar from space measures roofs): a building whose
 * corners stand on average this much above the middle of a ring of ground around it is on its own roof in the data
 * (on a slope, the ring's middle is the ground at the building), so it's set on the ground around it instead, m.
 */
const ON_ITS_ROOF_M = 4
/** How far out past a building's corners that ring goes, m. */
const RING_M = 14

/** Whether a point is inside a ring of [lon, lat] (even-odd). */
function insideRing(x: number, y: number, ring: readonly number[][]): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi = 0, yi = 0] = ring[i]!
    const [xj = 0, yj = 0] = ring[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/** One piece of a building's outline: rings of [lon, lat], the first the outside. */
export interface Part {
  rings: number[][][]
  /** The map tile it was cut to, when the building spans more than one: its walls along the tile's edges are inside the building. */
  cut?: Box
  /**
   * The lengths of those edges with no piece on the other side: its tile isn't in yet. They're walled like any other
   * side, or a house stood open to the street under half a roof.
   */
  open?: Seam[]
}

/** A building: its outline, in pieces where map tiles cut it, and how tall. */
export interface Footprint {
  parts: Part[]
  height: number
  minHeight: number
  seed: number
}

/** A building's outline as one map tile has it: cut at the tile's edge, a margin past it. */
export interface Piece {
  id: string | number | undefined
  /** The tile it came from, [z, x, y]; unknown for a map that doesn't say. */
  tile: [number, number, number] | null
  rings: number[][][]
  height: number
  minHeight: number
}

const TIMBER = ['#7a5436', '#8c6442', '#64452e']
const CHIMNEYS = ['#a8654c', '#c9bfae', '#8d8a84']
const DOORS = ['#4f6b52', '#7a3f2e', '#3f5872', '#6b4a30', '#a08a5c']
const TRIM = new THREE.Color('#e9e4d8')
const LEAVES = new THREE.Color('#4d6b35')
const GERANIUMS = new THREE.Color('#b8392b')
/** How deep the board along a roof's edge is, m. */
const ROOF_DEEP_M = 0.2
const FLAT_ROOFS = ['#8b8a86', '#9a948a', '#7f7d78']

const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453
  return s - Math.floor(s)
}
const pick = <T>(list: readonly T[], r: number): T => list[Math.floor(r * list.length) % list.length]!

/** How a building's windows look: framed sash windows, tall old-town pairs, a modern ribbon, or shuttered (green or brown); a chalet's timber floors; a shop front. */
export type Facade = 'framed' | 'tall' | 'ribbon' | 'shutters' | 'brown' | 'timber' | 'shop'
export const FACADES: readonly Facade[] = ['framed', 'tall', 'ribbon', 'shutters', 'brown', 'timber', 'shop']

const facades = new Map<Facade, THREE.CanvasTexture>()
/** One bay of one floor: plaster (white, so each building's colour tints it) and its window. */
function facadeTexture(kind: Facade): THREE.CanvasTexture {
  const cached = facades.get(kind)
  if (cached) return cached
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 128, 128)
  // a little weathering so the wall isn't flat paint
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(0,0,0,${0.015 + hash(i) * 0.03})`
    g.fillRect(hash(i + 1) * 128, hash(i + 2) * 128, 2 + hash(i + 3) * 4, 2 + hash(i + 4) * 4)
  }
  const pane = (x: number, y: number, w: number, h: number) => {
    const glass = g.createLinearGradient(0, y, 0, y + h)
    glass.addColorStop(0, '#5b6e7e')
    glass.addColorStop(0.55, '#2e3b47')
    glass.addColorStop(1, '#3b4a57')
    g.fillStyle = glass
    g.fillRect(x, y, w, h)
  }
  const frame = '#c9c4bb'
  const sill = '#b9b3a8'
  if (kind === 'framed') {
    g.fillStyle = frame
    g.fillRect(36, 26, 56, 70)
    pane(40, 30, 48, 62)
    g.fillStyle = frame
    g.fillRect(62, 30, 4, 62)
    g.fillRect(40, 56, 48, 3)
    g.fillStyle = sill
    g.fillRect(32, 96, 64, 5)
  } else if (kind === 'tall') {
    for (const x of [22, 72]) {
      g.fillStyle = frame
      g.fillRect(x - 3, 14, 40, 90)
      pane(x, 17, 34, 84)
      g.fillStyle = frame
      g.fillRect(x + 15, 17, 3, 84)
      g.fillRect(x, 45, 34, 3)
      g.fillRect(x, 73, 34, 3)
      g.fillStyle = sill
      g.fillRect(x - 6, 104, 46, 5)
    }
  } else if (kind === 'ribbon') {
    pane(0, 34, 128, 54)
    g.fillStyle = '#9aa3ab'
    for (const x of [0, 42, 85]) g.fillRect(x, 34, 3, 54)
    g.fillStyle = '#d2d5d8'
    g.fillRect(0, 88, 128, 6)
  } else if (kind === 'timber') {
    // planks (the wall's own wood tints them), and a small window with pale boards round it
    for (let y = 0; y < 128; y += 9) {
      const shade = 205 + Math.round(hash(y + 61) * 45)
      g.fillStyle = `rgb(${shade}, ${shade}, ${shade})`
      g.fillRect(0, y, 128, 8)
      g.fillStyle = 'rgba(0,0,0,0.42)'
      g.fillRect(0, y + 7.5, 128, 1.5)
    }
    g.fillStyle = '#ffffff'
    g.fillRect(38, 26, 52, 66)
    pane(43, 31, 42, 56)
    g.fillStyle = '#ffffff'
    g.fillRect(62, 31, 4, 56)
    g.fillRect(43, 56, 42, 3)
  } else if (kind === 'shop') {
    // a wide window with an awning's shade across its top, and a door beside it
    g.fillStyle = '#5a5349'
    g.fillRect(6, 22, 116, 106)
    pane(10, 34, 74, 76)
    pane(90, 34, 27, 88)
    const warm = g.createLinearGradient(0, 34, 0, 110)
    warm.addColorStop(0, 'rgba(255, 214, 150, 0.15)')
    warm.addColorStop(1, 'rgba(255, 206, 140, 0.5)')
    g.fillStyle = warm
    g.fillRect(10, 34, 74, 76)
    // what's in it, dim
    for (let i = 0; i < 7; i++) {
      g.fillStyle = `rgba(${90 + hash(i + 5) * 120}, ${80 + hash(i + 6) * 90}, ${60 + hash(i + 7) * 60}, 0.7)`
      const h = 10 + hash(i + 8) * 26
      g.fillRect(14 + i * 10, 108 - h, 7, h)
    }
    g.fillStyle = 'rgba(0,0,0,0.35)'
    g.fillRect(6, 34, 116, 6)
    g.fillStyle = '#d9d2c2'
    g.fillRect(6, 20, 116, 13)
  } else {
    // shutters, open either side of the window
    g.fillStyle = frame
    g.fillRect(44, 28, 40, 66)
    pane(47, 31, 34, 60)
    g.fillStyle = kind === 'brown' ? '#7b5638' : '#5f6f4c'
    g.fillRect(24, 28, 19, 66)
    g.fillRect(85, 28, 19, 66)
    g.fillStyle = 'rgba(0,0,0,0.25)'
    for (let y = 32; y < 92; y += 6) {
      g.fillRect(26, y, 15, 2)
      g.fillRect(87, y, 15, 2)
    }
    g.fillStyle = sill
    g.fillRect(40, 94, 48, 5)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  facades.set(kind, t)
  return t
}

/** How big a stretch of roof its picture covers, m, and a spot in it that's plain. */
const TILES_M = 2.4
const PLAIN_ROOF_UV: [number, number, number, number, number, number] = [0.5, 0.02, 0.5, 0.02, 0.5, 0.02]
let tiles: THREE.CanvasTexture | null = null
/** Rows of roof tiles, each its own shade of white (the roof's colour tints them), with the shadow of the row above. */
function roofTexture(): THREE.CanvasTexture {
  if (tiles) return tiles
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 256, 256)
  const rows = 8
  const across = 10
  for (let y = 0; y < rows; y++)
    for (let x = -1; x <= across; x++) {
      const w = 256 / across
      const h = 256 / rows
      const left = (x + (y % 2) / 2) * w
      // the ends of a row are one tile, so the picture repeats
      const shade = 226 + Math.round(hash(y * 31 + ((x + across) % across)) * 29)
      g.fillStyle = `rgb(${shade}, ${shade}, ${shade})`
      g.fillRect(left, y * h, w - 1.5, h)
      g.fillStyle = 'rgba(0, 0, 0, 0.26)'
      g.fillRect(left, y * h, w, 4)
      g.fillStyle = 'rgba(0, 0, 0, 0.2)'
      g.fillRect(left + w - 2, y * h, 2, h)
    }
  // the plain spot, along its bottom edge
  g.fillStyle = '#ffffff'
  g.fillRect(118, 244, 20, 12)
  tiles = new THREE.CanvasTexture(c)
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping
  tiles.colorSpace = THREE.SRGBColorSpace
  tiles.anisotropy = 8
  return tiles
}

/** How long a building takes to come into view once the map has it, s. */
const COMING_S = 1.2
/** Makes a material's buildings fade in, dot by dot, from when each was first seen (`born`, on the same clock). */
function comesIn(m: THREE.MeshStandardMaterial, clock: { value: number }): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.townClock = clock
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float born;\nuniform float townClock;\nvarying float vHere;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvHere = clamp((townClock - born) / ${COMING_S.toFixed(1)}, 0.0, 1.0);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vHere;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (vHere < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= vHere) discard;`)
  }
  m.customProgramCacheKey = () => 'town-comes-in'
  return m
}

/** The town's materials; `clock`, s, is what its buildings come into view by. */
export function buildingMaterials() {
  const clock = { value: 0 }
  const walls = {} as Record<Facade, THREE.MeshStandardMaterial>
  for (const f of FACADES) walls[f] = comesIn(new THREE.MeshStandardMaterial({ map: facadeTexture(f), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), clock)
  // roofs win a near tie with whatever they cross at a shallow angle (the map's ground, bumped up over towns in its
  // data; a neighbour's roof): from a distance the two are too close in depth to tell apart, and the roof flickered
  // (a constant nudge only: one scaled by the slope pushed roofs through the walls next to them at a glancing angle)
  const roofs = comesIn(new THREE.MeshStandardMaterial({ map: roofTexture(), vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 }), clock)
  return { walls, roofs, clock }
}

/** How many buildings are still short of a piece, its tile not in yet. */
export const unfinished = (footprints: readonly Footprint[]): number => footprints.filter((fp) => fp.parts.some((p) => p.open)).length

/** The building outlines in a box (west, south, east, north), each building once; null while the map's tiles are still on the way. */
export function footprintsIn(map: MapLibre, box: Box): Footprint[] | null {
  const found = featuresNear(map, 'building', box)
  if (!found) return null
  const pieces: Piece[] = []
  for (const f of found) {
    const p = f.properties ?? {}
    if (p.hide_3d) continue
    const g = f.geometry
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
    const { _z: z, _x: x, _y: y } = f as unknown as { _z?: number; _x?: number; _y?: number }
    const tile: Piece['tile'] = z === undefined || x === undefined || y === undefined ? null : [z, x, y]
    for (const rings of polys) {
      const b = boundsOf(rings[0] ?? [])
      // a big tile holds thousands of outlines: only those reaching into the box are worth cutting and joining
      if ((rings[0]?.length ?? 0) < 4 || b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) continue
      pieces.push({ id: f.id, tile, rings, height: Number(p.render_height) || 7, minHeight: Number(p.render_min_height) || 0 })
    }
  }
  return joinPieces(pieces)
}

/** The box around a ring: west, south, east, north. */
const boundsOf = (ring: readonly number[][]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x = 0, y = 0] of ring) {
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], y)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], y)
  }
  return b
}

type Tile = [number, number, number]
/** Whether tile a holds tile b (a coarser tile, b inside it). */
const holds = (a: Tile, b: Tile) => a[0] < b[0] && b[1] >> (b[0] - a[0]) === a[1] && b[2] >> (b[0] - a[0]) === a[2]

/** The finest tiles the map's data comes in: smaller ones are cut from these. */
const DATA_ZOOM = 14
const dataTile = ([z, x, y]: Tile) => (z <= DATA_ZOOM ? `${z}/${x}/${y}` : `${DATA_ZOOM}/${x >> (z - DATA_ZOOM)}/${y >> (z - DATA_ZOOM)}`)
/** Whether two pieces can be of one outline: an id is only good within one of the map's own tiles, so over its edge the height has to say. */
const oneFeature = (a: Piece, b: Piece) => {
  if (a.tile && b.tile && dataTile(a.tile) !== dataTile(b.tile)) return a.height === b.height && a.minHeight === b.minHeight
  return a.id === b.id
}

/** Where a cut piece meets its tile's edge: which edge line (x or y, and its value), and from where to where along it. */
interface Seam {
  axis: 0 | 1
  at: number
  from: number
  to: number
}
const seamsOf = (rings: readonly number[][][], [w, s, e, n]: Box): Seam[] => {
  const out: Seam[] = []
  for (const ring of rings)
    for (let i = 0; i < ring.length - 1; i++) {
      const [ax = 0, ay = 0] = ring[i]!
      const [bx = 0, by = 0] = ring[i + 1]!
      for (const at of [w, e]) if (ax === at && bx === at && ay !== by) out.push({ axis: 0, at, from: Math.min(ay, by), to: Math.max(ay, by) })
      for (const at of [s, n]) if (ay === at && by === at && ax !== bx) out.push({ axis: 1, at, from: Math.min(ax, bx), to: Math.max(ax, bx) })
    }
  return out
}
/** How much of a seam other pieces must meet for it to be inside the building. */
const CARRIED_ON = 0.9
/** The share of a seam that other pieces meet along. */
const carriedOn = (p: Seam, others: readonly Seam[]) => others.reduce((sum, q) => sum + (p.axis === q.axis && p.at === q.at ? Math.max(0, Math.min(p.to, q.to) - Math.max(p.from, q.from)) : 0), 0) / (p.to - p.from)
const meet = (a: readonly Seam[], b: readonly Seam[]) => a.some((p) => b.some((q) => p.axis === q.axis && p.at === q.at && Math.min(p.to, q.to) > Math.max(p.from, q.from)))

/**
 * Each building once, from the outlines the map's tiles hold. Up close the
 * map cuts its data into small tiles (zoom 20 is 25 m across), each with its
 * own cut of every outline touching it, running a margin past the tile's edge;
 * a tile and a smaller one inside it can both be loaded. Built as they come,
 * that's several buildings in one place, their walls and roofs fighting, and
 * a roof for every cut piece. So the outlines are read from one layer of
 * tiles (the coarsest loaded at each place), trimmed to their tile's exact
 * edges, and the pieces of one outline that meet along a tile edge are put
 * back together.
 *
 * The map's ids don't tell buildings apart: it merges every building of one
 * height in a tile into a single feature, so an id is often hundreds of
 * buildings (and a terrace, its houses touching, comes as one outline).
 */
export function joinPieces(pieces: readonly Piece[]): Footprint[] {
  const tiles = new Map<string, Tile>()
  for (const pc of pieces) if (pc.tile) tiles.set(pc.tile.join('/'), pc.tile)
  const all = [...tiles.values()]
  const read = new Set(all.filter((t) => !all.some((a) => holds(a, t))).map((t) => t.join('/')))

  interface Cut {
    piece: Piece
    rings: number[][][]
    /** The tile it was trimmed to, and where it meets that tile's edges; none when it lay inside it. */
    cut?: Box
    seams: Seam[]
  }
  const cuts: Cut[] = []
  const seen = new Set<string>()
  for (const pc of pieces) {
    const where = pc.tile?.join('/')
    if (where !== undefined && !read.has(where)) continue
    // the same outline twice from one tile (a tile in two of the map's caches); two features with one outline both
    // go on, to be made one building, the taller (mergeTwins)
    const [x0 = 0, y0 = 0] = pc.rings[0]![0]!
    const key = `${where}:${String(pc.id)}:${x0},${y0},${pc.rings[0]!.length}`
    if (seen.has(key)) continue
    seen.add(key)
    if (!pc.tile) {
      cuts.push({ piece: pc, rings: pc.rings, seams: [] })
      continue
    }
    const box = tileBox(...pc.tile)
    const b = boundsOf(pc.rings[0]!)
    if (b[0] >= box[0] && b[2] <= box[2] && b[1] >= box[1] && b[3] <= box[3]) {
      cuts.push({ piece: pc, rings: pc.rings, seams: [] })
      continue
    }
    const outer = clipRing(pc.rings[0]!, box)
    if (outer.length < 4) continue
    const rings = [
      outer,
      ...pc.rings
        .slice(1)
        .map((r) => clipRing(r, box))
        .filter((r) => r.length >= 4),
    ]
    cuts.push({ piece: pc, rings, cut: box, seams: seamsOf(rings, box) })
  }

  // pieces of one outline: cut from the same feature in neighbouring tiles, and meeting along the edge between them
  const parent = cuts.map((_, i) => i)
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)))
  const edged = cuts.map((c, i) => i).filter((i) => cuts[i]!.seams.length > 0)
  for (const [k, i] of edged.entries())
    for (const j of edged.slice(k + 1)) {
      const a = cuts[i]!
      const b = cuts[j]!
      if (oneFeature(a.piece, b.piece) && a.cut !== b.cut && meet(a.seams, b.seams)) parent[root(i)] = root(j)
    }
  const groups = new Map<number, Cut[]>()
  for (const [i, c] of cuts.entries()) {
    const r = root(i)
    const g = groups.get(r)
    if (g) g.push(c)
    else groups.set(r, [c])
  }

  const out: Footprint[] = []
  for (const group of groups.values()) {
    const joined = group.length > 1
    // each building its own look, the same however the tiles cut it: from its south-west corner alone (its feature's id
    // changes with the tile it's read from, and a house changed colour as the rider came nearer)
    const b = boundsOf(group.flatMap((c) => c.rings[0]!))
    const seed = Math.abs(Math.round(b[0] * 1e5) * 7919 + Math.round(b[1] * 1e5) * 104729) % 2_147_483_647
    out.push({
      // a piece's walls along its tile's edge are inside the building only where another piece carries on
      parts: group.map((c): Part => {
        if (!joined || !c.cut) return { rings: c.rings }
        const others = group.filter((o) => o !== c).flatMap((o) => o.seams)
        const open = c.seams.filter((q) => carriedOn(q, others) < CARRIED_ON)
        return { rings: c.rings, cut: c.cut, ...(open.length > 0 ? { open } : {}) }
      }),
      height: Math.max(...group.map((c) => c.piece.height)),
      minHeight: Math.min(...group.map((c) => c.piece.minHeight)),
      seed,
    })
  }
  return mergeTwins(out)
}

/**
 * One building where the map has two in the same place: a building and a part of it with the same outline, or the
 * same house twice. Built as they came, two roofs (each pitched its own way) started from the same eaves and fought
 * over the same few centimetres, flickering. The twin's heights are taken into the one kept.
 */
/** How much of their two boxes two buildings must share to be one (the shared area over the area they cover). */
const TWIN_OVERLAP = 0.8

function mergeTwins(footprints: Footprint[]): Footprint[] {
  const boxes = footprints.map((fp) => boundsOf(fp.parts.flatMap((p) => p.rings[0]!)))
  const cell = (b: Box) => `${Math.round(((b[0] + b[2]) / 2) * 1e4)},${Math.round(((b[1] + b[3]) / 2) * 1e4)}`
  const grid = new Map<string, number[]>()
  const gone = new Set<number>()
  for (const [i, b] of boxes.entries()) {
    const [cx, cy] = cell(b).split(',').map(Number) as [number, number]
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (gone.has(j)) continue
          const o = boxes[j]!
          const w = Math.min(b[2], o[2]) - Math.max(b[0], o[0])
          const h = Math.min(b[3], o[3]) - Math.max(b[1], o[1])
          if (w <= 0 || h <= 0) continue
          const both = w * h
          const either = (b[2] - b[0]) * (b[3] - b[1]) + (o[2] - o[0]) * (o[3] - o[1]) - both
          if (both / either < TWIN_OVERLAP) continue
          const kept = footprints[j]!
          const twin = footprints[i]!
          // one on top of the other (a tower's floors in parts) don't fight: only those sharing heights do
          if (twin.minHeight >= kept.height || kept.minHeight >= twin.height) continue
          kept.height = Math.max(kept.height, twin.height)
          kept.minHeight = Math.min(kept.minHeight, twin.minHeight)
          gone.add(i)
        }
    if (gone.has(i)) continue
    const key = cell(b)
    const list = grid.get(key)
    if (list) list.push(i)
    else grid.set(key, [i])
  }
  return footprints.filter((_, i) => !gone.has(i))
}

/** A ring cut to a box (Sutherland-Hodgman): closed, with the points where it crosses the box's edges exactly on them; empty if nothing is left. */
export function clipRing(ring: readonly number[][], [w, s, e, n]: Box): number[][] {
  let pts = ring.slice(0, -1).map(([x = 0, y = 0]) => [x, y])
  const inside = (p: number[], k: number) => (k === 0 ? p[0]! >= w : k === 1 ? p[0]! <= e : k === 2 ? p[1]! >= s : p[1]! <= n)
  const cross = (a: number[], b: number[], k: number): number[] => {
    const [ax = 0, ay = 0] = a
    const [bx = 0, by = 0] = b
    if (k < 2) {
      const x = k === 0 ? w : e
      return [x, ay + ((x - ax) / (bx - ax)) * (by - ay)]
    }
    const y = k === 2 ? s : n
    return [ax + ((y - ay) / (by - ay)) * (bx - ax), y]
  }
  for (let k = 0; k < 4 && pts.length > 0; k++) {
    const next: number[][] = []
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i]!
      const prev = pts[(i + pts.length - 1) % pts.length]!
      if (inside(cur, k)) {
        if (!inside(prev, k)) next.push(cross(prev, cur, k))
        next.push(cur)
      } else if (inside(prev, k)) next.push(cross(prev, cur, k))
    }
    pts = next
  }
  return pts.length >= 3 ? [...pts, pts[0]!] : []
}

/** Whether a wall from a to b runs along one edge of the tile a piece was cut to: inside the building, so not built. */
const alongCut = (a: number[], b: number[], [w, s, e, n]: Box) => (a[0] === w && b[0] === w) || (a[0] === e && b[0] === e) || (a[1] === s && b[1] === s) || (a[1] === n && b[1] === n)

/** How far a tent roof's corners may stand out past the walls', m. */
const TENT_CORNER_M = 1.3

/** Whether a wall of a piece is inside the building: along its tile's edge, where another piece carries on. */
const insideBuilding = (part: Part, a: number[], b: number[]) =>
  !!part.cut &&
  alongCut(a, b, part.cut) &&
  !part.open?.some((q) => a[q.axis] === q.at && b[q.axis] === q.at && Math.min(a[1 - q.axis]!, b[1 - q.axis]!) === q.from && Math.max(a[1 - q.axis]!, b[1 - q.axis]!) === q.to)

const GRID_DEG = 0.0005
const M_PER_DEG_LAT = 111_319.49

/**
 * Whether a spot is inside a building or within `marginM` of its box: for keeping trees (a crown is a few metres
 * across) out of walls and roofs, where the map's woods run over a building in a park.
 */
export function nearBuildings(footprints: readonly Footprint[], marginM: number): (lon: number, lat: number) => boolean {
  const cells = new Map<string, Box[]>()
  for (const fp of footprints)
    for (const part of fp.parts) {
      const [w, s, e, n] = boundsOf(part.rings[0]!)
      const dLat = marginM / M_PER_DEG_LAT
      const dLon = marginM / (M_PER_DEG_LAT * Math.cos((((s + n) / 2) * Math.PI) / 180))
      const box: Box = [w - dLon, s - dLat, e + dLon, n + dLat]
      for (let x = Math.floor(box[0] / GRID_DEG); x <= Math.floor(box[2] / GRID_DEG); x++)
        for (let y = Math.floor(box[1] / GRID_DEG); y <= Math.floor(box[3] / GRID_DEG); y++) {
          const key = `${x},${y}`
          const list = cells.get(key)
          if (list) list.push(box)
          else cells.set(key, [box])
        }
    }
  return (lon, lat) => (cells.get(`${Math.floor(lon / GRID_DEG)},${Math.floor(lat / GRID_DEG)}`) ?? []).some((b) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3])
}

/** The tightest rectangle around some points: its centre, long axis, and half-length and half-width. */
export function minRect(pts: [number, number][]) {
  let best: { area: number; u: [number, number]; v: [number, number]; c: [number, number]; hl: number; hw: number } | null = null
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!
    const [bx, bz] = pts[i + 1]!
    const len = Math.hypot(bx - ax, bz - az)
    if (len < 0.5) continue
    const u: [number, number] = [(bx - ax) / len, (bz - az) / len]
    const v: [number, number] = [-u[1], u[0]]
    let a0 = Infinity
    let a1 = -Infinity
    let b0 = Infinity
    let b1 = -Infinity
    for (const [x, z] of pts) {
      const a = x * u[0] + z * u[1]
      const b = x * v[0] + z * v[1]
      a0 = Math.min(a0, a)
      a1 = Math.max(a1, a)
      b0 = Math.min(b0, b)
      b1 = Math.max(b1, b)
    }
    const area = (a1 - a0) * (b1 - b0)
    if (!best || area < best.area) {
      const ca = (a0 + a1) / 2
      const cb = (b0 + b1) / 2
      best = { area, u, v, c: [ca * u[0] + cb * v[0], ca * u[1] + cb * v[1]], hl: (a1 - a0) / 2, hw: (b1 - b0) / 2 }
    }
  }
  if (best && best.hw > best.hl) return { ...best, u: best.v, v: [-best.u[0], -best.u[1]] as [number, number], hl: best.hw, hw: best.hl }
  return best
}

const areaOf = (pts: [number, number][]) => {
  let a = 0
  for (let i = 0; i < pts.length - 1; i++) a += pts[i]![0] * pts[i + 1]![1] - pts[i + 1]![0] * pts[i]![1]
  return Math.abs(a / 2)
}

class Mesh {
  readonly pos: number[] = []
  readonly uv: number[] = []
  readonly col: number[] = []
  readonly born: number[] = []
  /** When the building being built was first seen. */
  now = 0
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, uv: [number, number, number, number, number, number], color: THREE.Color): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    this.uv.push(...uv)
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b)
    this.born.push(this.now, this.now, this.now)
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('born', new THREE.Float32BufferAttribute(this.born, 1))
    g.computeVertexNormals()
    return g
  }
}

export interface TownOptions {
  /** When a building was first seen, on the materials' clock, s: it fades in from then (long ago when not given). */
  bornAt?: (fp: Footprint) => number
  /** How far a spot in the scene is from the journey's road, m: the walls facing it can have shops in them. */
  offRoad?: (x: number, z: number) => number
}

/**
 * Walls and roofs for these outlines, as two meshes' worth of geometry.
 * `toLocal` puts [lon, lat] at a height into the scene (metres); `ground` is
 * the drawn terrain height there, or null if it hasn't loaded (that building
 * is left for the next pass, and counted in `missing`). A building in the
 * way of the road (`inTheWay`) is left out altogether.
 */
export function buildTown(
  footprints: readonly Footprint[],
  toLocal: (lon: number, lat: number, ele: number) => THREE.Vector3,
  ground: (lon: number, lat: number) => number | null,
  /** Whether an outline (in scene metres) is too close to the road, or across it: that building is left out. */
  inTheWay: (ring: readonly THREE.Vector3[]) => boolean = () => false,
  { bornAt = () => -1e6, offRoad = () => Infinity }: TownOptions = {},
): { walls: Record<Facade, THREE.BufferGeometry>; roofs: THREE.BufferGeometry; missing: number } {
  const byFacade = Object.fromEntries(FACADES.map((f) => [f, new Mesh()])) as Record<Facade, Mesh>
  const roofs = new Mesh()
  let missing = 0
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  // something under a part that starts high up: another building or part, reaching up to it, under its middle
  const supported = (fp: Footprint) => {
    const [w, s, e, n] = boundsOf(fp.parts.flatMap((p) => p.rings[0]!))
    const [cx, cy] = [(w + e) / 2, (s + n) / 2]
    return footprints.some((o) => o !== fp && o.height >= fp.minHeight - 2 && o.parts.some((p) => insideRing(cx, cy, p.rings[0]!)))
  }

  for (const fp of footprints) {
    if (fp.minHeight > FLOATING_M && !supported(fp)) continue
    const outer = fp.parts[0]!.rings[0]!
    const parts = fp.parts.map((part) => ({ ...part, local: part.rings.map((r) => r.map(([lon = 0, lat = 0]) => toLocal(lon, lat, 0))) }))
    if (parts.some((part) => inTheWay(part.local[0]!))) continue
    // the ground at its corners (a few are enough): the walls go down to the lowest, and the height is
    // counted from the highest, so on a slope the uphill side shows the whole house and the downhill
    // side a storey more, as real ones do, rather than the uphill floors being buried in the hill
    let low = Infinity
    let high = -Infinity
    let sum = 0
    let count = 0
    corners: for (const part of fp.parts) {
      const ring = part.rings[0]!
      const step = Math.max(1, Math.floor(ring.length / 6))
      for (let i = 0; i < ring.length; i += step) {
        const [lon = 0, lat = 0] = ring[i]!
        const e = ground(lon, lat)
        if (e === null) {
          low = Infinity
          break corners
        }
        low = Math.min(low, e)
        sum += e
        count++
        high = Math.max(high, e)
      }
    }
    if (!Number.isFinite(low)) {
      missing++
      continue
    }
    {
      const [w, s, e, n] = boundsOf(fp.parts.flatMap((p) => p.rings[0]!))
      const [cx, cy] = [(w + e) / 2, (s + n) / 2]
      const mx = M_PER_DEG_LAT * Math.cos((cy * Math.PI) / 180)
      const r = Math.hypot(((e - w) / 2) * mx, ((n - s) / 2) * M_PER_DEG_LAT) + RING_M
      const ring: number[] = []
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        const g = ground(cx + (Math.cos(a) * r) / mx, cy + (Math.sin(a) * r) / M_PER_DEG_LAT)
        if (g !== null) ring.push(g)
      }
      ring.sort((a, b) => a - b)
      if (ring.length >= 4 && sum / count - ring[ring.length >> 1]! > ON_ITS_ROOF_M) {
        // the street: low in the ring, where it's least likely to be another building's roof
        low = ring[ring.length >> 2]!
        high = low
      }
    }
    const [lon0 = 0, lat0 = 0] = outer[0]!
    const style = STYLES[regionAt(lon0, lat0, low)]
    // a shade of its own too, so two of one colour side by side still differ
    const wall = new THREE.Color(pick(style.walls, hash(fp.seed))).multiplyScalar(0.93 + hash(fp.seed + 21) * 0.09)
    const plinth = new THREE.Color(pick(style.plinths, hash(fp.seed + 22)))
    const wood = new THREE.Color(pick(TIMBER, hash(fp.seed + 8)))
    const born = bornAt(fp)
    roofs.now = born
    for (const f of FACADES) byFacade[f].now = born
    const uphill = Math.min(high, low + MAX_STEP_M)
    // a part that starts up in the air (over a passage, say) is counted from the same uphill ground as the top
    const base = fp.minHeight > 0 ? uphill + fp.minHeight : low
    const top = uphill + Math.max(fp.height, fp.minHeight + 2.5)
    const y0 = toLocal(outer[0]![0]!, outer[0]![1]!, fp.minHeight > 0 ? base : base - SINK_M).y
    const y1 = toLocal(outer[0]![0]!, outer[0]![1]!, top).y
    const yGround = toLocal(outer[0]![0]!, outer[0]![1]!, low).y
    // the windows line up from the ground floor up, in whole floors: the height shared out evenly among as many
    // as fit, so no row of windows is cut off at the eaves
    const storeys = Math.max(1, Math.round((y1 - yGround) / FLOOR_M))
    const vAt = (y: number) => ((y - yGround) / (y1 - yGround)) * storeys

    // a building in pieces is measured whole: its area all its pieces', its rectangle around all of them
    const flats = parts.map((part) => part.local[0]!.map((p): [number, number] => [p.x, p.z]))
    const area = flats.reduce((sum, f) => sum + areaOf(f), 0)
    const rect = minRect(flats.flat())
    const small = area < HOUSE_AREA_M2 && fp.height <= HOUSE_TALL_M
    const block = !small && (style.blocksPitched || low >= MOUNTAIN_M) && fp.height <= BLOCK_TALL_M
    const shape: RoofPart[] = parts.map((part) => ({
      rings: part.local.map((ring) => ring.map((p): Pt => [p.x, p.z])),
      ...(part.cut ? { cut: (r: number, i: number) => insideBuilding(part, part.rings[r]![i]!, part.rings[r]![i + 1]!) } : {}),
    }))
    // its wings, each to have a gable roof; or, for a house with slanting walls, one tent of a roof over it all
    let wings: RoofRect[] | null = small || block ? roofRects(shape) : null
    if (wings && 2 * Math.max(...wings.map((w) => w.hw)) > BLOCK_WIDE_M) wings = null
    const tent = !wings && small && parts.length === 1 && parts[0]!.rings.length === 1 ? tentOver(shape[0]!.rings[0]!) : null
    const pitched = !!wings || !!tent
    // big and tall: offices and flats in modern bands; houses: shutters or sash windows; the rest: old-town pairs or sash
    const r = hash(fp.seed + 11)
    const shutters: Facade = hash(fp.seed + 23) < style.brown ? 'brown' : 'shutters'
    const facade: Facade = !pitched && (fp.height > 20 || area > 1500) ? (r < 0.6 ? 'ribbon' : 'framed') : small ? (r < 0.6 ? shutters : 'framed') : r < 0.4 ? 'tall' : r < 0.7 ? shutters : 'framed'
    const chalet = pitched && storeys > 1 && hash(fp.seed + 24) < style.timber
    // where the timber floors start: over the ground floor of a low house, over the second of a taller one
    const yTimber = chalet ? yGround + ((y1 - yGround) * (storeys > 2 && hash(fp.seed + 25) < 0.6 ? storeys - 1 : 1)) / storeys : y1
    const yFoot = fp.minHeight > 0 ? y0 : yGround + PLINTH_M
    const yShop = yGround + (y1 - yGround) / storeys
    const shops = fp.minHeight === 0 && area > 90 && storeys > 1 && hash(fp.seed + 26) < 0.42
    const bayM = 2.7 + hash(fp.seed + 27) * 1.3
    /** A length of wall between two heights, its windows lined up with the floors. */
    const band = (a: THREE.Vector3, b: THREE.Vector3, from: number, to: number, kind: Facade, bays: number, colour: THREE.Color) => {
      if (to - from < 0.01) return
      const lo = vAt(from)
      const hi = vAt(to)
      byFacade[kind].tri(v(a.x, from, a.z), v(b.x, from, b.z), v(b.x, to, b.z), bays === 0 ? PLASTER_UV : [0, lo, bays, lo, bays, hi], colour)
      byFacade[kind].tri(v(a.x, from, a.z), v(b.x, to, b.z), v(a.x, to, a.z), bays === 0 ? PLASTER_UV : [0, lo, bays, hi, 0, hi], colour)
    }

    for (const part of parts)
      for (const [r, ring] of part.local.entries()) {
        const raw = part.rings[r]!
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i]!
          const b = ring[i + 1]!
          const len = Math.hypot(b.x - a.x, b.z - a.z)
          if (len < 0.05 || insideBuilding(part, raw[i]!, raw[i + 1]!)) continue
          // whole windows along each wall, spaced evenly (none cut at a corner); a scrap of wall too short for one is plain
          const bays = Math.round(len / bayM)
          band(a, b, y0, Math.min(yFoot, y1), facade, 0, plinth)
          const shop = shops && len > 5 && offRoad((a.x + b.x) / 2, (a.z + b.z) / 2) < SHOP_OFF_M
          const from = shop ? Math.min(yShop, yTimber) : yFoot
          if (shop) band(a, b, yFoot, from, 'shop', Math.max(1, Math.round(len / 4.2)), wall)
          band(a, b, from, yTimber, facade, bays, wall)
          band(a, b, yTimber, y1, 'timber', bays, wood)
        }
      }

    /** A strip of plain colour from a to b, `deep` down. */
    const strip = (a: THREE.Vector3, b: THREE.Vector3, deep: THREE.Vector3, colour: THREE.Color) => {
      const c = a.clone().add(deep)
      const d = b.clone().add(deep)
      roofs.tri(a, b, d, PLAIN_ROOF_UV, colour)
      roofs.tri(a, d, c, PLAIN_ROOF_UV, colour)
    }
    /** An upright box from its four top corners, going `deep` down. */
    const box = (c: readonly THREE.Vector3[], deep: THREE.Vector3, colour: THREE.Color) => {
      for (let i = 0; i < 4; i++) strip(c[i]!, c[(i + 1) % 4]!, deep, colour)
      roofs.tri(c[0]!, c[1]!, c[2]!, PLAIN_ROOF_UV, colour)
      roofs.tri(c[0]!, c[2]!, c[3]!, PLAIN_ROOF_UV, colour)
    }
    if (wings) {
      const main = wings[0]!
      const r = hash(fp.seed + 3)
      const pitch = (small ? style.pitch[0] + r * style.pitch[1] : 14 + r * 6) * (Math.PI / 180)
      const overhang = small ? style.overhangM : Math.min(BLOCK_OVERHANG_M, style.overhangM * 1.5)
      const roof = new THREE.Color(pick(style.roofs, hash(fp.seed + 5))).multiplyScalar(0.92 + hash(fp.seed + 6) * 0.16)
      const timberEnds = chalet || hash(fp.seed + 7) < style.timber
      const trim = timberEnds ? wood.clone().multiplyScalar(0.8) : TRIM
      const at = (w: RoofRect, along: number, across: number, y: number) => v(w.c[0] + w.u[0] * along + w.v[0] * across, y, w.c[1] + w.u[1] * along + w.v[1] * across)
      /** An upright box standing in the main roof's own axes: its middle, its half sizes, and from where to where. */
      const upright = (along: number, across: number, halfL: number, halfW: number, from: number, to: number, colour: THREE.Color) => {
        const c = [at(main, along - halfL, across - halfW, to), at(main, along + halfL, across - halfW, to), at(main, along + halfL, across + halfW, to), at(main, along - halfL, across + halfW, to)]
        box(c, v(0, from - to, 0), colour)
      }
      /** Whether the air is clear on a side of the main wing, rather than another wing standing there. */
      const open = (along: number, across: number) => {
        const p = at(main, along, across, 0)
        return !insideParts(p.x, p.z, shape)
      }
      const ridge = y1 + Math.tan(pitch) * main.hw
      // a chimney near one end of the ridge, with a lip round its top
      if (small && hash(fp.seed + 9) < 0.8 && fp.minHeight === 0) {
        const along = (hash(fp.seed + 10) < 0.5 ? -1 : 1) * main.hl * 0.55
        const brick = new THREE.Color(pick(CHIMNEYS, hash(fp.seed + 12)))
        upright(along, main.hw * 0.18, 0.32, 0.27, y1, ridge + 0.75, brick)
        upright(along, main.hw * 0.18, 0.4, 0.35, ridge + 0.75, ridge + 0.87, brick.clone().multiplyScalar(0.7))
      }
      const first = hash(fp.seed + 13) < 0.5 ? -1 : 1
      const side = open(0, first * (main.hw + 0.8)) ? first : -first
      const clear = open(0, side * (main.hw + 0.8))
      // a door in the middle of a long side
      if (small && fp.minHeight === 0 && main.hl > 2.5 && clear) {
        const door = new THREE.Color(pick(DOORS, hash(fp.seed + 14)))
        // the ground by the door: on a slope, the door is on whichever floor meets it
        const foot = toLocal(outer[0]![0]!, outer[0]![1]!, (low + uphill) / 2).y
        upright(0, side * main.hw, 0.6, 0.05, foot - 0.6, foot + 2.16, TRIM)
        upright(0, side * main.hw, 0.48, 0.08, foot - 0.6, foot + 2.05, door)
      }
      // balconies along the same side, one a floor above the ground floor, some with flowers along the rail
      if (clear && fp.minHeight === 0 && storeys > 1 && main.hl > 3 && hash(fp.seed + 28) < style.balcony) {
        const half = main.hl * (0.55 + hash(fp.seed + 29) * 0.3)
        const planks = wood.clone().multiplyScalar(0.85)
        const flowers = hash(fp.seed + 30) < 0.5
        const mid = side * (main.hw + BALCONY_M / 2)
        const edge = side * (main.hw + BALCONY_M)
        if (open(half, mid) && open(-half, mid))
          for (let floor = 1; floor < Math.min(storeys, 5); floor++) {
            const y = yGround + ((y1 - yGround) * floor) / storeys
            upright(0, mid, half, BALCONY_M / 2, y - 0.12, y + 0.04, planks)
            upright(0, edge, half, 0.04, y + 0.18, y + BALCONY_RAIL_M, wood)
            for (const end of [-half, half]) upright(end, mid, 0.04, BALCONY_M / 2, y + 0.18, y + BALCONY_RAIL_M, wood)
            if (flowers) {
              upright(0, edge + side * 0.1, half * 0.92, 0.09, y + BALCONY_RAIL_M - 0.2, y + BALCONY_RAIL_M + 0.02, LEAVES)
              upright(0, edge + side * 0.1, half * 0.88, 0.11, y + BALCONY_RAIL_M + 0.02, y + BALCONY_RAIL_M + 0.14, GERANIUMS)
            }
          }
      }
      for (const [k, w] of wings.entries()) {
        // a gable roof along each wing, the ends walled up to the ridge; each a hair lower than the last, so two that
        // lie in one plane don't flicker
        const eaves = y1 - k * 0.025
        const top = eaves + Math.tan(pitch) * w.hw
        const L = w.hl + overhang
        const W = w.hw + overhang
        const drop = Math.tan(pitch) * overhang
        for (const s of [-1, 1]) {
          const e0 = at(w, -L, s * W, eaves - drop)
          const e1 = at(w, L, s * W, eaves - drop)
          const r1 = at(w, L, 0, top)
          const r0 = at(w, -L, 0, top)
          const across = (2 * L) / TILES_M
          const down = Math.hypot(W, top - (eaves - drop)) / TILES_M
          roofs.tri(e0, e1, r1, [0, 0, across, 0, across, down], roof)
          roofs.tri(e0, r1, r0, [0, 0, across, down, 0, down], roof)
          // the roof has a thickness: a board along the eaves, and one up each end
          const deep = v(0, -ROOF_DEEP_M, 0)
          strip(e0, e1, deep, trim)
          strip(e0, r0, deep, trim)
          strip(e1, r1, deep, trim)
          // the gable: a triangle of wall at each end, under the ridge (plain: the window grid would be cut on the slant)
          const end = s * w.hl
          byFacade[facade].tri(at(w, end, -w.hw, eaves), at(w, end, w.hw, eaves), at(w, end, 0, top), PLASTER_UV, timberEnds ? wood : wall)
        }
      }
    } else if (tent) {
      // up from every wall to one point
      const roof = new THREE.Color(pick(style.roofs, hash(fp.seed + 5))).multiplyScalar(0.92 + hash(fp.seed + 6) * 0.16)
      const tan = Math.tan(((style.pitch[0] + hash(fp.seed + 3) * style.pitch[1]) * Math.PI) / 180)
      const top = v(tent.c[0], y1 + Math.min(5, tan * tent.reach), tent.c[1])
      // the eaves go out from that point, so a sharp far corner goes out the most: over a thin wedge it was metres
      const far = Math.max(...parts[0]!.local[0]!.map((p) => Math.hypot(p.x - tent.c[0], p.z - tent.c[1])))
      const out = 1 + Math.min(style.overhangM / tent.reach, TENT_CORNER_M / far)
      const drop = (top.y - y1) * (out - 1)
      const ring = parts[0]!.local[0]!
      const eave = (p: THREE.Vector3) => v(tent.c[0] + (p.x - tent.c[0]) * out, y1 - drop, tent.c[1] + (p.z - tent.c[1]) * out)
      for (let i = 0; i < ring.length - 1; i++) {
        const a = eave(ring[i]!)
        const b = eave(ring[i + 1]!)
        const across = a.distanceTo(b) / TILES_M
        roofs.tri(a, b, top, [0, 0, across, 0, across / 2, a.distanceTo(top) / TILES_M], roof)
        strip(a, b, v(0, -ROOF_DEEP_M, 0), TRIM)
      }
    } else {
      // a flat roof, a touch above the walls (a piece at a time: they meet edge to edge)
      const roof = new THREE.Color(pick(FLAT_ROOFS, hash(fp.seed + 5)))
      const rim = wall.clone().multiplyScalar(0.86)
      const up = v(0, PARAPET_M, 0)
      for (const part of parts) {
        const { local, rings } = part
        for (const [r, ring] of local.entries())
          for (let i = 0; i < ring.length - 1; i++) {
            if (insideBuilding(part, rings[r]![i]!, rings[r]![i + 1]!)) continue
            strip(v(ring[i]!.x, y1, ring[i]!.z), v(ring[i + 1]!.x, y1, ring[i + 1]!.z), up, rim)
          }
        const contour = local[0]!.slice(0, -1).map((p) => new THREE.Vector2(p.x, p.z))
        const holes = local.slice(1).map((h) => h.slice(0, -1).map((p) => new THREE.Vector2(p.x, p.z)))
        const all = [...contour, ...holes.flat()]
        for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, holes)) {
          const a = all[i!]!
          const b = all[j!]!
          const c = all[k!]!
          roofs.tri(v(a.x, y1 + 0.05, a.y), v(b.x, y1 + 0.05, b.y), v(c.x, y1 + 0.05, c.y), PLAIN_ROOF_UV, roof)
        }
      }
      // a stair head on a big one, where all of it stands on the roof
      if (rect && area > STAIR_HEAD_AREA_M2) {
        const along = (hash(fp.seed + 15) - 0.5) * rect.hl
        const at = (a: number, b: number) => v(rect.c[0] + rect.u[0] * a + rect.v[0] * b, y1 + 2.4, rect.c[1] + rect.u[1] * a + rect.v[1] * b)
        const c = [at(along - 2, -1.4), at(along + 2, -1.4), at(along + 2, 1.4), at(along - 2, 1.4)]
        const on = (p: THREE.Vector3) => flats.some((f) => insideRing(p.x, p.z, f)) && !parts.some((part) => part.local.slice(1).some((h) => insideRing(p.x, p.z, h.map((q) => [q.x, q.z]))))
        if (c.every(on)) box(c, v(0, -2.4, 0), rim)
      }
    }
  }
  const walls = Object.fromEntries(FACADES.map((f) => [f, byFacade[f].geometry()])) as Record<Facade, THREE.BufferGeometry>
  return { walls, roofs: roofs.geometry(), missing }
}
