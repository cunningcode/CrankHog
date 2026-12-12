import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CrewRace } from '@cloud/crew-race'
import { readCourse } from '@core/crew-race/course'
import { EMPTY_INFO, type StravaRoutes } from '@core/crew-race/info'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { settingsStore } from '../../../stores/settings'
import { Courses } from './RaceTab'

// the photo map needs WebGL: a stand-in says it's there
vi.mock('./CourseMap', () => ({ CourseMap: () => <div data-testid="race-course-map" /> }))
// Ride this course / Download GPX (#188) needs the router: a stand-in says where it is
vi.mock('./CourseActions', () => ({ CourseActions: ({ leg }: { leg: string }) => <div data-testid="course-actions">{leg}</div> }))

// the test browser never fetches a frame (vitest.config.mts): it only notes, in the log, that Strava's card didn't load

const course = (name: string) => readCourse({ v: 1, name, pts: [33.1568, -96.94373, 165.9, 33.1678, -96.94373, 170.2, 33.1788, -96.95373, 172.4] })!
let n = 0
const race = (strava: Partial<StravaRoutes> | null): CrewRace => ({
  id: `r${++n}`,
  crewId: 'c1',
  name: 'Hogback 70.3',
  raceOn: '2027-03-14',
  startsAt: Date.parse('2027-03-14T12:30:00Z'),
  kind: 'tri-70.3',
  bunch: false,
  info: { ...EMPTY_INFO, strava: strava && { swim: null, bike: null, run: null, ...strava } },
  bikeCourse: course('Hogback bike'),
  runCourse: course('Hogback run'),
  swimCourse: null,
  bookie: null,
  bookieStatus: null,
  bookieName: null,
  setBy: null,
  updatedAt: 0,
  basisAt: null,
  betsTaken: false,
})

const card = () => screen.queryByTestId('strava-route-card') as HTMLIFrameElement | null
const eye = () => screen.queryByTestId('course-view')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  localStorage.clear()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

describe('the course card', () => {
  it('shows a Strava route on Strava’s own card, framed straight from Strava', () => {
    render(<Courses race={race({ bike: '3381380222793146826' })} />)
    const src = new URL(card()!.src)
    expect(src.origin).toBe('https://strava-embeds.com')
    expect(src.pathname).toBe('/route/3381380222793146826')
    expect(src.searchParams.get('style')).toBe('hybrid')
    // only the app's own origin and name go with it, never the page's address
    const hash = new URLSearchParams(src.hash.slice(1))
    expect(hash.get('hostPath')).toBe('/')
    expect(hash.get('hostTitle')).toBe('CrankHog')
    expect(card()!.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(screen.queryByTestId('race-course-map')).toBeNull()
  })

  it('flips to CrankHog’s map and back with the eye, and this device remembers', async () => {
    const r = race({ bike: '3381380222793146826' })
    const { unmount } = render(<Courses race={r} />)
    expect(eye()!.getAttribute('aria-label')).toBe('Show CrankHog’s map')
    // the course's own buttons sit under it in either view
    expect(screen.getByTestId('course-actions').textContent).toBe('bike')
    fireEvent.click(eye()!)
    expect(await screen.findByTestId('race-course-map')).toBeTruthy()
    expect(card()).toBeNull()
    expect(eye()!.getAttribute('aria-label')).toBe('Show Strava’s card')
    expect(screen.getByTestId('course-actions').textContent).toBe('bike')
    unmount()
    render(<Courses race={r} />)
    expect(await screen.findByTestId('race-course-map')).toBeTruthy()
    fireEvent.click(eye()!)
    expect(card()).toBeTruthy()
  })

  it('shows the map, with no eye, for a leg that isn’t on Strava', async () => {
    render(<Courses race={race({ run: '3381380932990920264' })} />)
    expect(await screen.findByTestId('race-course-map')).toBeTruthy()
    expect(card()).toBeNull()
    expect(eye()).toBeNull()
    // the run is, so its card is there once it's picked
    fireEvent.click(screen.getByRole('radio', { name: 'Run course' }))
    expect(card()!.src).toContain('/route/3381380932990920264')
  })

  it('asks Strava nothing with Real map off: the outline, no card, no eye', () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, realMap: 'off' } }, true)
    render(<Courses race={race({ bike: '3381380222793146826' })} />)
    expect(card()).toBeNull()
    expect(eye()).toBeNull()
    expect(screen.queryByTestId('race-course-map')).toBeNull()
  })

  it('puts the map in its place when Strava’s card never says it’s up', async () => {
    vi.useFakeTimers()
    render(<Courses race={race({ bike: '3381380222793146826' })} />)
    act(() => vi.advanceTimersByTime(14_000))
    expect(card()).toBeTruthy()
    act(() => vi.advanceTimersByTime(2_000))
    vi.useRealTimers()
    expect(card()).toBeNull()
    expect(eye()).toBeNull()
    expect(await screen.findByTestId('race-course-map')).toBeTruthy()
  })

  it('takes its height from Strava, and from nobody else', () => {
    vi.useFakeTimers()
    render(<Courses race={race({ bike: '3381380222793146826' })} />)
    const frame = card()!
    const ns = new URLSearchParams(new URL(frame.src).hash.slice(1)).get('ns')
    const say = (origin: string, data: unknown) => act(() => void window.dispatchEvent(new MessageEvent('message', { origin, data, source: frame.contentWindow })))
    say('https://evil.example', [ns, 'BROADCAST_IFRAME_HEIGHT', 300])
    say('https://strava-embeds.com', ['someone-else', 'BROADCAST_IFRAME_HEIGHT', 300])
    expect(frame.style.height).toBe('600px')
    say('https://strava-embeds.com', [ns, 'BROADCAST_IFRAME_HEIGHT', 512])
    expect(frame.style.height).toBe('512px')
    // once it's said it's up, it stays
    act(() => vi.advanceTimersByTime(30_000))
    expect(card()).toBeTruthy()
  })
})
