import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildTown, clipRing, FACADES, joinPieces, nearBuildings, unfinished, type Footprint, type Piece } from './buildings'
import { tileBox } from './features'

const M_PER_DEG = 111_319.49
// a flat world in metres around (0, 0): x east, y up, z south
const toLocal = (lon: number, lat: number, ele: number) => new THREE.Vector3(lon * M_PER_DEG, ele, -lat * M_PER_DEG)
/** A closed square `w` m across, its south-west corner at (0, 0). */
const square = (w: number): number[][] => {
  const d = w / M_PER_DEG
  return [
    [0, 0],
    [d, 0],
    [d, d],
    [0, d],
    [0, 0],
  ]
}
const heights = (g: THREE.BufferGeometry) => {
  const p = g.getAttribute('position')
  const out: number[] = []
  for (let i = 0; i < (p?.count ?? 0); i++) out.push(p!.getY(i))
  return out
}
const wallHeights = (built: ReturnType<typeof buildTown>) => FACADES.flatMap((f) => heights(built.walls[f]))

// 25 m across: too big for a house, so it gets a flat roof and its walls stop at its height (a house's gable ends go higher)
describe('buildTown on a slope', () => {
  it('counts the height from the uphill side, with the walls going down past the downhill side', () => {
    const block: Footprint = { parts: [{ rings: [square(25)] }], height: 7, minHeight: 0, seed: 1 }
    // rising 6 m from west to east
    const built = buildTown([block], toLocal, (lon) => lon * M_PER_DEG * 0.24)
    const ys = wallHeights(built)
    expect(Math.max(...ys)).toBeCloseTo(6 + 7, 1)
    expect(Math.min(...ys)).toBeCloseTo(-3, 1)
  })

  it('stands on flat ground as tall as the map says', () => {
    const block: Footprint = { parts: [{ rings: [square(25)] }], height: 7, minHeight: 0, seed: 1 }
    const ys = wallHeights(buildTown([block], toLocal, () => 100))
    expect(Math.max(...ys)).toBeCloseTo(107, 1)
  })

  it('lets the hill take the uphill side of a building on a cliff, rather than stilting the downhill side', () => {
    const block: Footprint = { parts: [{ rings: [square(25)] }], height: 10, minHeight: 0, seed: 2 }
    // rising 30 m across it
    const ys = wallHeights(buildTown([block], toLocal, (lon) => lon * M_PER_DEG * 1.2))
    expect(Math.max(...ys)).toBeCloseTo(9 + 10, 1)
  })
})

