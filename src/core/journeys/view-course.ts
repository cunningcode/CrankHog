// The roads of rides that aren't anywhere, for the 3D view alone: a Flat ride
// goes round its flat course, and a demo route or a shared track is ridden
// where it's drawn. The country round them is made up (made-land.ts). It's
// only a view: the plan alone has the trainer, the distance and the speed, a
// Flat ride's grade stays its own, and nothing here is recorded or saved.
//
// A lap has no end, but a course does, so laps are laid end to end and the
// rider is kept on a middle one: there's always road ahead and behind.
import type { RouteProgress } from '../ride/route-plan'
import { haversineM } from '../routes/geo'
import type { ProfilePoint, Route } from '../routes/model'
import type { JourneyCourse } from './course'
import { flatCourseAt, type FlatCourse } from './flat-courses'
import { routeViewTick } from './route-view'
import type { JourneyTick } from './types'

/** This much road on each side of the rider's lap, m: past what the 3D view plants ahead. */
const ROAD_AROUND_M = 1500
/** A flat course's corners are rounded to this, m. */
const FLAT_STEP_M = 10
/** A route that ends this close to where it starts is a lap, m. */
const CLOSED_M = 50

const lapsAround = (lapM: number) => Math.ceil(ROAD_AROUND_M / lapM)

/** Where the lap the rider is kept on starts, m along the course. */
const lapStart = (c: JourneyCourse) => (c.loopM ? ((Math.round(c.lengthM / c.loopM) - 1) / 2) * c.loopM : 0)

/** One lap's profile as a course, laid end to end when it closes. */
function viewCourse(id: string, name: string, lap: readonly ProfilePoint[], lapM: number, closed: boolean, like: Partial<Route> = {}): JourneyCourse {
  const copies = closed ? lapsAround(lapM) * 2 + 1 : 1
  const profile: ProfilePoint[] = []
  for (let k = 0; k < copies; k++) {
    // each lap's last point is the next one's first
    for (const p of k < copies - 1 ? lap.slice(0, -1) : lap) profile.push({ ...p, distM: p.distM + k * lapM })
  }
  const eles = lap.map((p) => p.ele)
  const lats = lap.map((p) => p.lat)
  const lons = lap.map((p) => p.lon)
  const min = (a: number[]) => a.reduce((m, v) => Math.min(m, v), Infinity)
  const max = (a: number[]) => a.reduce((m, v) => Math.max(m, v), -Infinity)
  const lengthM = lapM * copies
  const route: Route = {
    id,
    name,
    source: 'synthetic',
    points: profile.map(({ lat, lon, ele, distM }) => ({ lat, lon, ele, distM })),
    profile,
    distanceM: lengthM,
    elevationGainM: (like.elevationGainM ?? 0) * copies,
    elevationLossM: (like.elevationLossM ?? 0) * copies,
    maxGradePct: like.maxGradePct ?? 0,
    minGradePct: like.minGradePct ?? 0,
    hasTimes: false,
    bounds: { minLat: min(lats), maxLat: max(lats), minLon: min(lons), maxLon: max(lons), minEle: min(eles), maxEle: max(eles) },
  }
  return { id, name, kind: 'route', start: 'the start', end: 'the finish', route, lengthM, milestones: [], bridges: [], madeUp: true, ...(closed ? { loopM: lapM } : {}) }
}

/** A Flat ride's road: its flat course's lap, dead flat. `name` where the ride isn't said to be on that course (no map on Strava). */
export function flatViewCourse(c: FlatCourse, name = c.name): JourneyCourse {
  const n = Math.ceil(c.lapM / FLAT_STEP_M)
  const lap: ProfilePoint[] = []
  for (let i = 0; i <= n; i++) {
    const distM = (i / n) * c.lapM
    // the last point is the first again, exactly
    lap.push({ distM, ele: 0, gradePct: 0, ...flatCourseAt(c, i === n ? 0 : distM) })
  }
  return viewCourse(`flat:${c.id}`, name, lap, c.lapM, true)
}

/** A demo route's or a shared track's road, or null for a real one (routeViewCourse has those). */
export function madeUpRouteCourse(route: Route): JourneyCourse | null {
  const { profile } = route
  if (route.source !== 'synthetic' || profile.length < 2) return null
  const a = profile[0]!
  const b = profile[profile.length - 1]!
  const closed = haversineM(a.lat, a.lon, b.lat, b.lon) <= CLOSED_M && Math.abs(a.ele - b.ele) < 1
  return viewCourse(`demo:${route.id}`, route.name, profile, route.distanceM, closed, route)
}

/** A Flat ride `distM` in, on its view course. */
export function flatViewTick(course: JourneyCourse, distM: number, speedMps: number): JourneyTick {
  const lapM = course.loopM ?? course.lengthM
  const startM = lapStart(course)
  const d = Number.isFinite(distM) && distM > 0 ? distM : 0
  const positionM = startM + (d % lapM)
  const p = course.route.profile
  // evenly spaced, so where it is needs no search
  const f = (positionM / course.lengthM) * (p.length - 1)
  const i = Math.min(p.length - 2, Math.floor(f))
  const u = f - i
  return {
    courseId: course.id,
    journeyId: null,
    name: course.name,
    kind: course.kind,
    lengthM: course.lengthM,
    startM,
    rideM: d,
    positionM,
    progressM: 0,
    reversed: false,
    lat: p[i]!.lat + (p[i + 1]!.lat - p[i]!.lat) * u,
    lon: p[i]!.lon + (p[i + 1]!.lon - p[i]!.lon) * u,
    ele: 0,
    gradePct: 0,
    terrain: 'flat',
    scenery: true,
    speedMps,
    finished: false,
    next: null,
    routeRide: true,
  }
}

/** A ride of a demo route or a shared track, on its view course. */
export function madeUpRouteTick(course: JourneyCourse, r: RouteProgress): JourneyTick {
  const lapM = course.loopM ?? course.lengthM
  const startM = lapStart(course)
  const tick = routeViewTick({ ...course, lengthM: lapM }, r)
  return { ...tick, startM, positionM: startM + tick.positionM, progressM: startM ? 0 : tick.progressM }
}
