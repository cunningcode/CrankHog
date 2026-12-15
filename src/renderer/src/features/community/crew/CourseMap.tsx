// A crew race's course on a real map (MapLibre), drawn the way riders know a
// race course from Strava: aerial photos (the 3D view's, journeys/photos.ts)
// under the journey map's place and road names (OpenFreeMap), the course in
// orange with arrows the way it goes, a green start and a checkered finish,
// zoom and compass buttons and a scale. Loaded only when the Race tab shows a
// course; with no network or no WebGL it hands back to the outline drawn
// offline (onFail).
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import { Map as MapLibre, Marker, NavigationControl, ScaleControl, setWorkerUrl, type LngLatBoundsLike } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Route } from '@core/routes/model'
import { MAP_STYLE_BASE } from '@shared/map-tiles'
import { useSettings } from '../../../stores/settings'
import { cn } from '../../../ui/cn'
import { keepCreditsFolded } from '../../journeys/credits'
import { addPhotoLayers } from '../../journeys/photos'

setWorkerUrl(workerUrl)

const START_TIMEOUT_MS = 12_000
/** The style's layers that name things; over the photos only these (and the roads, faintly) stay. */
const NAMES = new Set(['place', 'transportation_name', 'water_name', 'waterway'])
/** Arrows along the course, px apart. */
const ARROW_SPACING = 130
/** The arrow image's size, CSS px (drawn at twice that). */
const ARROW_PX = 16

const cssColor = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

/**
 * Over the photos the base map keeps its names, light on a dark halo, and its roads, faint; its fields, water and
 * the rest go. Returns the first layer kept, which the photos go under.
 */
function overPhotos(m: MapLibre): string | undefined {
  const light = cssColor('--color-board', '#ebf1f7')
  const halo = `${cssColor('--color-night', '#111d36')}c0`
  let first: string | undefined
  for (const l of m.getStyle().layers) {
    const from = (l as { 'source-layer'?: string })['source-layer'] ?? ''
    if (l.type === 'line' && from === 'transportation' && /^highway_(major_inner|motorway_inner|minor)$/.test(l.id)) {
      // a hairline the photo shows through, the minor roads only once the streets are big enough to tell apart
      m.setPaintProperty(l.id, 'line-color', light)
      m.setPaintProperty(l.id, 'line-opacity', ['interpolate', ['linear'], ['zoom'], 9, 0.12, 14, 0.3])
      m.setPaintProperty(l.id, 'line-width', ['interpolate', ['linear'], ['zoom'], 9, 0.6, 14, 1.5, 18, 4])
      if (l.id === 'highway_minor') m.setLayerZoomRange(l.id, 13, 24)
    } else if (l.type === 'symbol' && NAMES.has(from) && !/shield/.test(l.id)) {
      m.setPaintProperty(l.id, 'text-color', light)
      m.setPaintProperty(l.id, 'text-halo-color', halo)
      m.setPaintProperty(l.id, 'text-halo-width', 1.5)
    } else {
      m.setLayoutProperty(l.id, 'visibility', 'none')
      continue
    }
    first ??= l.id
  }
  return first
}

/** An arrowhead pointing along the line (MapLibre turns it with the line), in the course's colours. */
function arrowImage(fill: string, edge: string): ImageData | null {
  const s = ARROW_PX * 2
  const c = document.createElement('canvas')
  c.width = c.height = s
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.beginPath()
  ctx.moveTo(s * 0.86, s * 0.5)
  ctx.lineTo(s * 0.2, s * 0.14)
  ctx.lineTo(s * 0.36, s * 0.5)
  ctx.lineTo(s * 0.2, s * 0.86)
  ctx.closePath()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = edge
  ctx.stroke()
  ctx.fillStyle = fill
  ctx.fill()
  return ctx.getImageData(0, 0, s, s)
}

const pin = (kind: 'start' | 'finish') => {
  const d = document.createElement('div')
  d.className = `course-pin course-pin-${kind}`
  d.title = kind === 'start' ? 'Start' : 'Finish'
  return d
}

