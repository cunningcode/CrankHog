import type { Map as MapLibre, SkySpecification } from 'maplibre-gl'
import type { RoadPacks } from '@core/hogbucks/road'

// The 3D view's own sky and aerial photos under the rider's road packs (the
// shop's Your road): a grey sky for rain, pale for snow, a fog that closes in,
// a sandstorm's orange, golden hour's amber, and the moon's black sky over
// photos gone grey. The riders' layer adds what moves (road-packs-3d.ts).
// These are the scene's colours, like the Pixel Road's palettes, not the UI's.

type Sky = Required<Pick<SkySpecification, 'sky-color' | 'horizon-color' | 'fog-color' | 'sky-horizon-blend' | 'horizon-fog-blend' | 'fog-ground-blend' | 'atmosphere-blend'>>

const sky = (top: string, horizon: string, fog: string, skyHorizon: number, horizonFog: number, fogGround: number): Sky => ({
  'sky-color': top,
  'horizon-color': horizon,
  'fog-color': fog,
  'sky-horizon-blend': skyHorizon,
  'horizon-fog-blend': horizonFog,
  'fog-ground-blend': fogGround,
  'atmosphere-blend': 0,
})

/** The everyday sky: a summer blue, for the riders' layer's clouds to stand in (rider/clouds.ts), going pale and hazy at the horizon. */
const DAY = sky('#4d97e0', '#d3e6f5', '#d9e6f0', 0.6, 0.7, 0.9)
const SKIES: Record<string, Sky> = {
  moon: sky('#000000', '#05060c', '#000000', 0.2, 0, 1),
  golden: sky('#d98a4a', '#ffcf78', '#f6c088', 0.7, 0.6, 0.85),
  snow: sky('#aab4c2', '#e6eaf0', '#e8ecf0', 0.6, 0.9, 0.35),
  rain: sky('#6e7888', '#a2aab4', '#9aa2ac', 0.6, 0.9, 0.4),
  fog: sky('#c6cbd2', '#dde1e6', '#e0e4e8', 1, 1, 0.06),
  sandstorm: sky('#b8864a', '#e0b070', '#d8a868', 0.8, 1, 0.1),
}

/** Which look the packs give the map: the moon over everything, then the weather, then golden hour. */
export function packLook(p: RoadPacks | null): string {
  if (!p) return 'day'
  if (p.moon) return 'moon'
  if (p.weather && p.weather !== 'meteors') return p.weather
  return p.sunset ? 'golden' : 'day'
}

export function packSky(p: RoadPacks | null): SkySpecification {
  return SKIES[packLook(p)] ?? DAY
}

/** How the aerial photos are drawn: [saturation, brightness min, brightness max, contrast]. */
const PHOTOS: Record<string, [number, number, number, number]> = {
  // a little richer than the photo services send them, most being hazy
  day: [0.14, 0, 1, 0.1],
  // grey dust under a hard sun
  moon: [-1, 0, 0.86, 0.25],
  // richer again than an everyday ride's
  golden: [0.22, 0, 1, 0.12],
  // washed out and lifted, as if under a dusting of snow
  snow: [-0.6, 0.28, 1, 0],
  rain: [-0.25, 0, 0.85, 0.04],
  fog: [-0.3, 0.08, 0.95, 0],
  sandstorm: [-0.2, 0.05, 0.9, 0],
}

/** Sets the map's sky, photos and buildings for the packs (null: as it always was). */
export function applyPacksToMap(map: MapLibre, p: RoadPacks | null): void {
  const look = packLook(p)
  map.setSky(packSky(p))
  const [sat, lo, hi, contrast] = PHOTOS[look] ?? PHOTOS.day!
  for (const l of map.getStyle().layers) {
    if (!l.id.startsWith('ch-photo-')) continue
    map.setPaintProperty(l.id, 'raster-saturation', sat)
    map.setPaintProperty(l.id, 'raster-brightness-min', lo)
    map.setPaintProperty(l.id, 'raster-brightness-max', hi)
    map.setPaintProperty(l.id, 'raster-contrast', contrast)
  }
  // a town's gardens aren't green under snow, and there are no streets on the moon
  for (const l of ['ch-town-garden', 'ch-town-kerb', 'ch-town-street']) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', look === 'moon' || (look === 'snow' && l === 'ch-town-garden') ? 'none' : 'visible')
  // no town on the moon: the style's own buildings go with the layer's
  if (map.getLayer('building-3d')) map.setLayoutProperty('building-3d', 'visibility', look === 'moon' ? 'none' : 'visible')
}
