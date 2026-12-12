import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { routeViewCourse } from '@core/journeys/route-view'
import { RoutePlan, type RouteTick } from '@core/ride/route-plan'
import type { Route } from '@core/routes/model'
import { demoRoutes, syntheticRoute } from '@core/routes/synthetic'
import type { AppSettings } from '@shared/settings'
import { courseTickOf, rideStore } from '../../stores/ride'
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

/** A route ride under way as the ride runner sets it up: the course its views show (none for a demo), and a tick. */
function routeRide(route: Route): RouteTick {
  const plan = new RoutePlan(route, { mode: 'reactive', rider: RIDER })
  let tick = plan.tick({ now: 0, movingS: 0, dtS: 0.25, power: 200, cadence: 90, hr: 140 })
  for (let k = 1; k <= 40; k++) tick = plan.tick({ now: k * 250, movingS: k / 4, dtS: 0.25, power: 200, cadence: 90, hr: 140 })
  rideStore.setState({ active: true, rideId: 'r1', journeyCourse: routeViewCourse(route), plan: tick })
  return tick
}

function viewsWith(realMap: AppSettings['journeys']['realMap'], rideAlong: AppSettings['coach']['rideAlong'] = 'open') {
  settingsStore.setState({ coach: { ...SETTINGS.coach, rideAlong }, journeys: { ...SETTINGS.journeys, realMap, view: '3d' } })
  return renderHook(() => usePanelView()).result.current
}

describe('the views of a route ride', () => {
  it('offers the map and the Pixel Road on an imported course, and 3D too where its real map is allowed (All)', () => {
    routeRide(gpx)
    expect(viewsWith('famous')).toEqual({ views: ['map', 'road'], shown: 'map' })
    expect(viewsWith('all')).toEqual({ views: ['3d', 'map', 'road'], shown: '3d' })
    expect(viewsWith('off').views).toEqual(['map', 'road'])
    // the ride-along turned off: the map views alone
    expect(viewsWith('all', 'off').views).toEqual(['3d', 'map'])
  })

  it('gives a crew race’s course, which is public, the real map and 3D under the default setting', () => {
    routeRide({ ...gpx, public: true })
    expect(viewsWith('famous')).toEqual({ views: ['3d', 'map', 'road'], shown: '3d' })
    // off is off, public or not
    expect(viewsWith('off').views).toEqual(['map', 'road'])
  })

  it('keeps demo routes and the shared tracks to the Pixel Road', () => {
    routeRide(demoRoutes()[0]!)
    expect(rideStore.getState().journeyCourse).toBeNull()
    expect(viewsWith('all')).toEqual({ views: ['road'], shown: 'road' })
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
