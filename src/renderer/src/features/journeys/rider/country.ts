// What kind of country a stretch of road is in, so what grows beside it belongs there: heather in the Highlands,
// lavender in Provence, sagebrush in Nevada. The map says where the woods and meadows are but not what's in them, so
// this goes by where it is and how high. Broad strokes on purpose: a kind of country, never a claim about one field.

export type Country = 'alpine' | 'temperate' | 'heath' | 'mediterranean' | 'desert' | 'prairie' | 'northwest' | 'humid' | 'tropical'

/** Lowest and highest longitude, then latitude. */
type Box = readonly [number, number, number, number]
const within = (lon: number, lat: number, boxes: readonly Box[]) => boxes.some(([w, e, s, n]) => lon >= w && lon <= e && lat >= s && lat <= n)

const DESERT: readonly Box[] = [
  [-117.4, -104, 31, 37.5], // the Mojave, Arizona, New Mexico
  [-119.6, -111.5, 37.5, 41.5], // the Great Basin
  [-15, 60, 15, 31], // the Sahara and Arabia
  [120, 144, -31, -20], // inland Australia
]
const PRAIRIE: readonly Box[] = [[-104, -94.5, 30, 52]]
const NORTHWEST: readonly Box[] = [[-128, -121, 39.5, 60]]
const MEDITERRANEAN: readonly Box[] = [
  [-10, 36, 31, 44.6],
  [-124.6, -117.4, 32, 39.5], // California
  [17, 27, -35, -31], // the Cape
  [114, 124, -36, -29], // round Perth
  [-73, -69, -38, -30], // Chile
]
const HEATH: readonly Box[] = [
  [-11, -1.5, 54.2, 61],
  [-6, -3.4, 49.9, 51], // Cornwall and Dartmoor
]
const HUMID: readonly Box[] = [
  [122, 146, 24, 41], // Japan and Korea
  [100, 122, 20, 34], // southern China
  [-94.5, -75, 25, 34], // the American South
  [148, 154, -38, -25], // round Sydney
  [165, 179, -47, -34], // New Zealand
]

/** Above this, m, woods give way to open mountain: high in the south, nearly down at the sea in the far north. */
export const treeLineM = (lat: number): number => Math.max(500, 3_950 - 47 * Math.abs(lat))

export function countryAt(lon: number, lat: number, eleM: number): Country {
  if (eleM > treeLineM(lat)) return 'alpine'
  if (within(lon, lat, DESERT)) return 'desert'
  if (within(lon, lat, PRAIRIE)) return 'prairie'
  if (within(lon, lat, NORTHWEST)) return 'northwest'
  if (within(lon, lat, HEATH)) return 'heath'
  // the hills at the back of the Mediterranean are as green as anywhere
  if (within(lon, lat, MEDITERRANEAN)) return eleM > 1_250 ? 'temperate' : 'mediterranean'
  if (within(lon, lat, HUMID)) return 'humid'
  return Math.abs(lat) < 24 ? 'tropical' : 'temperate'
}

/** Joshua trees stand in the Mojave and nowhere else. */
export const joshuaCountry = (lon: number, lat: number): boolean => within(lon, lat, [[-118, -113.4, 34, 37.5]])

type Shade = readonly [number, number, number]
export interface Turf {
  /** What the grass's own greens are multiplied by, in meadows and on rough ground. */
  lush: Shade
  dry: Shade
  /** How thick the grass stands on rough ground, 0 to 1. */
  thick: number
  /** What the stones' greys are multiplied by. */
  stone: Shade
}

export const TURF: Record<Country, Turf> = {
  alpine: { lush: [1.12, 0.94, 1], dry: [1.5, 0.98, 1.3], thick: 0.75, stone: [0.95, 0.97, 1] },
  temperate: { lush: [1, 1, 1], dry: [1.28, 1.02, 1.12], thick: 1, stone: [1, 1, 1] },
  heath: { lush: [1.05, 0.95, 1], dry: [1.6, 0.92, 1.15], thick: 0.9, stone: [0.9, 0.92, 0.95] },
  mediterranean: { lush: [1.5, 1.03, 1.2], dry: [1.95, 1.13, 1.7], thick: 0.65, stone: [1.18, 1.14, 1.05] },
  desert: { lush: [1.6, 1.02, 1.5], dry: [2.05, 1.15, 2], thick: 0.16, stone: [1.12, 0.82, 0.66] },
  prairie: { lush: [1.3, 1.02, 1.1], dry: [1.95, 1.12, 1.6], thick: 1, stone: [1.05, 1, 0.92] },
  northwest: { lush: [0.9, 1, 1], dry: [1.12, 1, 1.05], thick: 1, stone: [0.85, 0.9, 0.88] },
  humid: { lush: [0.88, 1.03, 0.9], dry: [1.1, 1.03, 1], thick: 1, stone: [0.9, 0.93, 0.9] },
  tropical: { lush: [0.86, 1.06, 0.8], dry: [1.05, 1.05, 0.9], thick: 1, stone: [0.9, 0.88, 0.84] },
}