// a house 10 m by 6 m straddling the line between two zoom-20 tiles, as the map hands it over: each tile's piece
// runs a margin past the tile's edge, and one tile's parent (zoom 19) is loaded too
describe('joinPieces', () => {
  const left = tileBox(20, 538511, 344635)
  const split = left[2]
  const lat = (left[1] + left[3]) / 2
  const dx = 5 / (M_PER_DEG * Math.cos((lat * Math.PI) / 180))
  const dy = 3 / M_PER_DEG
  const margin = 2 * dx
  const rect = (w: number, e: number) => [
    [w, lat - dy],
    [e, lat - dy],
    [e, lat + dy],
    [w, lat + dy],
    [w, lat - dy],
  ]
  const piece = (tile: [number, number, number], w: number, e: number): Piece => ({ id: 42, tile, rings: [rect(w, e)], height: 8, minHeight: 0 })
  const pieces = [piece([20, 538511, 344635], split - dx, split + margin), piece([20, 538512, 344635], split - margin, split + dx)]

  it('makes one building of its pieces, trimmed to meet at the tile edge', () => {
    const [house, ...rest] = joinPieces(pieces)
    expect(rest).toHaveLength(0)
    expect(house!.parts).toHaveLength(2)
    const xs = house!.parts.map((part) => part.rings[0]!.map(([x = 0]) => x))
    expect(Math.max(...xs[0]!)).toBe(split)
    expect(Math.min(...xs[1]!)).toBe(split)
  })

  it('keeps a piece from a tile once, and none from inside a tile that has the building already', () => {
    // the left tile's parent: it takes the left tile's place, the right tile (in the next zoom-19 tile) stays
    const parent = piece([19, 269255, 172317], split - dx, split + margin)
    const [house, ...rest] = joinPieces([...pieces, pieces[0]!, parent])
    expect(rest).toHaveLength(0)
    expect(house!.parts.map((part) => part.cut)).toEqual([tileBox(20, 538512, 344635), tileBox(19, 269255, 172317)])
  })

  it('joins a house over the edge of the map\'s own tiles, where its feature has another id each side', () => {
    // zoom 14 is the finest the map has: the smaller ones are cut from it, and 538496 is the first column of one
    const edge = tileBox(20, 538496, 344635)[0]
    const at = (tx: number, id: number, height = 8): Piece => ({ id, tile: [20, tx, 344635], rings: [rect(edge - dx, edge + dx)], height, minHeight: 0 })
    expect(joinPieces([at(538495, 1), at(538496, 2)])).toHaveLength(1)
    // not two of different heights: a house and the taller one it's built against
    expect(joinPieces([at(538495, 1), at(538496, 2, 14)])).toHaveLength(2)
    // nor two that touch within one of its tiles, where an id says which is which
    expect(joinPieces([piece([20, 538511, 344635], split - dx, split + dx), { ...piece([20, 538512, 344635], split - dx, split + dx), id: 43 }])).toHaveLength(2)
  })

  it('keeps buildings apart that the map merged into one feature', () => {
    // two houses of the same height share the feature's id: one each side of the tile edge, not touching each other there
    const north = (pc: Piece): Piece => ({ ...pc, rings: pc.rings.map((r) => r.map(([x = 0, y = 0]) => [x, y + 4 * dy])) })
    const across = [pieces[0]!, north(pieces[1]!)]
    expect(joinPieces(across)).toHaveLength(2)
    // and two in one tile
    const inOne = { ...pieces[0]!, rings: [rect(split - 3 * dx, split - 2 * dx), rect(split - 4 * dx, split - 3.5 * dx)].map((r) => r) }
    expect(
      joinPieces([
        { ...inOne, rings: [inOne.rings[0]!] },
        { ...inOne, rings: [inOne.rings[1]!] },
      ]),
    ).toHaveLength(2)
  })

  it('makes one building of two the map has in the same place, as tall as the taller', () => {
    const a: Piece = { id: 1, tile: [20, 538511, 344635], rings: [rect(split - 3 * dx, split - 2 * dx)], height: 8, minHeight: 0 }
    const b: Piece = { ...a, id: 2, height: 11 }
    const out = joinPieces([a, b])
    expect(out).toHaveLength(1)
    expect(out[0]!.height).toBe(11)
  })

  it('builds it with one pitched roof and no wall down the middle', () => {
    const toMetres = (lon: number, lat0: number, ele: number) => new THREE.Vector3((lon - split) * M_PER_DEG * Math.cos((lat * Math.PI) / 180), ele, -(lat0 - lat) * M_PER_DEG)
    const built = buildTown(joinPieces(pieces), toMetres, () => 0)
    const roof = built.roofs.getAttribute('position')!
    // two slopes of two triangles each: one roof, not one per piece
    // (the rest, its edges, chimney and door, are plain: one spot of the roof's picture for all three corners)
    const uv = built.roofs.getAttribute('uv')
    let tiled = 0
    for (let i = 0; i < roof.count; i += 3) if (uv.getX(i) !== uv.getX(i + 1) || uv.getY(i) !== uv.getY(i + 1)) tiled++
    expect(tiled).toBe(4)
    // no wall lies in the tile edge's plane (x = 0): the long walls meet there, nothing stands across the house
    let across = 0
    for (const f of FACADES) {
      const p = built.walls[f].getAttribute('position')!
      for (let i = 0; i < p.count; i += 3) if ([0, 1, 2].every((k) => Math.abs(p.getX(i + k)) < 0.01)) across++
    }
    expect(across).toBe(0)
  })
})

