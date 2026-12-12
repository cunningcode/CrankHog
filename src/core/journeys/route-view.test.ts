import { describe, expect, it } from 'vitest'
import { RoutePlan, type RouteTick } from '../ride/route-plan'
import type { Route } from '../routes/model'
import { demoRoutes, syntheticRoute } from '../routes/synthetic'
import { sharedTrackRoutes } from '../openbikenet/tracks'
import { routeViewCourse, routeViewTick } from './route-view'

const RIDER = { riderKg: 75, bikeKg: 8.5, cda: 0.35, crr: 0.0033, ftpW: 250 }
/** A real road (as a GPX import is): 12 km, flat, a 4 % climb, flat. */
const gpx: Route = {
  ...syntheticRoute({
    name: 'Race bike course',
    segments: [
      { kind: 'flat', lengthM: 5000 },
      { kind: 'climb', lengthM: 2000, gradePct: 4 },
      { kind: 'flat', lengthM: 5000 },
    ],
  }),
  source: 'gpx',
}
const loop: Route = { ...demoRoutes().find((r) => r.id === 'demo-test-loop')!, source: 'gpx' }

/** Ticks at 4 Hz to `toS` of moving time at `w` watts. */
function ride(plan: RoutePlan, toS: number, w = 250): RouteTick[] {
  const out: RouteTick[] = []
  for (let k = 1; k <= toS * 4; k++) out.push(plan.tick({ now: k * 250, movingS: k / 4, dtS: 0.25, power: w, cadence: 90, hr: 140 }))
  return out
}

describe('a route ride on the map and in 3D', () => {
  it('shows a real road, and keeps demo shapes and the shared tracks to the Pixel Road', () => {
    const course = routeViewCourse(gpx)!
    expect(course).toMatchObject({ id: `route:${gpx.id}`, kind: 'route', name: 'Race bike course', lengthM: gpx.distanceM })
    expect(course.route).toBe(gpx)
    for (const demo of demoRoutes()) expect(routeViewCourse(demo)).toBeNull()
    for (const track of sharedTrackRoutes()) expect(routeViewCourse(track)).toBeNull()
  })

  it('carries a public course’s mark to the course, where the real map is decided', () => {
    expect(routeViewCourse(gpx)!.public).toBeUndefined()
    expect(routeViewCourse({ ...gpx, public: true })!.public).toBe(true)
  })

  it('puts the rider where the route ride is, at its grade and speed, and never anywhere of its own', () => {
    const course = routeViewCourse(gpx)!
    const ticks = ride(new RoutePlan(gpx, { mode: 'reactive', rider: RIDER }), 900)
    for (const t of [ticks[40]!, ticks[2000]!, ticks.at(-1)!]) {
      const v = routeViewTick(course, t.route)
      expect(v).toMatchObject({ courseId: course.id, journeyId: null, routeRide: true, terrain: 'real', scenery: false, reversed: false, startM: 0 })
      expect(v.positionM).toBe(t.route.distM)
      expect(v.rideM).toBe(t.route.riddenM)
      expect(v.progressM).toBe(t.route.riddenM)
      expect(v.lengthM).toBe(t.route.totalM)
      expect([v.lat, v.lon, v.ele, v.gradePct, v.speedMps]).toEqual([t.route.lat, t.route.lon, t.route.ele, t.route.gradePct, t.route.speedMps])
    }
    // up the climb: the route's own grade, the one the trainer is given
    const climbing = ticks.find((t) => t.route.distM > 5500 && t.route.distM < 6500)!
    expect(routeViewTick(course, climbing.route).gradePct).toBeCloseTo(4, 0)
  })

  it('names what’s next: halfway, then the finish, and nothing once it’s reached', () => {
    const course = routeViewCourse(gpx)!
    const plan = new RoutePlan(gpx, { mode: 'reactive', rider: RIDER })
    const start = routeViewTick(course, ride(plan, 2)[7]!.route)
    expect(start.next).toMatchObject({ name: 'Halfway', kind: 'halfway' })
    expect(start.next!.inM).toBeCloseTo(course.lengthM / 2 - start.positionM, 6)
    const ticks = ride(plan, 2400, 400)
    const late = ticks.find((t) => t.route.distM > course.lengthM * 0.75)!
    expect(routeViewTick(course, late.route).next).toMatchObject({ name: 'the finish', kind: 'finish' })
    const done = ticks.at(-1)!
    expect(done.route.finished).toBe(true)
    const v = routeViewTick(course, done.route)
    // on the line, still, while the route ride rolls on off the road for the cool-down
    expect(v).toMatchObject({ finished: true, next: null, speedMps: 0, positionM: course.lengthM, progressM: done.route.totalM })
    expect(done.route.speedMps).toBeGreaterThan(0)
  })

  it('counts a ride of laps as the whole ride, the rider going round the same road', () => {
    const course = routeViewCourse(loop)!
    const plan = new RoutePlan(loop, { mode: 'steady', rider: RIDER, laps: 3 })
    const ticks = ride(plan, 3600)
    const first = routeViewTick(course, ticks[20]!.route)
    expect(first.lengthM).toBeCloseTo(3 * course.lengthM, 6)
    expect(first.next).toMatchObject({ name: 'Lap 2 of 3', inM: course.lengthM - first.positionM })
    const second = ticks.find((t) => t.route.lap === 1)!
    const v = routeViewTick(course, second.route)
    // back at the start of the road, with a lap behind it: all of it done, two laps still to go
    expect(v.positionM).toBeLessThan(50)
    expect(v.progressM).toBeGreaterThan(course.lengthM)
    expect(v.next!.name).toBe('Lap 3 of 3')
    const last = ticks.find((t) => t.route.lap === 2)!
    expect(routeViewTick(course, last.route).next).toMatchObject({ name: 'the finish', kind: 'finish' })
  })
})
