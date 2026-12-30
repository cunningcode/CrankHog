// The country round a road, made up from the road alone, for the 3D view where
// the real map can't be asked: a Flat ride or a demo route (they're nowhere),
// a rider's own route kept offline (it can start at their door), and any road
// with Real map off. Nothing is downloaded and nobody hears where the ride is.
//
// The ground follows the road's own heights, spread out either side (so a
// climb's hairpins lie on a hillside), with low hills that grow away from it,
// and has grass, woods and, high up, rock. All of it is a function of the
// road and the place, so a stretch looks the same every time.
import { carveHeights, type CarveOptions, type CarvePoint } from './carve'

/** The kinds of ground the 3D view plants (the base map's own land cover classes). */
export type MadeCover = 'grass' | 'wood' | 'rock'

/** West, south, east, north, degrees. */
type Box = readonly [number, number, number, number]
type LonLat = [number, number]

export interface MadePatch {
  cover: MadeCover
  /** The outline, closed. */
  ring: LonLat[]
}

export interface MadeLand {
  /** The heights of map tile z/x/y, m: `size` × `size`, rows from the north, the road pressed in. */
  heights(size: number, z: number, x: number, y: number): Float32Array
  /** The same tile seen from above, RGBA. */
  picture(size: number, z: number, x: number, y: number): Uint8ClampedArray
  /** What grows in a box: grass all over it, then the woods and rocks on it. */
  cover(box: Box): MadePatch[]
}

const M_PER_DEG = 111_319.49
/** The road sampled this often for the ground's shape, m; further apart on tiles that show a whole country. */
const SAMPLE_M = 200
/** The road's heights spread this far, m; past it the ground is at its average. */
const SPREAD_M = 8000
/** The ground is worked out on a grid this fine a tile, and evenly between. */
const GRID = 32
/** The verge: wider than a real map's, as the hills beside it are ours to move. */
const VERGE: CarveOptions = { coreM: 10, edgeM: 120 }
/** The hills start this far from the road and are full size by here, m. */
const HILLS_FROM_M = 60
const HILLS_FULL_M = 1000
/** A bridge crosses a dip this deep, m. */
const DIP_M = 8
/** Woods and rocks: at most one in each square this big, m, this many metres across the middle. */
const CELL_M = 260
const PATCH_MIN_M = 60
const PATCH_MAX_M = 150
/** Above this the trees thin out and rock shows, m; above the second there are none. */
const TREELINE_M = 1800
const BARE_M = 2300
/** Tiles coarser than this show no single wood (a pixel is too wide). */
const PATCH_ZOOM = 12
const PATCH_CORNERS = 18

const lonAt = (z: number, x: number) => (x / 2 ** z) * 360 - 180
const latAt = (z: number, y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI
const smooth = (v: number) => {
  const u = Math.max(0, Math.min(1, v))
  return u * u * (3 - 2 * u)
}

/** 0 to 1, the same for the same three whole numbers. */
function hash(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 16), 2246822519)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/** Smooth noise, 0 to 1, about one hump every unit. */
function noise(x: number, y: number, k: number): number {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const u = smooth(x - i)
  const v = smooth(y - j)
  return (hash(i, j, k) * (1 - u) + hash(i + 1, j, k) * u) * (1 - v) + (hash(i, j + 1, k) * (1 - u) + hash(i + 1, j + 1, k) * u) * v
}

interface Sample {
  x: number
  y: number
  ele: number
}

interface Blob {
  cover: 'wood' | 'rock'
  x: number
  y: number
  r: number
  turn: number
}

/** A patch's edge in a direction: round, with a few bays in it. */
const edgeOf = (b: Blob, angle: number) => b.r * (0.84 + 0.1 * Math.sin(3 * angle + b.turn) + 0.06 * Math.sin(5 * angle - 2 * b.turn))

