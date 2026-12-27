import type { Map as MapLibre } from 'maplibre-gl'

type RemovableMap = Pick<MapLibre, 'style' | 'getLayersOrder' | 'getLayer' | 'removeLayer' | 'remove'>

/** Takes a map's custom layers off, which calls their `onRemove`. A map that lost its graphics has no style: its layers have already gone. */
export function dropCustomLayers(map: RemovableMap): void {
  if (!map.style) return
  for (const id of map.getLayersOrder()) if (map.getLayer(id)?.type === 'custom') map.removeLayer(id)
}

/**
 * Removes a map and what was drawn into it. MapLibre's `remove()` never calls a custom layer's `onRemove`: the 3D
 * riders' layer, still on the map when a ride ends (or the map is made again for 2D or 3D, or the theme), would keep
 * its three.js renderer and scene, and through three's shared textures the whole map, its tiles and its canvas, for
 * as long as the page lives. So custom layers come off first, which calls their `onRemove`.
 */
export function removeMap(map: RemovableMap): void {
  try {
    dropCustomLayers(map)
  } finally {
    map.remove()
  }
}
