// A route ride on the journey views: the map, 3D and the full window's road
// ahead read a course and a JourneyTick, so a route ride of a real road gets
// its route as a course and its own position as a tick. It's only a reading of
// the route ride: the RoutePlan alone has the trainer, the distance and the
// speed, and nothing here moves a second dot, records a journey or saves any
// progress. Demo routes (and the shared tracks, built the same way) are shapes
// at an arbitrary spot, with nowhere to be on a map: 3D draws them over made-up
// country (view-course.ts), and they have no Map.
import type { RouteProgress } from '../ride/route-plan'
import type { Route } from '../routes/model'
import { courseFromRoute, type JourneyCourse } from './course'
import type { JourneyTick } from './types'

/** The course the views show on a ride of `route`, or null when it isn't a real road. */
export function routeViewCourse(route: Route): JourneyCourse | null {
  if (route.source === 'synthetic' || route.profile.length < 2) return null
  return courseFromRoute(route)
}

/**
 * The route ride's place on `course` (its routeViewCourse) as the views read a journey's. Laps are the whole ride:
 * `lengthM` is every lap and `progressM` what's been ridden of them, while `positionM` is where on the road the rider
 * is. Past the finish the rider stays on the line (the route ride rolls on off the road for the cool-down).
 */
export function routeViewTick(course: JourneyCourse, r: RouteProgress): JourneyTick {
  const positionM = Math.max(0, Math.min(course.lengthM, r.distM))
  return {
    courseId: course.id,
    journeyId: null,
    name: course.name,
    kind: course.kind,
    lengthM: r.totalM,
    startM: 0,
    rideM: r.riddenM,
    positionM,
    progressM: Math.min(r.totalM, r.riddenM),
    reversed: false,
    lat: r.lat,
    lon: r.lon,
    ele: r.ele,
    gradePct: r.gradePct,
    terrain: 'real',
    scenery: false,
    speedMps: r.finished ? 0 : r.speedMps,
    finished: r.finished,
    next: r.finished ? null : nextOnRoute(course, r, positionM),
    routeRide: true,
  }
}

/** What's next: on a ride of laps the next lap (or the finish on the last), otherwise the course's next milestone. */
function nextOnRoute(course: JourneyCourse, r: RouteProgress, positionM: number): JourneyTick['next'] {
  const toLine = Math.max(0, course.lengthM - positionM)
  if (r.laps > 1) return r.lap >= r.laps - 1 ? { name: 'the finish', kind: 'finish', inM: toLine } : { name: `Lap ${r.lap + 2} of ${r.laps}`, kind: 'place', inM: toLine }
  const m = course.milestones.find((ms) => ms.atM > positionM)
  return m ? { name: m.name, kind: m.kind, inM: m.atM - positionM } : null
}
