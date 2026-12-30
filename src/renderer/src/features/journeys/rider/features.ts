import type { MadeLand } from '@core/journeys/made-land'
import type { FilterSpecification, GeoJSONFeature, Map as MapLibre } from 'maplibre-gl'

/** West, south, east, north, degrees. */
export type Box = [number, number, number, number]

/**
 * Tiles coarser than this are left out: the 3D view loads them for the distant horizon, each covers
 * far more than the road, and their shapes are rough. Thousands of land cover shapes come from them.
 */
const MIN_ZOOM = 11

/** The box a map tile covers. */
export const tileBox = (z: number, x: number, y: number): Box => {
  const n = 2 ** z
  const lon = (tx: number) => (tx / n) * 360 - 180
  const lat = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)]
}

/** The country made up for a map that downloads nothing (made-ground.ts), in place of the base map's. */
const madeLands = new WeakMap<MapLibre, MadeLand>()
export const setMadeLand = (map: MapLibre, land: MadeLand): void => void madeLands.set(map, land)

/** Made-up country as the base map would say it: its land cover, and no water, buildings or other roads. */
const madeFeatures = (land: MadeLand, sourceLayer: string, box: Box): GeoJSONFeature[] =>
  sourceLayer === 'landcover' ? land.cover(box).map((p) => ({ properties: { class: p.cover }, geometry: { type: 'Polygon', coordinates: [p.ring] } }) as unknown as GeoJSONFeature) : []

/**
 * The base map's features in one of its layers around a box, or null while its tiles are still on
 * the way. Reading a feature's shape is the slow part (every loaded tile's land cover took ~50 ms), so
 * features are first dropped by the tile they came from: one that misses the box, or a coarse horizon
 * tile. MapLibre keeps that tile on the feature (`_z`, `_x`, `_y`); if a version stops doing so, every
 * feature is kept, which is only slower.
 */
export function featuresNear(map: MapLibre, sourceLayer: string, box: Box, filter?: FilterSpecification): GeoJSONFeature[] | null {
  const made = madeLands.get(map)
  if (made) return madeFeatures(made, sourceLayer, box)
  if (!map.getSource('openmaptiles')) return null
  const found = map.querySourceFeatures('openmaptiles', { sourceLayer, ...(filter ? { filter } : {}) })
  if (found.length === 0 && !map.isSourceLoaded('openmaptiles')) return null
  return found.filter((f) => {
    const { _z: z, _x: x, _y: y } = f as unknown as { _z?: number; _x?: number; _y?: number }
    if (z === undefined || x === undefined || y === undefined) return true
    if (z < MIN_ZOOM) return false
    const b = tileBox(z, x, y)
    return b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1]
  })
}
