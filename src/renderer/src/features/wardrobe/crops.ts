// How the Wardrobe crops the Pixel Road round the rider (features/wardrobe/pixel.tsx).

import type { ExtraSlot } from '@core/wardrobe'

/** The art's width the scenes are drawn at: wide enough for any crop. */
export const SCENE_W = 600
/** Where the rider's wheels touch the road in the snapshot, art px down the frame. */
export const WHEELS_Y = 184

/** A box round the rider, art px from where their wheels touch the road (x forward, y up negative). */
export interface Crop {
  x0: number
  x1: number
  y0: number
  y1: number
}
/** Round the rider, a little of the road behind. */
export const NEAR_CROP: Crop = { x0: -70, x1: 80, y0: -78, y1: 6 }
/** Wide enough behind for a pet or a trail, high enough for a dragon over them. */
export const FAR_CROP: Crop = { x0: -165, x1: 55, y0: -86, y1: 6 }

/** A tile's picture of an extra on the bike or the rider: round the rider, with room over them for a tall hat. */
export const TILE_NEAR: Crop = { x0: -38, x1: 34, y0: -64, y1: 6 }
/**
 * The bike bits' tiles: higher for the flags and the balloon on their poles, and further back for the boombox on its
 * rack (crops.test.ts holds every bit inside it). One crop for the whole part, so its tiles line up.
 */
export const TILE_BITS: Crop = { x0: -58, x1: 36, y0: -68, y1: 6 }

/** The crop of an item's tile in a part drawn round the rider (pets, trails and auras get the whole scene, FAR_CROP). */
export const tileCrop = (slot: ExtraSlot): Crop => (slot === 'bits' ? TILE_BITS : TILE_NEAR)
