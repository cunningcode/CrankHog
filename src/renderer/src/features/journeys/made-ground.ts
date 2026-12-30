import { addProtocol, type Map as MapLibre, type StyleSpecification } from 'maplibre-gl'
import { heightsToTerrarium, type CarvePoint } from '@core/journeys/carve'
import { bridgeAt, type JourneyCourse } from '@core/journeys/course'
import { madeLand, type MadeLand } from '@core/journeys/made-land'
import { setMadeLand } from './rider/features'

// The 3D view with nothing downloaded: its ground, and the picture over it, are made here on the device from the road
// alone (src/core/journeys/made-land.ts), and handed to the map as tiles through protocols of our own. No request
// leaves the app, so a rider's own route, which can start at their door, stays with them.

const GROUND = 'ch-made-dem'
const PICTURE = 'ch-made-photo'
const TILE_PX = 256
/** The picture is drawn down to 5 m or so a pixel; the riders' layer puts the detail in under the wheels. */
const PICTURE_MAX_ZOOM = 15

const lands = new Map<string, MadeLand>()
const KEEP_LANDS = 4
let registered = false

/** The same number for the same course every time. */
const seedOf = (id: string) => {
  let h = 7
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) & 0xffffff
  return h
}

function landOf(course: JourneyCourse): { key: string; land: MadeLand } {
  const key = `${course.id}:${Math.round(course.lengthM)}`
  let land = lands.get(key)
  if (!land) {
    // laps laid end to end are one road on the ground
    const lapM = course.loopM ?? Infinity
    const line: CarvePoint[] = course.route.profile
      .filter((p) => p.distM <= lapM + 1)
      .map((p) => ({ lon: p.lon, lat: p.lat, ele: p.ele, bridge: bridgeAt(course.bridges, p.distM) !== null }))
    land = madeLand(line, seedOf(course.id))
    lands.set(key, land)
    if (lands.size > KEEP_LANDS) lands.delete(lands.keys().next().value!)
  }
  return { key, land }
}

function tileOf(url: string): { land: MadeLand; z: number; x: number; y: number } {
  const m = /^[a-z-]+:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
  const land = m && lands.get(decodeURIComponent(m[1]!))
  if (!m || !land) throw new Error(`no made ground for ${url}`)
  return { land, z: Number(m[2]), x: Number(m[3]), y: Number(m[4]) }
}

function register(): void {
  if (registered) return
  registered = true
  addProtocol(GROUND, async ({ url }) => {
    const { land, z, x, y } = tileOf(url)
    const canvas = new OffscreenCanvas(TILE_PX, TILE_PX)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas for the ground')
    const pixels = ctx.createImageData(TILE_PX, TILE_PX)
    heightsToTerrarium(land.heights(TILE_PX, z, x, y), pixels.data)
    ctx.putImageData(pixels, 0, 0)
    return { data: await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer() }
  })
  addProtocol(PICTURE, async ({ url }) => {
    const { land, z, x, y } = tileOf(url)
    const pixels = new ImageData(TILE_PX, TILE_PX)
    pixels.data.set(land.picture(TILE_PX, z, x, y))
    return { data: await createImageBitmap(pixels) }
  })
}

/** The base style for a map that downloads nothing: a plain ground until the tiles are drawn. */
export const MADE_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#6f7f4e' } }],
}

/** The elevation tiles of a course's made-up country. */
export function madeTerrainTiles(course: JourneyCourse): string {
  register()
  return `${GROUND}://${encodeURIComponent(landOf(course).key)}/{z}/{x}/{y}`
}

/** Puts a course's made-up country on a map: the picture of its ground, and what grows there for the riders' layer. */
export function addMadeGround(map: MapLibre, course: JourneyCourse): void {
  register()
  const { key, land } = landOf(course)
  // named as the aerial photos are, whose place it takes: the road packs dress those (road-packs-map.ts)
  map.addSource('ch-photo-made', { type: 'raster', tiles: [`${PICTURE}://${encodeURIComponent(key)}/{z}/{x}/{y}`], tileSize: TILE_PX, maxzoom: PICTURE_MAX_ZOOM })
  map.addLayer({ id: 'ch-photo-made', type: 'raster', source: 'ch-photo-made', paint: { 'raster-fade-duration': 0 } })
  setMadeLand(map, land)
}
