import { addProtocol } from 'maplibre-gl'
import { CARVE, carveHeights, heightsToTerrarium, terrariumToHeights, type CarvePoint } from '@core/journeys/carve'
import { TERRAIN_TILES } from '@shared/map-tiles'

// The 3D ground's elevation tiles for a journey come through here: fetched as
// the map would, then pressed into the journey's profile along its road
// (src/core/journeys/carve.ts), so the slopes drawn are the ones the grade
// readout and Road's trainer go by. Tiles the road doesn't reach go through as
// they came. The 2D map's hill shading reads the tiles untouched.

const SCHEME = 'ch-dem'
/** Coarser tiles than this are left alone: a pixel is wider than the whole carve there. */
const MIN_ZOOM = 11
const M_PER_DEG = 111_319.49

const lines = new Map<string, readonly CarvePoint[]>()
let registered = false

/**
 * The heights of the tiles that were pressed, as they came: water lies at the natural level (where the road
 * crosses a river its embankment rises out of it, rather than the river climbing the embankment). The latest
 * few dozen only, by tile.
 */
const natural = new Map<string, { z: number; x: number; y: number; size: number; heights: Float32Array }>()
const KEEP_NATURAL = 48

/** The ground's height before the road was pressed into it, m, where a pressed tile has it; null elsewhere (the map's own is natural there). */
export function naturalHeight(lon: number, lat: number): number | null {
  for (let z = 14; z >= MIN_ZOOM; z--) {
    const n = 2 ** z
    const fx = ((lon + 180) / 360) * n
    const fy = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n
    const t = natural.get(`${z}/${Math.floor(fx)}/${Math.floor(fy)}`)
    if (!t) continue
    // bilinear between pixel centres, as the map samples them
    const px = Math.min(t.size - 1, Math.max(0, (fx - t.x) * t.size - 0.5))
    const py = Math.min(t.size - 1, Math.max(0, (fy - t.y) * t.size - 0.5))
    const i = Math.min(t.size - 2, Math.floor(px))
    const j = Math.min(t.size - 2, Math.floor(py))
    const u = px - i
    const v = py - j
    const h = (a: number, b: number) => t.heights[b * t.size + a]!
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v
  }
  return null
}

/** The tile URL template for a journey's 3D ground: `key` names its road (the course), `line` its profile along it. */
export function carvedTerrainTiles(key: string, line: readonly CarvePoint[]): string {
  register()
  lines.set(key, line)
  return `${SCHEME}://${encodeURIComponent(key)}/{z}/{x}/{y}`
}

/** Whether the road comes within the carve's reach of a tile. */
function reaches(line: readonly CarvePoint[], z: number, x: number, y: number): boolean {
  const n = 2 ** z
  const west = (x / n) * 360 - 180
  const east = ((x + 1) / n) * 360 - 180
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI
  // a little more than the reach, as the points are ~10 m apart and the segment between two may cross a corner
  const padLat = (CARVE.edgeM + 50) / M_PER_DEG
  const padLon = padLat / Math.cos((((north + south) / 2) * Math.PI) / 180)
  return line.some((p) => p.lon >= west - padLon && p.lon <= east + padLon && p.lat >= south - padLat && p.lat <= north + padLat)
}

function register(): void {
  if (registered) return
  registered = true
  addProtocol(SCHEME, async (params, abort) => {
    const m = /^ch-dem:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(params.url)
    if (!m) throw new Error(`not a terrain tile: ${params.url}`)
    const [, key = '', zs = '', xs = '', ys = ''] = m
    const [z, x, y] = [Number(zs), Number(xs), Number(ys)]
    const res = await fetch(TERRAIN_TILES.replace('{z}', zs).replace('{x}', xs).replace('{y}', ys), { signal: abort.signal })
    if (!res.ok) throw new Error(`no terrain here (${res.status})`)
    const data = await res.arrayBuffer()
    const line = lines.get(decodeURIComponent(key))
    if (!line || z < MIN_ZOOM || !reaches(line, z, x, y)) return { data }
    // the heights as numbers: exactly as encoded (no colour management, nothing premultiplied: the tiles are opaque)
    const bitmap = await createImageBitmap(new Blob([data]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    const size = bitmap.width
    const canvas = new OffscreenCanvas(size, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx || bitmap.height !== size) {
      bitmap.close()
      return { data }
    }
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const pixels = ctx.getImageData(0, 0, size, size)
    const heights = new Float32Array(size * size)
    terrariumToHeights(pixels.data, heights)
    const before = heights.slice()
    if (!carveHeights(heights, size, z, x, y, line)) return { data }
    natural.set(`${z}/${x}/${y}`, { z, x, y, size, heights: before })
    if (natural.size > KEEP_NATURAL) natural.delete(natural.keys().next().value!)
    heightsToTerrarium(heights, pixels.data)
    ctx.putImageData(pixels, 0, 0)
    return { data: await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer() }
  })
}
