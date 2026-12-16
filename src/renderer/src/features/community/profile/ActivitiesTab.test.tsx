import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActivitiesPage, ActivityFilter, RiderActivity, TotalsKind } from '@core/community/rider-activities'

const riderActivities = vi.fn<(userId: string, filter: ActivityFilter, limit?: number, before?: number | null, hide?: readonly TotalsKind[]) => Promise<ActivitiesPage>>()
vi.mock('../../../community/client', () => ({
  community: { riderActivities: (u: string, f: ActivityFilter, l?: number, b?: number | null, h?: readonly TotalsKind[]) => riderActivities(u, f, l, b, h) },
}))
vi.mock('../../../stores/settings', () => ({ useSettings: <T,>(pick: (s: { units: 'metric' }) => T) => pick({ units: 'metric' }) }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className, to, params }: { children: React.ReactNode; className?: string; to: string; params?: Record<string, string> }) => (
    <a className={className} data-to={to} data-params={JSON.stringify(params ?? {})}>
      {children}
    </a>
  ),
}))

const { ActivitiesTab } = await import('./ActivitiesTab')

const line = (key: string, startedAt: number, more: Partial<RiderActivity> = {}): RiderActivity => ({
  key,
  userId: 'u1',
  startedAt,
  name: key,
  credit: null,
  sport: 'ride',
  movingS: 3600,
  distanceM: 30_000,
  climbM: 250,
  avgPower: null,
  totalsOnly: false,
  page: { to: 'ride', activityId: key },
  kudos: 0,
  comments: 0,
  ...more,
})
const day = (m: number, d: number) => new Date(2026, m, d, 8).getTime()

afterEach(() => {
  cleanup()
  riderActivities.mockReset()
})

describe('a profile’s Activities tab', () => {
  it('lists everything by month, opens each page, and totals a month once it’s whole', async () => {
    riderActivities.mockResolvedValueOnce({
      items: [
        line('Tempo', day(11, 9), { kudos: 3, comments: 1 }),
        line('Run', day(11, 8), { sport: 'run', credit: 'Garmin Forerunner 265', page: { to: 'garmin', activityId: 's1', sport: true }, kudos: null, comments: null }),
        line('Gravel ride', day(10, 20), { totalsOnly: true, page: null, kudos: null, comments: null }),
      ],
      before: day(10, 20),
    })
    render(<ActivitiesTab userId="u1" mine={false} name="Dana" hide={[]} />)
    const months = await screen.findAllByTestId('activities-month')
    expect(months).toHaveLength(2)
    expect(riderActivities).toHaveBeenCalledWith('u1', 'all', undefined, null, [])
    // December is whole (the list has gone past it); November may have more to come
    expect(within(months[0]!).getByTestId('month-totals').textContent).toContain('2 activities')
    expect(within(months[1]!).queryByTestId('month-totals')).toBeNull()
    expect(screen.getByText('Tempo').closest('a')?.dataset.to).toBe('/community/ride/$activityId')
    expect(screen.getByText('Run').closest('a')?.dataset.to).toBe('/community/garmin/$activityId')
    // Garmin's brand rules: the device under a Garmin activity's title, and nothing under CrankHog's own
    const rows = screen.getAllByTestId('activity-row')
    expect(within(rows[1]!).getByTestId('activity-credit').textContent).toBe('Garmin Forerunner 265')
    expect(within(rows[0]!).queryByTestId('activity-credit')).toBeNull()
    // a ride that went up as its totals has no page to open
    expect(screen.getByText('Gravel ride').closest('a')).toBeNull()
    expect(within(screen.getAllByTestId('activity-row')[0]!).getByTitle('Kudos').textContent).toContain('3')

    // the next page from where this one stopped, and then it's all there
    riderActivities.mockResolvedValueOnce({ items: [line('Endurance', day(10, 3))], before: null })
    fireEvent.click(screen.getByTestId('activities-more'))
    await waitFor(() => expect(screen.getByText('Endurance')).toBeTruthy())
    expect(riderActivities).toHaveBeenLastCalledWith('u1', 'all', undefined, day(10, 20), [])
    expect(within(screen.getAllByTestId('activities-month')[1]!).getByTestId('month-totals').textContent).toContain('2 activities')
    expect(screen.queryByTestId('activities-more')).toBeNull()
  })

  it('asks again for one sport, and says when there’s none', async () => {
    riderActivities.mockResolvedValueOnce({ items: [line('Tempo', day(11, 9))], before: null })
    render(<ActivitiesTab userId="u1" mine={false} name="Dana" hide={[]} />)
    await screen.findByText('Tempo')
    riderActivities.mockResolvedValueOnce({ items: [], before: null })
    fireEvent.click(screen.getByRole('radio', { name: 'Swims' }))
    await screen.findByText('No swims yet')
    expect(riderActivities).toHaveBeenLastCalledWith('u1', 'swim', undefined, null, [])
  })

  it('says what went wrong and tries again', async () => {
    riderActivities.mockRejectedValueOnce(new Error('No connection'))
    render(<ActivitiesTab userId="u1" mine name="You" hide={[]} />)
    await screen.findByText('No connection')
    riderActivities.mockResolvedValueOnce({ items: [line('Tempo', day(11, 9), { page: { to: 'history', rideId: 'r1' } })], before: null })
    fireEvent.click(screen.getByText('Try again'))
    await screen.findByText('Tempo')
    // your own ride opens in History
    expect(screen.getByText('Tempo').closest('a')?.dataset.to).toBe('/history/$rideId')
  })

  it('asks for the list without what the rider keeps off it', async () => {
    riderActivities.mockResolvedValueOnce({ items: [], before: null })
    render(<ActivitiesTab userId="u1" mine={false} name="Dana" hide={['synced', 'older']} />)
    await screen.findByText('No activities yet')
    expect(riderActivities).toHaveBeenCalledWith('u1', 'all', undefined, null, ['synced', 'older'])
  })
})
