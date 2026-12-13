import { cleanup, render, screen } from '@testing-library/react'
import { gzipSync, strToU8 } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { garminShareFile, type GarminShareInput, type GarminSharePrefs } from '@core/community/garmin-share'
import { DEFAULT_SHARE } from '@core/community/share'
import { readFitFile, readStreams } from '@core/sport/garmin-detail'
import { communityStore } from '../../community/runtime'
import { settingsStore } from '../../stores/settings'
import { FriendGarminPage } from './FriendGarminPage'

let answer: unknown = null
let search: { t?: 'sport' } = { t: 'sport' }
vi.mock('../../community/client', () => ({ community: { garminShare: vi.fn(async () => answer) } }))
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ activityId: 'share-1' }),
  useSearch: () => search,
  useNavigate: () => () => undefined,
  Link: ({ children }: { children: unknown }) => <a>{children as string}</a>,
}))
vi.mock('./TermsGate', () => ({ TermsGate: ({ children }: { children: unknown }) => <>{children}</> }))
vi.mock('./safety', () => ({ SafetyMenu: () => <button type="button">Report</button>, SafetyDialogs: () => null }))
vi.mock('../../charts/UPlot', () => ({ UPlot: ({ ariaLabel }: { ariaLabel: string }) => <div role="img" aria-label={ariaLabel} /> }))
vi.mock('./crew/CourseMap', () => ({ CourseMap: () => <div data-testid="real-map" /> }))

const T0 = Date.UTC(2026, 11, 12, 7) / 1000
const SETTINGS = settingsStore.getState()
const DANA = '22222222-2222-2222-2222-222222222222'

/** An hour's run as the server writes it: a sample a second, north-west at 3.3 m/s. */
function streamsFile(n = 3600) {
  const d = (xs: number[]) => xs.map((x, i) => (i === 0 ? x : x - xs[i - 1]!))
  return {
    v: 1,
    start: T0,
    t: d(Array.from({ length: n }, (_, i) => i)),
    hr: Array.from({ length: n }, (_, i) => (i < n / 2 ? 130 : 172)),
    spd: Array.from({ length: n }, () => 333),
    runCad: Array.from({ length: n }, () => 86),
    ele: Array.from({ length: n }, (_, i) => 100 + (i % 600)),
    dist: d(Array.from({ length: n }, (_, i) => Math.round(i * 33.3))),
    lat: d(Array.from({ length: n }, (_, i) => 36_850_000 + i * 30)),
    mov: d(Array.from({ length: n }, (_, i) => i)),
    lon: d(Array.from({ length: n }, () => -76_290_000)),
    laps: [0, 1200, 2400],
  }
}
const fitFile = {
  v: 1,
  start: T0,
  sessions: [{ start: 0, sport: 'running', elapsedS: 3600, te: 3.4, teAn: 0.8, vo: 85.3, gct: 251 }],
  laps: [0, 1200, 2400].map((s, i) => ({ start: s, timerS: 1200, distM: 4000, avgSpd: 3.33, avgHr: 140 + i * 10, avgCad: 86, kind: 'active' })),
  lengths: [],
  zones: [{ session: 0, hrS: [0, 600, 1200, 1200, 600, 0], hrTop: [101, 119, 139, 163, 179, 199] }],
}
const run: GarminShareInput = {
  id: 'garmin-77',
  startedAt: T0 * 1000,
  sport: 'Run',
  subSport: null,
  group: 'run',
  source: 'garmin',
  device: 'Forerunner 965',
  movingS: 3600,
  elapsedS: 3700,
  distanceM: 12_000,
  climbM: 40,
  avgHr: 151,
  maxHr: 175,
  trainingEffect: { aerobic: 3.4, anaerobic: 0.8 },
  garminLoad: 143,
  garmin: { kcal: 812, avgRunCad: 86, hrHist: { lo: 130, s: [1800, ...new Array(41).fill(0), 1800] }, files: { streams: 1, fit: 1 } },
}
const prefs = (extra: Partial<GarminSharePrefs> = {}, share: Partial<typeof DEFAULT_SHARE> = {}): GarminSharePrefs => ({ share: { ...DEFAULT_SHARE, ...share }, routes: true, hideEnds: true, ...extra })
const copy = (p: GarminSharePrefs, streams = streamsFile()) => gzipSync(strToU8(JSON.stringify(garminShareFile(run, { streams: readStreams(streams), fit: readFitFile(fitFile) }, [95, 114, 133, 152, 171], p)!.file)))
const row = { id: 'share-1', userId: DANA, shareId: `garmin-${T0 * 1000}`, startedAt: T0 * 1000, name: 'Run · Garmin Forerunner 965', sport: 'run', movingS: 3600, distanceM: 12_000, climbM: 40, hasPage: true }

