// A Garmin activity's track as a route, for the outline or the map: the activity's page and its feed card.
import { trackOf, type GarminStreams } from '@core/sport/garmin-detail'
import type { Route } from '@core/routes/model'
import { buildRoute } from '@core/routes/route'

/** The route, or null with no positions (a pool, a treadmill, a rider who keeps routes to themselves) or too few. `max`: points to read it from. */
export function garminRoute(g: GarminStreams, as: { id: string; name: string }, max?: number): Route | null {
  const track = trackOf(g, max)
  if (!track) return null
  let dist = 0
  const points = track.map((p, i) => {
    if (i > 0) dist += haversine(track[i - 1]!, p)
    return { lat: p.lat, lon: p.lon, ele: p.ele, distM: dist, t: p.t * 1000 }
  })
  try {
    return buildRoute(points, { ...as, source: 'fit' })
  } catch {
    return null
  }
}

function haversine(p: { lat: number; lon: number }, q: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180
  const dLat = r(q.lat - p.lat)
  const dLon = r(q.lon - p.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(p.lat)) * Math.cos(r(q.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}