/**
 * `stretch`: `height` is only the least it takes, and it grows to fill the row it's in (a route's dialog, beside
 * its numbers).
 */
export function CourseMap({
  route,
  height = 340,
  stretch = false,
  className,
  onFail,
}: {
  route: Route
  height?: number
  stretch?: boolean
  className?: string
  onFail: () => void
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const units = useSettings((s) => s.units)
  const failed = useRef(onFail)
  useEffect(() => {
    failed.current = onFail
  })

  useEffect(() => {
    const el = box.current
    if (!el || route.points.length < 2) return
    let started = false
    const fail = () => {
      if (!started) failed.current()
    }
    const timer = setTimeout(fail, START_TIMEOUT_MS)
    let m: MapLibre
    try {
      m = new MapLibre({ container: el, style: `${MAP_STYLE_BASE}/positron`, attributionControl: { compact: true }, fadeDuration: 0, cooperativeGestures: true, maxZoom: 18 })
    } catch {
      clearTimeout(timer)
      failed.current()
      return
    }
    m.addControl(new NavigationControl({ visualizePitch: false }), 'top-left')
    m.addControl(new ScaleControl({ unit: units === 'imperial' ? 'imperial' : 'metric', maxWidth: 110 }), 'bottom-left')
    // the credits (i) start closed, as on the journey map, so they never sit over the course
    const unfold = keepCreditsFolded(el)
    m.on('error', () => {
      if (!started) fail()
    })
    m.on('load', () => {
      started = true
      clearTimeout(timer)
      const b = route.bounds
      addPhotoLayers(m, [b.minLon, b.minLat, b.maxLon, b.maxLat], overPhotos(m))
      // seen flat from above, the government photos look washed out beside the satellite maps riders know: a little
      // more colour and contrast (the 3D view keeps them as they are, under its own light and haze)
      for (const l of m.getStyle().layers) {
        if (!l.id.startsWith('ch-photo-')) continue
        m.setPaintProperty(l.id, 'raster-saturation', 0.25)
        m.setPaintProperty(l.id, 'raster-contrast', 0.12)
      }
      const orange = cssColor('--color-course', '#fc5200')
      const edge = cssColor('--color-course-edge', '#7a2600')
      m.addSource('course', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.points.map((p) => [p.lon, p.lat]) } },
      })
      m.addLayer({ id: 'course-edge', type: 'line', source: 'course', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': edge, 'line-width': 5.5 } })
      m.addLayer({ id: 'course', type: 'line', source: 'course', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': orange, 'line-width': 3.5 } })
      const arrow = arrowImage(orange, edge)
      if (arrow) {
        m.addImage('course-arrow', arrow, { pixelRatio: 2 })
        m.addLayer({
          id: 'course-arrows',
          type: 'symbol',
          source: 'course',
          layout: {
            'symbol-placement': 'line',
            'symbol-spacing': ARROW_SPACING,
            'icon-image': 'course-arrow',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-rotation-alignment': 'map',
            'icon-keep-upright': false,
          },
        })
      }
      // the finish first, so a start in the same place (a loop) sits on top of it
      const first = route.points[0]!
      const last = route.points.at(-1)!
      new Marker({ element: pin('finish') }).setLngLat([last.lon, last.lat]).addTo(m)
      new Marker({ element: pin('start') }).setLngLat([first.lon, first.lat]).addTo(m)
      m.fitBounds([[b.minLon, b.minLat], [b.maxLon, b.maxLat]] as LngLatBoundsLike, { padding: 36, duration: 0 })
    })
    return () => {
      clearTimeout(timer)
      unfold()
      m.remove()
    }
  }, [route, units])

  return (
    <div
      ref={box}
      className={cn('course-map w-full overflow-hidden rounded-2xl border border-line bg-panel-2', className)}
      style={stretch ? { minHeight: height } : { height }}
      role="img"
      aria-label={`${route.name} on a map`}
      data-testid="race-course-map"
    />
  )
}
