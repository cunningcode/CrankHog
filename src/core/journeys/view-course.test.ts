import { describe, expect, it } from 'vitest'
import { sharedTrackRoutes } from '../openbikenet/tracks'
import { RoutePlan } from '../ride/route-plan'
import { haversineM } from '../routes/geo'
import { sampleAt } from '../routes/lookup'
import { demoRoutes, syntheticRoute } from '../routes/synthetic'
import { FLAT_COURSES, flatCourseAt } from './flat-courses'
import { flatViewCourse, flatViewTick, madeUpRouteCourse, madeUpRouteTick } from './view-course'

const RIDER = { riderKg: 75, bikeKg: 8.5, cda: 0.35, crr: 0.0033, ftpW: 250 }

describe('a Flat ride’s road in 3D', () => {
  it('has road well ahead and behind wherever on a lap the rider is, on every flat course', () => {
    for (const c of FLAT_COURSES) {
      const course = flatViewCourse(c)
      for (const d of [0, 1, c.lapM / 2, c.lapM - 1, c.lapM, 7.3 * c.lapM]) {
        const t = flatViewTick(course, d, 9)
        expect(t.positionM).toBeGreaterThanOrEqual(1500)
        expect(course.lengthM - t.positionM).toBeGreaterThanOrEqual(1500)
      }
    }
  })

  it('puts the rider where the ride’s own positions have them, lap after lap', () => {
    for (const c of FLAT_COURSES) {
      const course = flatViewCourse(c)
      for (let d = 0; d < 2.5 * c.lapM; d += 777) {
        const t = flatViewTick(course, d, 9)
        const at = flatCourseAt(c, d)
        // corners are cut by a few metres at most
        expect(haversineM(t.lat, t.lon, at.lat, at.lon)).toBeLessThan(5)
        const p = sampleAt(course.route.profile, t.positionM)
        expect(haversineM(t.lat, t.lon, p.lat, p.lon)).toBeLessThan(0.5)
      }
    }
  })

  it('goes back exactly a lap as one ends, and is flat', () => {
    const c = FLAT_COURSES[0]!
    const course = flatViewCourse(c)
    const before = flatViewTick(course, c.lapM - 2, 9)
    const after = flatViewTick(course, c.lapM + 2, 9)
    expect(after.positionM - before.positionM).toBeCloseTo(4 - course.loopM!, 6)
    expect(after.rideM).toBe(c.lapM + 2)
    expect(course.route.profile.every((p) => p.ele === 0 && p.gradePct === 0)).toBe(true)
    const p = course.route.profile
    expect(p.every((q, i) => i === 0 || q.distM > p[i - 1]!.distM)).toBe(true)
  })
})

describe('a demo route’s road in 3D', () => {
  it('is for demo routes and shared tracks alone', () => {
    expect(madeUpRouteCourse({ ...demoRoutes()[0]!, source: 'gpx' })).toBeNull()
    for (const r of [...demoRoutes(), ...sharedTrackRoutes()]) expect(madeUpRouteCourse(r)).toMatchObject({ madeUp: true, name: r.name })
  })

  it('lays a short track end to end, and rides it lap after lap in place', () => {
    const track = sharedTrackRoutes().reduce((a, b) => (a.distanceM < b.distanceM ? a : b))
    const course = madeUpRouteCourse(track)!
    expect(course.loopM).toBe(track.distanceM)
    const plan = new RoutePlan(track, { mode: 'reactive', rider: RIDER, laps: 5 })
    let laps = 0
    let last: number | null = null
    for (let k = 0; k < 1200; k++) {
      const { route } = plan.tick({ now: k * 250, movingS: k / 4, dtS: 0.25, power: 250, cadence: 90, hr: 140 })
      if (route.finished) break
      const t = madeUpRouteTick(course, route)
      const p = sampleAt(course.route.profile, t.positionM)
      expect(haversineM(route.lat, route.lon, p.lat, p.lon)).toBeLessThan(1)
      expect(t.positionM).toBeGreaterThanOrEqual(1500)
      if (last !== null && t.positionM < last - 50) laps++
      last = t.positionM
    }
    expect(laps).toBeGreaterThan(1)
  })

  it('keeps a road that ends somewhere else as it is', () => {
    const line = syntheticRoute({ name: 'Hills', shape: 'line', segments: [{ kind: 'climb', lengthM: 3000, gradePct: 5 }] })
    const course = madeUpRouteCourse(line)!
    expect(course.loopM).toBeUndefined()
    expect(course.lengthM).toBe(line.distanceM)
  })
})
