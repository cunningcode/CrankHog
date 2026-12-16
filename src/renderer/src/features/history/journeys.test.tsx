import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Journey } from '@core/journeys/progress'
import type { RideSummary } from '@core/ride/types'
import { db } from '../../db/db'
import { JourneyFinishCard } from '../journeys/JourneyCards'
import { HistoryPage } from './HistoryPage'
import { JourneyPage } from './JourneyPage'

// the router, as far as these pages use it: the search and params a test sets, navigation recorded, links as anchors
let search: Record<string, unknown> = {}
let params: Record<string, string> = {}
const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => search,
  useParams: () => params,
  useNavigate: () => navigate,
  Link: ({ children, to, params: p, search: s, ...rest }: { children: ReactNode; to: string; params?: Record<string, string>; search?: Record<string, string> } & Record<string, unknown>) => {
    const path = Object.entries(p ?? {}).reduce((acc, [k, v]) => acc.replace(`$${k}`, v), to)
    const query = s && Object.keys(s).length ? `?${new URLSearchParams(s).toString()}` : ''
    return (
      <a href={`#${path}${query}`} {...(rest as object)}>
        {children}
      </a>
    )
  },
}))

const DAY = 86_400_000
const journey = (over: Partial<Journey> = {}): Journey => ({
  id: 'j1',
  courseId: 'not-a-course',
  name: 'Test → Road',
  kind: 'grand',
  lengthM: 100_000,
  progressM: 100_000,
  createdAt: 0,
  updatedAt: 3 * DAY,
  finishedAt: 3 * DAY,
  rides: [
    { rideId: 'r1', at: Date.UTC(2026, 11, 1, 12), fromM: 0, toM: 60_000 },
    { rideId: 'r2', at: Date.UTC(2026, 11, 3, 12), fromM: 60_000, toM: 100_000 },
  ],
  ...over,
})
const ride = (id: string, movingS: number): RideSummary =>
  ({
  id,
  name: id,
  kind: 'free' as const,
  startedAt: 0,
  endedAt: 0,
  elapsedS: movingS,
  movingS,
  distanceM: 0,
  elevationGainM: 500,
  avgPower: 180,
  np: 190,
  tss: 60,
  kj: 600,
  avgHr: 140,
  avgSpeed: null,
  simulated: false,
  }) as unknown as RideSummary

beforeEach(async () => {
  search = {}
  params = {}
  navigate.mockReset()
  await db().journeys.clear()
  await db().rides.clear()
})
afterEach(cleanup)

describe('History tabs', () => {
  it('follow the URL, and switching writes it', async () => {
    await db().journeys.put(journey())
    search = { tab: 'journeys' }
    render(<HistoryPage />)
    await waitFor(() => expect(screen.getByTestId('history-tab-journeys').getAttribute('aria-selected')).toBe('true'))
    expect(await screen.findByTestId('journey-card')).toBeTruthy()
    fireEvent.click(screen.getByTestId('history-tab-rides'))
    expect(navigate).toHaveBeenCalledWith({ to: '/history', search: {}, replace: true })
    cleanup()
    search = {}
    render(<HistoryPage />)
    await waitFor(() => expect(screen.getByTestId('history-tab-rides').getAttribute('aria-selected')).toBe('true'))
    expect(screen.queryByTestId('journey-card')).toBeNull()
  })
})

describe('the journey page', () => {
  it('says when a journey is gone', async () => {
    params = { journeyId: 'nope' }
    render(<JourneyPage />)
    expect(await screen.findByText('Journey not found')).toBeTruthy()
  })

  it('says an unridden journey is not ridden yet, without 0 rides over 0 days', async () => {
    await db().journeys.put(journey({ rides: [], progressM: 0, finishedAt: null }))
    params = { journeyId: 'j1' }
    render(<JourneyPage />)
    expect(await screen.findByText('Not ridden yet')).toBeTruthy()
    expect(screen.queryByText(/0 rides over 0 days/)).toBeNull()
  })

  it('opens a ride with the journey, so the ride page comes back here', async () => {
    await db().journeys.put(journey())
    await db().rides.bulkPut([ride('r1', 3600), ride('r2', 3600)])
    params = { journeyId: 'j1' }
    render(<JourneyPage />)
    const rows = await screen.findAllByRole('row')
    fireEvent.click(rows[1]!)
    expect(navigate).toHaveBeenCalledWith({ to: '/history/$rideId', params: { rideId: 'r1' }, search: { journey: 'j1' } })
  })
})

describe('the finish card', () => {
  it('carries the totals and the way to the journey page, on the same days as the page', async () => {
    await db().rides.bulkPut([ride('r1', 3600), ride('r2', 5400)])
    render(<JourneyFinishCard journey={journey()} />)
    const card = await screen.findByTestId('journey-finished')
    await waitFor(() => expect(card.textContent).toContain('2h 30m'))
    expect(card.textContent).toContain('3 days')
    expect(card.textContent).toContain('1,200')
    expect(screen.getByTestId('journey-finished-open').getAttribute('href')).toBe('#/history/journey/j1')
  })
})
