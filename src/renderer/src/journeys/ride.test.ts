import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type JourneyPrefs } from '@shared/settings'
import { settingsStore } from '../stores/settings'
import { chooseJourney } from './choice'
import { saveJourney } from './repo'
import { defaultChoice, prepareRideJourney, shownDefault } from './ride'

const athlete = { ftpW: 250, weightKg: 75 }
const journeys = (p: Partial<JourneyPrefs>) => settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, ...p } }, true)

beforeEach(() => chooseJourney(null))

describe('prepareRideJourney with the defaults', () => {
  it('drops a ride nobody chose for somewhere famous, as a real journey with GPS, so Strava draws the map', async () => {
    settingsStore.setState(DEFAULT_SETTINGS, true)
    expect(DEFAULT_SETTINGS.journeys).toMatchObject({ enabled: true, mode: 'drop', gps: true })
    const rj = await prepareRideJourney({ athlete })
    expect(rj?.scenery).toBe(false)
    expect(rj?.journey).toBeNull()
    expect(rj?.course.kind).toBe('drop')
    expect(rj?.layer.opts).toMatchObject({ scenery: false, gps: true, startM: 0 })
  })
})

describe('defaultChoice: your journey first, else somewhere random (Ray, December 2026)', () => {
  const prefs = (p: Partial<JourneyPrefs>): JourneyPrefs => ({ ...DEFAULT_SETTINGS.journeys, ...p })
  it('carries on the journey under way, whichever of drop or continue is stored', () => {
    expect(defaultChoice(prefs({ mode: 'drop', activeId: 'j1' }))).toEqual({ kind: 'continue', journeyId: 'j1' })
    expect(defaultChoice(prefs({ mode: 'continue', activeId: 'j1' }))).toEqual({ kind: 'continue', journeyId: 'j1' })
  })
  it('drops somewhere random with no journey going', () => {
    expect(defaultChoice(prefs({ mode: 'drop', activeId: null }))).toEqual({ kind: 'drop', courseId: null })
    expect(defaultChoice(prefs({ mode: 'continue', activeId: null }))).toEqual({ kind: 'drop', courseId: null })
  })
  it('keeps No journey over a journey under way', () => {
    expect(defaultChoice(prefs({ mode: 'none', activeId: 'j1' }))).toEqual({ kind: 'none' })
  })
})

describe('prepareRideJourney with Journeys off', () => {
  it('goes somewhere at random just for the view, with nothing of where in the ride', async () => {
    journeys({ enabled: false, mode: 'drop', gps: true })
    const rj = await prepareRideJourney({ athlete })
    expect(rj?.scenery).toBe(true)
    expect(rj?.journey).toBeNull()
    expect(rj?.layer.opts).toMatchObject({ scenery: true, gps: false })
  })

  it('shows no map on any ride once the rider has said so in Settings', async () => {
    journeys({ enabled: false, mode: 'none' })
    expect(await prepareRideJourney({ athlete })).toBeNull()
    expect(await prepareRideJourney({ athlete })).toBeNull()
  })

  it('still lets one ride go somewhere when the rider picks it under Where to?', async () => {
    journeys({ enabled: false, mode: 'none' })
    chooseJourney({ kind: 'drop', courseId: null })
    expect((await prepareRideJourney({ athlete }))?.scenery).toBe(true)
    // and only that ride
    expect(await prepareRideJourney({ athlete })).toBeNull()
  })
})

describe('shownDefault: what "Where to?" and the route card show, matching the ride', () => {
  const prefs = (p: Partial<JourneyPrefs>): JourneyPrefs => ({ ...DEFAULT_SETTINGS.journeys, ...p })
  it('is defaultChoice whenever the journey is on offer, under every mode', () => {
    for (const mode of ['drop', 'continue', 'none'] as const)
      for (const activeId of ['j1', null]) expect(shownDefault(prefs({ mode, activeId }), [{ id: 'j1' }])).toEqual(defaultChoice(prefs({ mode, activeId })))
  })
  it('carries on under the default drop mode, as the ride does (the review\'s WhereTo case)', () => {
    expect(shownDefault(prefs({ mode: 'drop', activeId: 'j1' }), [{ id: 'j1' }])).toEqual({ kind: 'continue', journeyId: 'j1' })
  })
  it('shows somewhere random for a journey it can\'t offer', () => {
    expect(shownDefault(prefs({ mode: 'drop', activeId: 'gone' }), [{ id: 'j1' }])).toEqual({ kind: 'drop', courseId: null })
  })
})

describe('a journey whose road is gone', () => {
  const gone = { id: 'j-gone', courseId: 'route:deleted', name: 'My loop', kind: 'grand' as const, lengthM: 20_000, progressM: 5000, createdAt: 1, updatedAt: 2, finishedAt: null, rides: [] }
  it('rides somewhere random rather than a flat road with no map', async () => {
    settingsStore.setState(DEFAULT_SETTINGS, true)
    await saveJourney(gone)
    chooseJourney({ kind: 'continue', journeyId: 'j-gone' })
    const rj = await prepareRideJourney({ athlete })
    expect(rj?.journey).toBeNull()
    expect(rj?.course.kind).toBe('drop')
  })
  it('starting on a deleted route does the same', async () => {
    settingsStore.setState(DEFAULT_SETTINGS, true)
    chooseJourney({ kind: 'start', courseId: 'route:deleted' })
    const rj = await prepareRideJourney({ athlete })
    expect(rj?.journey).toBeNull()
    expect(rj?.course.kind).toBe('drop')
  })
})
