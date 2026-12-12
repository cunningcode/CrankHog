// The 3D view's ground along a journey's road, at the journey's own heights.
//
// The map's elevation tiles are radar from space outside a few countries: it
// measures the tops of buildings and trees, so a city street drawn on it climbs
// over every block (20-30 m humps), while the journey's profile (what the grade
// readout, the road ahead chart and Road's trainer go by)
// was smoothed out of the same data. To make the road drawn match the numbers,
// the elevation tiles for the 3D ground are pressed into the road's profile
// along it: flat at the profile's height for a road's width or so either side,
// easing back into the map's ground further out. Not under a bridge: there the ground stays as
// it is (the water, the valley), and the 3D view builds the bridge over it.

/** A point on the road, with the profile's height there. */
export interface CarvePoint {
  lon: number
  lat: number
  ele: number
  /** On a bridge: the ground nearest this stretch of road is left alone. */
  bridge?: boolean
}

export interface CarveOptions {
  /** Out to here either side of the line, the ground is the profile's height, m. */
  coreM: number
  /** And by here it's back to the map's own, m. */
  edgeM: number
}

export const CARVE: CarveOptions = { coreM: 10, edgeM: 60 }

/**
 * Under a bridge the ground is left as it is, but never closer than this under its deck, m, across the
 * deck (out to `halfM` from the road, easing back by `edgeM`): the banks at its ends come up to it, and
 * would show through.
 */
export const UNDER_DECK = { clearM: 2, halfM: 5, edgeM: 9 }

const M_PER_DEG = 111_319.49

/** A map tile's corner in degrees: west edge's longitude, north edge's latitude, for tile (z, x, y) and a fraction across it. */
const lonAt = (z: number, x: number) => (x / 2 ** z) * 360 - 180
const latAt = (z: number, y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI
const rowAt = (z: number, lat: number) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 2 ** z

/**
 * Presses `line` into a square tile of heights (`size` × `size`, rows from the north, the map's tile z/x/y),
 * in place. Each height within `edgeM` of the line moves toward the line's height at its nearest point:
 * all the way within `coreM`, then less and less, except where the nearest stretch of road is a bridge (both its
 * ends marked). Returns whether any height changed.
 */
export function carveHeights(heights: Float32Array, size: number, z: number, x: number, y: number, line: readonly CarvePoint[], opts: CarveOptions = CARVE): boolean {
  const west = lonAt(z, x)
  const east = lonAt(z, x + 1)
  const north = latAt(z, y)
  const south = latAt(z, y + 1)
  const midLat = (north + south) / 2
  const mx = M_PER_DEG * Math.cos((midLat * Math.PI) / 180)
  const padLon = opts.edgeM / mx
  const padLat = opts.edgeM / M_PER_DEG
  // each pixel's centre: longitudes run evenly across, latitudes don't (Web Mercator)
  const lons = new Float64Array(size)
  const lats = new Float64Array(size)
  for (let i = 0; i < size; i++) lons[i] = west + ((i + 0.5) / size) * (east - west)
  for (let j = 0; j < size; j++) lats[j] = latAt(z, y + (j + 0.5) / size)
  const best = new Float32Array(size * size).fill(Infinity)
  const target = new Float32Array(size * size)
  const underBridge = new Uint8Array(size * size)
  let any = false
  for (let k = 0; k < line.length - 1; k++) {
    const a = line[k]!
    const b = line[k + 1]!
    if (Math.max(a.lon, b.lon) < west - padLon || Math.min(a.lon, b.lon) > east + padLon) continue
    if (Math.max(a.lat, b.lat) < south - padLat || Math.min(a.lat, b.lat) > north + padLat) continue
    // the pixels around this stretch of road
    const i0 = Math.max(0, Math.floor(((Math.min(a.lon, b.lon) - padLon - west) / (east - west)) * size))
    const i1 = Math.min(size - 1, Math.floor(((Math.max(a.lon, b.lon) + padLon - west) / (east - west)) * size))
    const j0 = Math.max(0, Math.floor((rowAt(z, Math.max(a.lat, b.lat) + padLat) - y) * size))
    const j1 = Math.min(size - 1, Math.floor((rowAt(z, Math.min(a.lat, b.lat) - padLat) - y) * size))
    if (i0 > i1 || j0 > j1) continue
    // in metres from a, east and north
    const bx = (b.lon - a.lon) * mx
    const by = (b.lat - a.lat) * M_PER_DEG
    const len2 = bx * bx + by * by
    const bridge = a.bridge === true && b.bridge === true ? 1 : 0
    for (let j = j0; j <= j1; j++) {
      const py = (lats[j]! - a.lat) * M_PER_DEG
      for (let i = i0; i <= i1; i++) {
        const px = (lons[i]! - a.lon) * mx
        const t = len2 > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0
        const d = Math.hypot(px - t * bx, py - t * by)
        const n = j * size + i
        if (d < best[n]!) {
          best[n] = d
          target[n] = a.ele + (b.ele - a.ele) * t
          underBridge[n] = bridge
          any = true
        }
      }
    }
  }
  if (!any) return false
  let changed = false
  for (let n = 0; n < heights.length; n++) {
    const d = best[n]!
    if (underBridge[n]) {
      if (d >= UNDER_DECK.edgeM) continue
      const u = Math.max(0, Math.min(1, (d - UNDER_DECK.halfM) / (UNDER_DECK.edgeM - UNDER_DECK.halfM)))
      const keep = u * u * (3 - 2 * u)
      const under = target[n]! - UNDER_DECK.clearM
      if (heights[n]! > under) {
        heights[n] = under * (1 - keep) + heights[n]! * keep
        changed = true
      }
      continue
    }
    if (d >= opts.edgeM) continue
    // smoothstep from the core's edge out to the edge: no crease where it meets the map's ground
    const u = Math.max(0, Math.min(1, (d - opts.coreM) / (opts.edgeM - opts.coreM)))
    const keep = u * u * (3 - 2 * u)
    const h = target[n]! * (1 - keep) + heights[n]! * keep
    if (h !== heights[n]) {
      heights[n] = h
      changed = true
    }
  }
  return changed
}

/** Terrarium-encoded heights (the AWS elevation tiles' RGB) to metres, and back, in place over an RGBA pixel array. */
export function terrariumToHeights(rgba: Uint8ClampedArray | Uint8Array, out: Float32Array): void {
  for (let n = 0, p = 0; n < out.length; n++, p += 4) out[n] = rgba[p]! * 256 + rgba[p + 1]! + rgba[p + 2]! / 256 - 32768
}

export function heightsToTerrarium(heights: Float32Array, rgba: Uint8ClampedArray | Uint8Array): void {
  for (let n = 0, p = 0; n < heights.length; n++, p += 4) {
    const v = Math.max(0, Math.min(65535.996, heights[n]! + 32768))
    const whole = Math.floor(v)
    rgba[p] = whole >> 8
    rgba[p + 1] = whole & 255
    rgba[p + 2] = Math.floor((v - whole) * 256)
    rgba[p + 3] = 255
  }
}
