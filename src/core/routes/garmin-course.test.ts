import { describe, expect, it } from 'vitest'
import { GARMIN_MAX_POINTS, garminCourse } from './garmin-course'
import type { ProfilePoint } from './model'

/** A profile every 10 m heading north, climbing 1 m every 100 m. */
const profile = (km: number): ProfilePoint[] =>
  Array.from({ length: Math.round((km * 1000) / 10) + 1 }, (_, i) => ({ distM: i * 10, ele: 100 + i * 0.1, gradePct: 1, lat: 36.8 + i * 0.00009, lon: -76.3 }))

describe('garminCourse', () => {
  it('thins the profile to a point every 50 m, ends kept, with the route’s climbing', () => {
    const r = garminCourse({ name: 'Dismal Swamp loop', profile: profile(5), summary: { distanceM: 5000, elevationGainM: 50.04, elevationLossM: 0 } })
    if (!r.ok) throw new Error(r.problem)
    expect(r.course).toMatchObject({ courseName: 'Dismal Swamp loop', distance: 5000, elevationGain: 50, elevationLoss: 0, activityType: 'ROAD_CYCLING', coordinateSystem: 'WGS84' })
    expect(r.course.geoPoints).toHaveLength(101)
    expect(r.course.geoPoints[0]).toEqual({ latitude: 36.8, longitude: -76.3, elevation: 100 })
    expect(r.course.geoPoints.at(-1)).toEqual({ latitude: 36.845, longitude: -76.3, elevation: 150 })
  })

  it('spreads a long course out to Garmin’s most points, and refuses one too long for them', () => {
    const r = garminCourse({ name: 'Long', profile: profile(700), summary: { distanceM: 700_000, elevationGainM: 7000, elevationLossM: 0 } })
    if (!r.ok) throw new Error(r.problem)
    expect(r.course.geoPoints.length).toBeLessThanOrEqual(GARMIN_MAX_POINTS)
    expect(garminCourse({ name: 'Too long', profile: profile(1100), summary: { distanceM: 1_100_000, elevationGainM: 0, elevationLossM: 0 } })).toMatchObject({ ok: false })
  })

  it('has nothing to send without a track', () => {
    expect(garminCourse({ name: 'x', profile: [], summary: { distanceM: 0, elevationGainM: 0, elevationLossM: 0 } })).toMatchObject({ ok: false })
  })
})
