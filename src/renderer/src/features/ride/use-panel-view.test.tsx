import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { routeViewCourse } from '@core/journeys/route-view'
import { flatCourse } from '@core/journeys/flat-courses'
import { flatViewCourse, madeUpRouteCourse } from '@core/journeys/view-course'
import { IDLE_TICK } from '@core/ride/plan'
import { RoutePlan, type RouteTick } from '@core/ride/route-plan'
import type { Route } from '@core/routes/model'
import { demoRoutes, syntheticRoute } from '@core/routes/synthetic'
import type { AppSettings } from '@shared/settings'
import { courseTickOf, rideStore, viewCourseOf, viewTickOf } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { usePanelView } from './use-panel-view'

const RIDE = rideStore.getState()
const SETTINGS = settingsStore.getState()
afterEach(() => {
  rideStore.setState(RIDE, true)
  settingsStore.setState(SETTINGS, true)
})

const RIDER = { riderKg: 75, bikeKg: 8.5, cda: 0.35, crr: 0.0033, ftpW: 250 }
/** An imported GPX course, a real road. */
const gpx: Route = { ...syntheticRoute({ name: 'Hills', segments: [{ kind: 'climb', lengthM: 3000, gradePct: 5 }] }), source: 'gpx' }

/** A route ride under way as the ride runner sets it up: the course its views show (a demo's only in 3D), and a tick. */
function routeRide(route: Route): RouteTick {
  const plan = new RoutePlan(route, { mode: 'reactive', rider: RIDER })
  let tick = plan.tick({ now: 0, movingS: 0, dtS: 0.25, power: 200, cadence: 90, hr: 140 })
  for (let k = 1; k <= 40; k++) tick = plan.tick({ now: k * 250, movingS: k / 4, dtS: 0.25, power: 200, cadence: 90, hr: 140 })
  rideStore.setState({ active: true, rideId: 'r1', journeyCourse: routeViewCourse(route), viewCourse: madeUpRouteCourse(route), plan: tick })
  return tick
}

function viewsWith(
  realMap: AppSettings['journeys']['realMap'],
  rideAlong: AppSettings['coach']['rideAlong'] = 'open',
  madeView: AppSettings['journeys']['madeView'] = 'road',
) {
  settingsStore.setState({ coach: { ...SETTINGS.coach, rideAlong }, journeys: { ...SETTINGS.journeys, realMap, view: '3d', madeView } })
  return renderHook(() => usePanelView()).result.current
}

describe('the views of a route ride', () => {
  it('offers every view on an imported course, on the real map only where that’s allowed (All)', () => {
    routeRide(gpx)
    // without the real map its 3D is made up, so it starts on the flat map it had before, until 3D is picked
    expect(viewsWith('famous')).toEqual({ views: ['3d', 'map', 'road'], shown: 'map', tiles: false, made: true })
    expect(viewsWith('famous', 'open', '3d').shown).toBe('3d')
    expect(viewsWith('all')).toEqual({ views: ['3d', 'map', 'road'], shown: '3d', tiles: true, made: false })
    expect(viewsWith('off')).toEqual({ views: ['3d', 'map', 'road'], shown: 'map', tiles: false, made: true })
    // the ride-along turned off: the map views alone
    expect(viewsWith('all', 'off').views).toEqual(['3d', 'map'])
  })

  it('gives a crew race’s course, which is public, the real map under the default setting', () => {
    routeRide({ ...gpx, public: true })
    expect(viewsWith('famous').tiles).toBe(true)
    // off is off, public or not
    expect(viewsWith('off')).toEqual({ views: ['3d', 'map', 'road'], shown: 'map', tiles: false, made: true })
  })

  it('gives demo routes and the shared tracks 3D, and never a map: they’re nowhere', () => {
    const tick = routeRide(demoRoutes()[0]!)
    const s = rideStore.getState()
    expect(s.journeyCourse).toBeNull()
    expect(viewsWith('all')).toEqual({ views: ['3d', 'road'], shown: 'road', tiles: false, made: true })
    expect(viewsWith('off', 'open', '3d').shown).toBe('3d')
    // only the 3D view knows of its road
    expect(courseTickOf(s)).toBeNull()
    expect(viewCourseOf(s)?.madeUp).toBe(true)
    expect(viewTickOf(s)).toMatchObject({ lat: tick.route.lat, lon: tick.route.lon, rideM: tick.route.riddenM })
    expect(viewTickOf(s)).toBe(viewTickOf(s))
  })

  it('gives a Flat ride 3D too, from its first tick', () => {
    rideStore.setState({ active: true, rideId: 'r2', journeyCourse: null, viewCourse: flatViewCourse(flatCourse('oval')!), plan: null })
    expect(viewsWith('famous')).toEqual({ views: ['road'], shown: 'road', tiles: false, made: true })
    rideStore.setState({ plan: { ...IDLE_TICK, speed: 9, flatRoad: { distM: 120, speedMps: 9 } } })
    // the Pixel Road first, as Flat rides always started, and 3D once the rider picks it
    expect(viewsWith('famous')).toEqual({ views: ['3d', 'road'], shown: 'road', tiles: false, made: true })
    expect(viewsWith('famous', 'open', '3d').shown).toBe('3d')
    expect(viewTickOf(rideStore.getState())).toMatchObject({ rideM: 120, speedMps: 9, ele: 0, gradePct: 0 })
    // the ride-along turned off in Settings: no panel, as before, until the rider has picked 3D
    expect(viewsWith('off', 'off')).toEqual({ views: [], shown: null, tiles: false, made: true })
    expect(viewsWith('off', 'off', '3d')).toEqual({ views: ['3d'], shown: '3d', tiles: false, made: true })
  })

  it('shows the rider where the route ride has them, the same reading each time for the same tick', () => {
    const tick = routeRide(gpx)
    const at = courseTickOf(rideStore.getState())!
    expect(at).toBe(courseTickOf(rideStore.getState()))
    expect(at).toMatchObject({ routeRide: true, positionM: tick.route.distM, lat: tick.route.lat, lon: tick.route.lon, gradePct: tick.route.gradePct })
    // the route ride's tick itself carries no journey: nothing records one or moves one
    expect(tick.journey).toBeUndefined()
  })
})