describe('a building with a piece still to come', () => {
  // an L over four tiles' corner, the piece in the south-east tile not in yet
  const [x, y] = [538511, 344635]
  const nw = tileBox(20, x, y)
  const [e, s] = [nw[2], nw[1]]
  const dx = 6 / (M_PER_DEG * Math.cos((s * Math.PI) / 180))
  const dy = 6 / M_PER_DEG
  const ring = [
    [e - dx, s - dy],
    [e + dx, s - dy],
    [e + dx, s + dy],
    [e - dx, s + dy],
    [e - dx, s - dy],
  ]
  const piece = (tx: number, ty: number): Piece => ({ id: 7, tile: [20, tx, ty], rings: [ring], height: 8, minHeight: 0 })
  const three = [piece(x, y), piece(x + 1, y), piece(x, y + 1)]
  const toMetres = (lon: number, lat: number, ele: number) => new THREE.Vector3((lon - e) * M_PER_DEG * Math.cos((s * Math.PI) / 180), ele, -(lat - s) * M_PER_DEG)
  /** Walls standing on a tile edge: how many triangles on each. */
  const onEdges = (pieces: Piece[]) => {
    const built = buildTown(joinPieces(pieces), toMetres, () => 0)
    let n = 0
    for (const f of FACADES) {
      const p = built.walls[f].getAttribute('position')!
      for (let i = 0; i < p.count; i += 3) for (const at of [(k: number) => p.getX(k), (k: number) => p.getZ(k)]) if ([0, 1, 2].every((k) => Math.abs(at(i + k)) < 0.01)) n++
    }
    return n
  }

  it('is walled where nothing carries on, and only there', () => {
    expect(joinPieces(three)).toHaveLength(1)
    expect(onEdges(three)).toBeGreaterThan(0)
    expect(onEdges([...three, piece(x + 1, y + 1)])).toBe(0)
    // and the layer knows to build it again when the piece comes in
    expect(unfinished(joinPieces(three))).toBe(1)
    expect(unfinished(joinPieces([...three, piece(x + 1, y + 1)]))).toBe(0)
  })

  it('has no roof reaching over the piece that is missing', () => {
    const roofs = buildTown(joinPieces(three), toMetres, () => 0).roofs.getAttribute('position')!
    let over = 0
    for (let i = 0; i < roofs.count; i++) if (roofs.getX(i) > 1.2 && roofs.getZ(i) > 1.2) over++
    expect(over).toBe(0)
  })
})

describe('a tent of a roof over a thin wedge of a house', () => {
  it('stands out past its sharp corners no further than eaves do', () => {
    const wedge = [
      [0, 0],
      [33, 0],
      [34, 7.5],
      [0, 0],
    ].map(([x = 0, y = 0]) => [x / M_PER_DEG, y / M_PER_DEG])
    for (let seed = 0; seed < 6; seed++) {
      const roofs = buildTown([{ parts: [{ rings: [wedge] }], height: 5, minHeight: 0, seed }], toLocal, () => 1200).roofs.getAttribute('position')!
      let [east, west] = [-Infinity, Infinity]
      for (let i = 0; i < roofs.count; i++) [east, west] = [Math.max(east, roofs.getX(i)), Math.min(west, roofs.getX(i))]
      expect(east).toBeLessThan(34 + 1.4)
      expect(west).toBeGreaterThan(-1.4)
    }
  })
})

describe('clipRing', () => {
  it('cuts a ring to a box, with the cut points on its edges', () => {
    const ring = [
      [-1, -1],
      [3, -1],
      [3, 1],
      [-1, 1],
      [-1, -1],
    ]
    const out = clipRing(ring, [0, 0, 2, 2])
    expect(out[0]).toEqual(out[out.length - 1])
    expect(out.slice(0, -1).sort()).toEqual(
      [
        [0, 0],
        [2, 0],
        [2, 1],
        [0, 1],
      ].sort(),
    )
  })

  it('leaves nothing of a ring outside the box', () => {
    expect(
      clipRing(
        [
          [5, 5],
          [6, 5],
          [6, 6],
          [5, 5],
        ],
        [0, 0, 2, 2],
      ),
    ).toEqual([])
  })
})