export function madeLand(line: readonly CarvePoint[], seed = 0): MadeLand {
  const lat0 = line[0]?.lat ?? 0
  const lon0 = line[0]?.lon ?? 0
  const mx = M_PER_DEG * Math.max(0.05, Math.cos((lat0 * Math.PI) / 180))
  const toX = (lon: number) => (lon - lon0) * mx
  const toY = (lat: number) => (lat - lat0) * M_PER_DEG
  const back = (x: number, y: number): LonLat => [lon0 + x / mx, lat0 + y / M_PER_DEG]

  const every = new Map<number, Sample[]>()
  /** The road every `stepM`, in metres from its start. */
  const samplesOf = (stepM: number): Sample[] => {
    let out = every.get(stepM)
    if (out) return out
    out = []
    let since = Infinity
    let last: Sample | null = null
    for (const p of line) {
      const s: Sample = { x: toX(p.lon), y: toY(p.lat), ele: p.ele - (p.bridge ? DIP_M : 0) }
      if (last) since += Math.hypot(s.x - last.x, s.y - last.y)
      last = s
      if (since < stepM) continue
      out.push(s)
      since = 0
    }
    if (last && since > 0) out.push(last)
    every.set(stepM, out)
    return out
  }

  const near = samplesOf(SAMPLE_M)
  const mean = near.length ? near.reduce((a, s) => a + s.ele, 0) / near.length : 0
  const range = near.reduce((a, s) => Math.max(a, s.ele), -Infinity) - near.reduce((a, s) => Math.min(a, s.ele), Infinity)
  // a flat road runs through low swells, a mountain road past real shoulders
  const hillsM = Math.min(70, 50 + (Number.isFinite(range) ? range : 0) / 10)

  /** The ground at a place, before the road is pressed into it, m. */
  const groundAt = (x: number, y: number, samples: readonly Sample[]): number => {
    // the road's heights, the nearest counting most; far from all of it, its average
    let sum = mean * 1e-10
    let weights = 1e-10
    let d2min = Infinity
    for (const s of samples) {
      const d2 = (x - s.x) ** 2 + (y - s.y) ** 2
      if (d2 < d2min) d2min = d2
      if (d2 >= SPREAD_M * SPREAD_M) continue
      const fade = 1 - d2 / (SPREAD_M * SPREAD_M)
      const w = (fade * fade) / (d2 + 10_000)
      sum += w * s.ele
      weights += w
    }
    const away = smooth((Math.sqrt(d2min) - HILLS_FROM_M) / (HILLS_FULL_M - HILLS_FROM_M))
    const hills = away > 0 ? 0.75 * noise(x / 900, y / 900, seed + 1) + 0.25 * noise(x / 340, y / 340, seed + 2) : 0
    return sum / weights + away * hills * hillsM
  }

  const roadEleNear = (x: number, y: number): number => {
    let best = Infinity
    let ele = mean
    for (const s of near) {
      const d2 = (x - s.x) ** 2 + (y - s.y) ** 2
      if (d2 < best) {
        best = d2
        ele = s.ele
      }
    }
    return ele
  }

  const blobs = new Map<string, Blob | null>()
  const blobAt = (i: number, j: number): Blob | null => {
    const key = `${i},${j}`
    const kept = blobs.get(key)
    if (kept !== undefined) return kept
    const x = (i + 0.2 + 0.6 * hash(i, j, seed + 11)) * CELL_M
    const y = (j + 0.2 + 0.6 * hash(i, j, seed + 12)) * CELL_M
    const pick = hash(i, j, seed + 13)
    // woods come in stretches: more of them where this runs high
    const wooded = noise(x / 1600, y / 1600, seed + 14)
    const ele = roadEleNear(x, y)
    const trees = (0.2 + 0.6 * wooded) * (1 - smooth((ele - TREELINE_M) / (BARE_M - TREELINE_M)))
    const rock = 0.55 * smooth((ele - TREELINE_M + 300) / 600)
    const cover = pick < trees ? 'wood' : pick < trees + rock ? 'rock' : null
    const blob: Blob | null = cover && { cover, x, y, r: PATCH_MIN_M + (PATCH_MAX_M - PATCH_MIN_M) * hash(i, j, seed + 15), turn: hash(i, j, seed + 16) * 2 * Math.PI }
    if (blobs.size > 20_000) blobs.clear()
    blobs.set(key, blob)
    return blob
  }
  const blobsIn = (west: number, south: number, east: number, north: number): Blob[] => {
    const out: Blob[] = []
    for (let j = Math.floor((south - PATCH_MAX_M) / CELL_M); j <= Math.floor((north + PATCH_MAX_M) / CELL_M); j++) {
      for (let i = Math.floor((west - PATCH_MAX_M) / CELL_M); i <= Math.floor((east + PATCH_MAX_M) / CELL_M); i++) {
        const b = blobAt(i, j)
        if (b) out.push(b)
      }
    }
    return out
  }

  return {
    heights(size, z, x, y) {
      const tileM = (toX(lonAt(z, x + 1)) - toX(lonAt(z, x))) / GRID
      // coarser with the tile, doubling, so neighbours at one zoom always agree
      const samples = samplesOf(SAMPLE_M * 2 ** Math.max(0, Math.ceil(Math.log2(tileM / SAMPLE_M))))
      const grid = new Float64Array((GRID + 1) * (GRID + 1))
      for (let j = 0; j <= GRID; j++) {
        const gy = toY(latAt(z, y + j / GRID))
        for (let i = 0; i <= GRID; i++) grid[j * (GRID + 1) + i] = groundAt(toX(lonAt(z, x + i / GRID)), gy, samples)
      }
      const out = new Float32Array(size * size)
      for (let j = 0; j < size; j++) {
        const fy = ((j + 0.5) / size) * GRID
        const gj = Math.min(GRID - 1, Math.floor(fy))
        const v = fy - gj
        for (let i = 0; i < size; i++) {
          const fx = ((i + 0.5) / size) * GRID
          const gi = Math.min(GRID - 1, Math.floor(fx))
          const u = fx - gi
          const n = gj * (GRID + 1) + gi
          out[j * size + i] = (grid[n]! * (1 - u) + grid[n + 1]! * u) * (1 - v) + (grid[n + GRID + 1]! * (1 - u) + grid[n + GRID + 2]! * u) * v
        }
      }
      if (z >= 11) carveHeights(out, size, z, x, y, line, VERGE)
      return out
    },

    picture(size, z, x, y) {
      const out = new Uint8ClampedArray(size * size * 4)
      const west = toX(lonAt(z, x))
      const east = toX(lonAt(z, x + 1))
      const north = toY(latAt(z, y))
      const south = toY(latAt(z, y + 1))
      const patches = z >= PATCH_ZOOM ? blobsIn(west, south, east, north) : []
      const pxM = (east - west) / size
      const bare = smooth((roadEleNear((west + east) / 2, (north + south) / 2) - TREELINE_M) / 600)
      // grass: a dull green, drier in stretches, greyer up high
      for (let j = 0; j < size; j++) {
        const py = north + ((j + 0.5) / size) * (south - north)
        for (let i = 0; i < size; i++) {
          const px = west + ((i + 0.5) / size) * (east - west)
          const dry = pxM < 300 ? noise(px / 420, py / 420, seed + 21) : 0.5
          const fine = pxM < 12 ? noise(px / 23, py / 23, seed + 22) - 0.5 : 0
          const light = 1 + 0.12 * fine
          const n = (j * size + i) * 4
          out[n] = (80 + 32 * dry + 34 * bare) * light
          out[n + 1] = (114 + 12 * dry + 2 * bare) * light
          out[n + 2] = (50 + 12 * dry + 42 * bare) * light
          out[n + 3] = 255
        }
      }
      for (const b of patches) {
        const [r, g, bl] = b.cover === 'wood' ? [54, 74, 42] : [134, 130, 122]
        const i0 = Math.max(0, Math.floor((b.x - b.r - west) / pxM))
        const i1 = Math.min(size - 1, Math.ceil((b.x + b.r - west) / pxM))
        const j0 = Math.max(0, Math.floor((north - b.y - b.r) / ((north - south) / size)))
        const j1 = Math.min(size - 1, Math.ceil((north - b.y + b.r) / ((north - south) / size)))
        for (let j = j0; j <= j1; j++) {
          const dy = north + ((j + 0.5) / size) * (south - north) - b.y
          for (let i = i0; i <= i1; i++) {
            const dx = west + ((i + 0.5) / size) * (east - west) - b.x
            const edge = edgeOf(b, Math.atan2(dy, dx))
            const over = smooth((edge - Math.hypot(dx, dy)) / 16 + 0.5)
            if (over <= 0) continue
            const n = (j * size + i) * 4
            out[n] = out[n]! + (r! - out[n]!) * over
            out[n + 1] = out[n + 1]! + (g! - out[n + 1]!) * over
            out[n + 2] = out[n + 2]! + (bl! - out[n + 2]!) * over
          }
        }
      }
      return out
    },

    cover([west, south, east, north]) {
      const grass: MadePatch = {
        cover: 'grass',
        ring: [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      }
      const patches = blobsIn(toX(west), toY(south), toX(east), toY(north)).map((b): MadePatch => {
        const ring: LonLat[] = []
        for (let k = 0; k <= PATCH_CORNERS; k++) {
          const a = ((k % PATCH_CORNERS) / PATCH_CORNERS) * 2 * Math.PI
          const r = edgeOf(b, a)
          ring.push(back(b.x + r * Math.cos(a), b.y + r * Math.sin(a)))
        }
        return { cover: b.cover, ring }
      })
      return [grass, ...patches]
    },
  }
}
