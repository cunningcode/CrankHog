import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AddFriendResult } from '@core/community/crewmates'
import type { FoundRider } from '@cloud/community'

const searchRiders = vi.fn<(q: string) => Promise<FoundRider[]>>()
const askRider = vi.fn<(id: string) => Promise<AddFriendResult>>()
const refreshCommunity = vi.fn(async () => undefined)
let findable = true
vi.mock('../../community/client', () => ({ community: { searchRiders: (q: string) => searchRiders(q), askRider: (id: string) => askRider(id) } }))
vi.mock('../../community/runtime', () => ({
  refreshCommunity: () => refreshCommunity(),
  // nobody's on CrankHog: a friend's face reads friends_now's stamps
  useCommunity: <T,>(pick: (s: { now: []; friends: []; profile: null }) => T) => pick({ now: [], friends: [], profile: null }),
}))
vi.mock('../../stores/settings', () => ({ useSettings: <T,>(pick: (s: { community: { findable: boolean } }) => T) => pick({ community: { findable } }) }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: React.ReactNode; className?: string }) => <a className={className}>{children}</a>,
  useNavigate: () => vi.fn(),
}))

const { RiderSearch } = await import('./RiderSearch')

const rider = (userId: string, name: string, more: Partial<FoundRider> = {}): FoundRider => ({ userId, name, photo: null, relation: 'none', friendsInCommon: 0, sharesCrew: false, ...more })

const type = async (text: string) => {
  fireEvent.change(screen.getByTestId('rider-search-input'), { target: { value: text } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  findable = true
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  searchRiders.mockReset()
  askRider.mockReset()
  refreshCommunity.mockClear()
})

describe('finding riders by name', () => {
  it('searches once typing stops, and only with two letters or more', async () => {
    searchRiders.mockResolvedValue([rider('jo', 'Jo Bloggs', { friendsInCommon: 2 }), rider('ja', 'Jack', { relation: 'friend' }), rider('di', 'Di', { relation: 'incoming' }), rider('cy', 'Cy', { relation: 'outgoing' })])
    render(<RiderSearch />)
    await type('j')
    expect(searchRiders).not.toHaveBeenCalled()
    // typing on: one search, for what's there when it stops
    fireEvent.change(screen.getByTestId('rider-search-input'), { target: { value: 'ja' } })
    await type('jac  ')
    expect(searchRiders.mock.calls).toEqual([['jac']])
    const rows = screen.getAllByTestId('found-rider')
    expect(rows.map((r) => r.textContent)).toEqual(['JBJo Bloggs2 friends in commonAdd friend', 'JJackFriends', 'DDiAsked youAccept', 'CCyYou asked'])
    // a friend has no report or block menu here; everyone else does
    expect(rows.map((r) => !!within(r).queryByTestId('safety-menu'))).toEqual([true, false, true, true])
  })

  it('asks a rider found, then shows them as asked', async () => {
    searchRiders.mockResolvedValue([rider('jo', 'Jo')])
    askRider.mockResolvedValue('requested')
    render(<RiderSearch />)
    await type('jo')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add Jo as a friend' }))
    })
    expect(askRider).toHaveBeenCalledWith('jo')
    expect(screen.getByRole('status').textContent).toBe('Asked Jo. They’ll see it in their Community Inbox.')
    expect(screen.getByTestId('found-rider').textContent).toBe('JJoYou asked')
    expect(refreshCommunity).toHaveBeenCalled()
  })

  it('says when nobody comes up, or why the search failed', async () => {
    searchRiders.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('That’s a lot of searching for one day. Try again tomorrow.'))
    render(<RiderSearch />)
    await type('zed')
    expect(screen.getByTestId('rider-search-none')).toBeTruthy()
    await type('zeb')
    expect(screen.getByRole('alert').textContent).toBe('That’s a lot of searching for one day. Try again tomorrow.')
  })

  it('tells a rider nobody can find them by name while that’s off', () => {
    findable = false
    render(<RiderSearch />)
    expect(screen.getByTestId('not-findable').textContent).toContain('Riders can’t find you by name.')
  })
})