describe('nearBuildings', () => {
  // a 10 m house with its south-west corner at (0, 0)
  const near = nearBuildings([{ parts: [{ rings: [square(10)] }], height: 7, minHeight: 0, seed: 1 }], 4)
  const at = (xM: number, yM: number) => near(xM / M_PER_DEG, yM / M_PER_DEG)

  it('says so inside a building and within the margin of it', () => {
    expect(at(5, 5)).toBe(true)
    expect(at(13, 5)).toBe(true)
    expect(at(-3, -3)).toBe(true)
  })

  it('leaves the rest clear', () => {
    expect(at(15, 5)).toBe(false)
    expect(at(5, -5)).toBe(false)
    expect(at(200, 200)).toBe(false)
  })
})

describe('buildTown up in the air', () => {
  const walls = (fps: Footprint[]) => wallHeights(buildTown(fps, toLocal, () => 0)).length

  it('leaves out a part high up with nothing under it (a platform on a lattice that is not drawn)', () => {
    const platform: Footprint = { parts: [{ rings: [square(25)] }], height: 64, minHeight: 57, seed: 3 }
    expect(walls([platform])).toBe(0)
  })

  it('keeps one standing on the part below it, and one only a storey up', () => {
    const tower: Footprint = { parts: [{ rings: [square(25)] }], height: 40, minHeight: 0, seed: 4 }
    const top: Footprint = { parts: [{ rings: [square(10)] }], height: 50, minHeight: 40, seed: 5 }
    const arcade: Footprint = { parts: [{ rings: [square(10)] }], height: 12, minHeight: 4, seed: 6 }
    expect(walls([tower, top])).toBeGreaterThan(walls([tower]))
    expect(walls([arcade])).toBeGreaterThan(0)
  })
})

describe('buildTown in a town the map measured from its roofs', () => {
  it('sets a tower on the street around it, not on its own roof', () => {
    // the street is at 40 m; over the tower's footprint the map has its roof, 60 m up
    const tower: Footprint = { parts: [{ rings: [square(25)] }], height: 60, minHeight: 0, seed: 7 }
    const inside = (lon: number, lat: number) => lon >= 0 && lat >= 0 && lon <= 25 / M_PER_DEG && lat <= 25 / M_PER_DEG
    const ys = wallHeights(buildTown([tower], toLocal, (lon, lat) => (inside(lon, lat) ? 100 : 40)))
    expect(Math.min(...ys)).toBeCloseTo(40 - 3, 1)
    expect(Math.max(...ys)).toBeCloseTo(40 + 60, 1)
  })
})

describe('how a building comes into view', () => {
  it('fades each in from when it was first seen, and has the same look whatever tile it was read from', () => {
    const at = (seed: number): Footprint => ({ parts: [{ rings: [square(10)] }], height: 7, minHeight: 0, seed })
    const { roofs } = buildTown([at(1)], toLocal, () => 0, undefined, { bornAt: () => 12.5 })
    expect(roofs.getAttribute('born').getX(0)).toBe(12.5)
    const piece = (id: number): Piece => ({ id, tile: null, rings: [square(10)], height: 7, minHeight: 0 })
    expect(joinPieces([piece(3)])[0]!.seed).toBe(joinPieces([piece(99)])[0]!.seed)
  })

  it('has a shop only in a wall facing the road', () => {
    const block: Footprint = { parts: [{ rings: [square(15)] }], height: 9, minHeight: 0, seed: 1 }
    const shops = (off: number) => Array.from({ length: 12 }, (_, i) => buildTown([{ ...block, seed: i }], toLocal, () => 0, undefined, { offRoad: () => off }).walls.shop.getAttribute('position').count).reduce((a, b) => a + b, 0)
    expect(shops(8)).toBeGreaterThan(0)
    expect(shops(40)).toBe(0)
  })
})

