import { beforeEach, describe, expect, it } from 'vitest'
import { JourneyPrefsSchema } from '@shared/settings'
import { chooseRoad, dropRoadThisRide, endRoadDrop, freeRideRoadStore, nextRideOnJourney, wantsRoad } from './road'

describe('Road on a free ride', () => {
  beforeEach(() => freeRideRoadStore.setState({ road: null, dropped: false }))

  it('is where a free ride on a journey starts', () => {
    expect(wantsRoad()).toBe(true)
  })

  it('↑/↓ drops only the ride under way to Slope: the next one starts in Road again', () => {
    dropRoadThisRide()
    expect(wantsRoad()).toBe(false)
    endRoadDrop()
    expect(wantsRoad()).toBe(true)
  })

  it('another mode picked from the switch is kept for the rides after, until Road is picked again', () => {
    chooseRoad(false)
    endRoadDrop()
    expect(wantsRoad()).toBe(false)
    chooseRoad(true)
    expect(wantsRoad()).toBe(true)
    // picking Road takes back a drop to Slope at once
    dropRoadThisRide()
    chooseRoad(true)
    expect(wantsRoad()).toBe(true)
  })

  it('is offered for the next ride only when it goes on a journey', () => {
    const prefs = JourneyPrefsSchema.parse({})
    expect(nextRideOnJourney(prefs, null)).toBe(true)
    expect(nextRideOnJourney(prefs, { kind: 'none' })).toBe(false)
    expect(nextRideOnJourney(prefs, { kind: 'drop', courseId: 'stelvio' })).toBe(true)
    // Journeys off: scenery, never Road
    expect(nextRideOnJourney({ ...prefs, enabled: false }, { kind: 'drop', courseId: 'stelvio' })).toBe(false)
    expect(nextRideOnJourney({ ...prefs, mode: 'none' }, null)).toBe(false)
  })
})
