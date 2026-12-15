import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRoute } from '@core/routes/route'
import type { Route } from '@core/routes/model'
import { DEFAULT_SETTINGS } from '@shared/settings'
import type { RouteEntry } from '../../routes/routes-repo'
import { settingsStore } from '../../stores/settings'
import { RouteMap } from './RouteMap'

// the photo map needs WebGL: a stand-in says it's there
vi.mock('../community/crew/CourseMap', () => ({ CourseMap: () => <div data-testid="race-course-map" /> }))

// a few km north out of Little Elm
const points = Array.from({ length: 40 }, (_, i) => ({ lat: 33.1568 + i * 0.001, lon: -96.94373, ele: 165 + (i % 7), distM: i * 111 }))
const route = (o: { source?: Route['source']; public?: boolean } = {}): Route => {
  const r = buildRoute(points, { id: 'abc123', name: 'Little Elm bike', source: o.source ?? 'gpx' })
  return o.public ? { ...r, public: true } : r
}
const entry = (o: Partial<RouteEntry> = {}): RouteEntry => ({
  id: 'abc123',
  name: 'Little Elm bike',
  source: 'gpx',
  builtin: false,
  sharedTrack: null,
  distanceM: 4300,
  elevationGainM: 20,
  maxGradePct: 1,
  hasTimes: false,
  loop: false,
  thumb: { ele: [], grade: [] },
  importedAt: 1,
  public: false,
  ...o,
})
const realMap = (v: 'famous' | 'all' | 'off') => settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, realMap: v } }, true)

afterEach(() => {
  cleanup()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

describe('a route’s map in its dialog', () => {
  it('shows a race course saved from the race on the race page’s map, under the default setting', async () => {
    realMap('famous')
    render(<RouteMap route={route({ public: true })} entry={entry({ public: true })} />)
    expect(await screen.findByTestId('race-course-map')).toBeTruthy()
    expect(screen.queryByTestId('route-map')).toBeNull()
  })

  it('keeps the rider’s own import offline under the default, and says how to see it on the map', () => {
    realMap('famous')
    render(<RouteMap route={route()} entry={entry()} />)
    expect(screen.getByTestId('route-map')).toBeTruthy()
    expect(screen.queryByTestId('race-course-map')).toBeNull()
    expect(screen.getByTestId('route-map-hint').textContent).toContain('For my imported routes too')
  })

  it('shows the rider’s own import on the map under For my imported routes too', async () => {
    realMap('all')
    render(<RouteMap route={route()} entry={entry()} />)
    expect(await screen.findByTestId('race-course-map')).toBeTruthy()
  })

  it('asks no map service with Real map off', () => {
    realMap('off')
    render(<RouteMap route={route({ public: true })} entry={entry({ public: true })} />)
    expect(screen.getByTestId('route-map')).toBeTruthy()
    expect(screen.queryByTestId('race-course-map')).toBeNull()
    expect(screen.getByTestId('route-map-hint').textContent).toContain('Turn on')
    cleanup()
    // the rider's own import needs more than on
    render(<RouteMap route={route()} entry={entry()} />)
    expect(screen.getByTestId('route-map-hint').textContent).toContain('For my imported routes too')
  })

  it('draws a demo route or a shared track as its outline, with no hint, as there are no real streets under it', () => {
    realMap('all')
    render(<RouteMap route={route({ source: 'synthetic' })} entry={entry({ builtin: true, source: 'synthetic' })} />)
    expect(screen.getByTestId('route-map')).toBeTruthy()
    expect(screen.queryByTestId('race-course-map')).toBeNull()
    expect(screen.queryByTestId('route-map-hint')).toBeNull()
    cleanup()
    render(<RouteMap route={route()} entry={entry({ builtin: true, sharedTrack: 'velodrome' })} />)
    expect(screen.queryByTestId('race-course-map')).toBeNull()
  })
})