describe('buildTown over a big block', () => {
  /** 40 m by 16 m, its south-west corner at (0, 0). */
  const slab = [
    [0, 0],
    [40, 0],
    [40, 16],
    [0, 16],
    [0, 0],
  ].map(([x = 0, y = 0]) => [x / M_PER_DEG, y / M_PER_DEG])
  const block = (ring: number[][], height = 15): Footprint => ({ parts: [{ rings: [ring] }], height, minHeight: 0, seed: 8 })
  const pitched = (g: THREE.BufferGeometry) => {
    const uv = g.getAttribute('uv')
    let n = 0
    for (let i = 0; i < uv.count; i += 3) if (uv.getX(i) !== uv.getX(i + 1) || uv.getY(i) !== uv.getY(i + 1)) n++
    return n > 0
  }

  it('gives one in a mountain village a shallow pitched roof', () => {
    const { roofs } = buildTown([block(slab)], toLocal, () => 1800)
    expect(pitched(roofs)).toBe(true)
    const ridge = Math.max(...heights(roofs))
    expect(ridge).toBeGreaterThan(1815 + 1.5)
    expect(ridge).toBeLessThan(1815 + 4)
  })

  it('keeps it flat lower down, for a tower, and where the walls slant', () => {
    const slanting = [...slab.slice(0, 2), [28 / M_PER_DEG, 22 / M_PER_DEG], ...slab.slice(3)]
    expect(pitched(buildTown([block(slab)], toLocal, () => 200).roofs)).toBe(false)
    expect(pitched(buildTown([block(slab, 45)], toLocal, () => 1800).roofs)).toBe(false)
    expect(pitched(buildTown([block(slanting)], toLocal, () => 1800).roofs)).toBe(false)
  })

  it('gives a house with a wing a gable over each, the narrower one lower', () => {
    const l = [...slab.slice(0, 2), [40 / M_PER_DEG, 6 / M_PER_DEG], [12 / M_PER_DEG, 6 / M_PER_DEG], [12 / M_PER_DEG, 16 / M_PER_DEG], ...slab.slice(3)]
    const { roofs } = buildTown([block(l)], toLocal, () => 0)
    expect(pitched(roofs)).toBe(true)
    // a ridge over the long wing, 3 m from its edge, and one over the short one, 6 m from its own
    const p = roofs.getAttribute('position')
    const over = (x: number, z: number) => Math.max(...Array.from({ length: p.count }, (_, i) => (Math.abs(p.getX(i) - x) < 1.2 && Math.abs(p.getZ(i) - z) < 0.6 ? p.getY(i) : 0)))
    expect(over(40, -3)).toBeGreaterThan(16)
    expect(over(6, -16)).toBeGreaterThan(over(40, -3) + 0.8)
  })

  it('puts a parapet round a flat roof and a stair head on it, inside its edges', () => {
    const { roofs } = buildTown([block(slab)], toLocal, () => 0)
    const ys = heights(roofs).map((y) => Math.round(y * 100) / 100)
    expect(ys).toContain(15.55)
    expect(Math.max(...ys)).toBeCloseTo(17.4, 1)
    roofs.computeBoundingBox()
    expect(roofs.boundingBox!.max.x).toBeCloseTo(40, 1)
    expect(roofs.boundingBox!.min.z).toBeCloseTo(-16, 1)
  })
})

describe('a house whose long side comes second in its outline', () => {
  it('has its roof over its walls', () => {
    // 8 m by 14 m, at an angle, its short wall first
    const t = 0.4
    const ring = [
      [-4, -7],
      [4, -7],
      [4, 7],
      [-4, 7],
      [-4, -7],
    ].map(([a = 0, b = 0]) => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)])
    const built = buildTown([{ parts: [{ rings: [ring] }], height: 6, minHeight: 0, seed: 5 }], (x, y, ele) => new THREE.Vector3(x, ele, -y), () => 0)
    built.roofs.computeBoundingBox()
    const { min, max } = built.roofs.boundingBox!
    const wide = Math.max(...ring.map(([x = 0]) => x))
    const deep = Math.max(...ring.map(([, y = 0]) => y))
    // past the walls by its overhang, no more
    expect(max.x).toBeGreaterThan(wide)
    expect(max.x).toBeLessThan(wide + 0.6)
    expect(min.x).toBeCloseTo(-max.x, 1)
    expect(max.z).toBeGreaterThan(deep)
    expect(max.z).toBeLessThan(deep + 0.6)
  })
})