beforeEach(() => {
  search = { t: 'sport' }
  communityStore.setState({ profile: { userId: 'me' } as never, friends: [{ userId: DANA, name: 'Dana', photo: null } as never] })
  // the viewer's own Real map choice never puts a friend's route on the map
  settingsStore.setState({ ...SETTINGS, journeys: { ...SETTINGS.journeys, realMap: 'all' } })
})
afterEach(() => {
  cleanup()
  settingsStore.setState(SETTINGS, true)
})

describe('a friend’s Garmin activity', () => {
  it('shows their page credited to Garmin and the device, with the route only as an outline drawn here, ends left off', async () => {
    answer = { ride: null, sport: row, bytes: copy(prefs()) }
    render(<FriendGarminPage />)
    await screen.findByTestId('garmin-activity')
    expect(screen.getByText(/Dana · .* · Garmin Forerunner 965/)).toBeTruthy()
    expect(screen.getByTestId('garmin-tiles').textContent).toMatch(/Training Effect3\.4/)
    expect(screen.getByRole('img', { name: 'Heart rate over the activity' })).toBeTruthy()
    await screen.findByTestId('garmin-outline')
    expect(screen.queryByTestId('real-map')).toBeNull()
    expect(screen.getByText(/Dana leaves off the first and last 500 m/)).toBeTruthy()
    // in Dana's own zones, never the viewer's: 130 is Zone 2 of hers, 172 Zone 5
    const zones = screen.getByTestId('garmin-zones')
    expect(screen.getByText(/To the second, in Dana’s heart-rate zones/)).toBeTruthy()
    expect(zones.textContent).toMatch(/Z2 114–132.*30:00 50%/)
    expect(zones.textContent).toMatch(/Z5 171\+.*30:00 50%/)
    expect(screen.getByRole('radio', { name: 'Theirs' })).toBeTruthy()
  })

  it('heart rate kept back: no zones and no heart-rate chart', async () => {
    answer = { ride: null, sport: row, bytes: copy(prefs({}, { heartRate: false })) }
    render(<FriendGarminPage />)
    await screen.findByTestId('garmin-activity')
    expect(screen.queryByTestId('garmin-zones')).toBeNull()
    expect(screen.queryByTestId('garmin-zones-need')).toBeNull()
    expect(screen.queryByRole('img', { name: 'Heart rate over the activity' })).toBeNull()
  })

  it('routes kept back: the charts and no route', async () => {
    answer = { ride: null, sport: row, bytes: copy(prefs({ routes: false })) }
    render(<FriendGarminPage />)
    await screen.findByTestId('garmin-activity')
    expect(screen.getByRole('img', { name: 'Heart rate over the activity' })).toBeTruthy()
    expect(screen.queryByTestId('garmin-outline')).toBeNull()
    expect(screen.queryByTestId('garmin-map')).toBeNull()
  })

  it('a route shared without its charts: the outline, and no laps worked out from its untimed points', async () => {
    const bytes = gzipSync(strToU8(JSON.stringify(garminShareFile(run, { streams: readStreams(streamsFile()), fit: null }, null, prefs({ hideEnds: false }, { charts: false }))!.file)))
    answer = { ride: null, sport: row, bytes }
    render(<FriendGarminPage />)
    await screen.findByTestId('garmin-outline')
    expect(screen.queryByRole('img', { name: 'Heart rate over the activity' })).toBeNull()
    expect(screen.queryByTestId('garmin-laps')).toBeNull()
  })

  it('a route too short to show without its ends says so', async () => {
    answer = { ride: null, sport: row, bytes: copy(prefs(), streamsFile(200)) }
    render(<FriendGarminPage />)
    await screen.findByTestId('garmin-activity')
    expect(screen.getByTestId('garmin-route-hidden').textContent).toMatch(/Dana hides where they start and finish/)
    expect(screen.queryByTestId('garmin-outline')).toBeNull()
  })

  it('the card alone, when they share no more', async () => {
    search = {}
    answer = { ride: { id: 'share-1', userId: DANA, rideId: `garmin-${T0 * 1000}`, startedAt: T0 * 1000, name: 'Ride · Garmin Edge 840', kind: 'garmin', movingS: 3600, distanceM: 30_000, climbM: 200, kj: 0, tss: null, avgPower: 190, np: null, avgHr: 140, ftpW: null, weightKg: null, powerTrace: null, hasDetail: false, hasStreams: false }, sport: null, bytes: null }
    render(<FriendGarminPage />)
    await screen.findByTestId('garmin-activity')
    expect(screen.getByText(/Dana · .* · Garmin Edge 840/)).toBeTruthy()
    expect(screen.getByTestId('garmin-card-only').textContent).toMatch(/Dana shares the card for their Garmin activities/)
  })

  it('one that isn’t theirs to see', async () => {
    answer = null
    render(<FriendGarminPage />)
    expect(await screen.findByText('This activity isn\'t shared with you')).toBeTruthy()
  })
})
