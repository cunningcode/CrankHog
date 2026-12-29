import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FriendRow } from '@cloud/community'
import type { InboxEvent } from '@core/community/inbox'

const NOW = Date.now()
const H = 3_600_000
const navigate = vi.fn()
const markInboxSeen = vi.fn()
const answerFriend = vi.fn(async (_id: string, _ok: boolean) => undefined)
let lastLook = NOW - 2 * H

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))
vi.mock('../../community/client', () => ({ community: { answerFriend: (id: string, ok: boolean) => answerFriend(id, ok), riderAvatar: async () => null } }))
vi.mock('../../community/inbox', () => ({ inboxSeenAt: () => lastLook, inboxEvents: (s: { recent: InboxEvent[] }) => s.recent }))
let book = true
vi.mock('../../community/crew-race', () => ({ bookShown: () => book }))
const refreshRecent = vi.fn(async () => undefined)
vi.mock('../../community/safety', () => ({ openReport: () => undefined }))
vi.mock('../../db/athlete-repo', () => ({ currentFtp: async () => null }))
vi.mock('../../plan/schedule-repo', () => ({ scheduleWorkout: async () => undefined }))
vi.mock('../../workouts/library', () => ({ saveWorkout: async () => undefined }))

const friend = (userId: string, name: string, direction: FriendRow['direction'] = 'friend'): FriendRow => ({ userId, name, photo: null, ftpW: null, weightKg: null, direction, since: 0 })
let state = {
  profile: { userId: 'me', displayName: 'Ray', photo: null },
  friends: [friend('jax', 'Jax'), friend('sam', 'Sam'), friend('kim', 'Kim', 'incoming')],
  duels: [],
  gifts: [],
  crews: [],
  challenges: [],
  bookieAsks: [],
  listAsks: [],
  mentions: [],
  now: [],
  recent: [] as InboxEvent[],
}
vi.mock('../../community/runtime', () => ({
  refreshCommunity: async () => undefined,
  markInboxSeen: (at: number) => markInboxSeen(at),
  refreshRecent: () => refreshRecent(),
  useCommunity: <T,>(pick: (s: typeof state) => T) => pick(state),
}))

const { InboxTab } = await import('./InboxTab')

afterEach(() => {
  cleanup()
  navigate.mockClear()
  markInboxSeen.mockClear()
  answerFriend.mockClear()
})

describe('the Inbox tab', () => {
  it('puts what waits for an answer first, and answers a friend request there', async () => {
    render(<InboxTab />)
    // Recent is read again on opening the Inbox
    expect(refreshRecent).toHaveBeenCalledTimes(1)
    const req = screen.getByTestId('friend-request')
    expect(req.textContent).toContain('Kim wants to be friends.')
    // a stranger's name and photo are first seen here: report or block them from the row
    expect(within(req).getByRole('button', { name: /report or block/i })).toBeTruthy()
    fireEvent.click(within(req).getByRole('button', { name: /Accept/ }))
    await waitFor(() => expect(answerFriend).toHaveBeenCalledWith('kim', true))
  })

  it('lists Recent newest first, kudos on one ride on one line, with a dot on what came since the last look', () => {
    state = {
      ...state,
      recent: [
        { id: 'k1', kind: 'kudos', from: 'jax', at: NOW - 3 * H, rideId: 'a1', rideName: 'Morning Ride' },
        { id: 'k2', kind: 'kudos', from: 'sam', at: NOW - H, rideId: 'a1', rideName: 'Morning Ride' },
        { id: 'c1', kind: 'comment', from: 'jax', at: NOW - 4 * H, rideId: 'a1', rideName: 'Morning Ride', body: 'Big day' },
        { id: 'b1', kind: 'bet-taken', from: 'zed', fromName: 'Zed', at: NOW - 5 * H, crewId: 'c9', crewName: 'Crankers', bet: 'you under 2:53', stake: 20 },
      ],
    }
    render(<InboxTab />)
    const lines = screen.getAllByTestId('inbox-line')
    expect(lines.map((l) => l.textContent)).toEqual([
      expect.stringContaining('Sam and Jax gave kudos to your ride Morning Ride'),
      expect.stringContaining('Jax commented on your ride Morning Ride“Big day”'),
      expect.stringContaining('Zed took your bet ($20): you under 2:53'),
    ])
    expect(lines.map((l) => l.dataset.unseen ?? null)).toEqual(['true', null, null])
    // seen up to the newest line at once, so the badges clear
    expect(markInboxSeen).toHaveBeenCalledWith(expect.any(Number))
    expect(markInboxSeen.mock.calls[0]![0]).toBeGreaterThanOrEqual(NOW - H)
  })

  it('opens where each thing happened', () => {
    render(<InboxTab />)
    const [kudos, , bet] = screen.getAllByTestId('inbox-line')
    fireEvent.click(within(kudos!).getByRole('button'))
    expect(navigate).toHaveBeenLastCalledWith({ to: '/community', search: { tab: 'feed', ride: 'a1' } })
    fireEvent.click(within(bet!).getByRole('button'))
    expect(navigate).toHaveBeenLastCalledWith({ to: '/community/crew/$crewId', params: { crewId: 'c9' }, search: { tab: 'book' } })
  })

  it('says what will show up when there is nothing yet, bets only where the book is', () => {
    state = { ...state, recent: [], friends: [] }
    lastLook = NOW
    render(<InboxTab />)
    expect(screen.queryByTestId('friend-request')).toBeNull()
    expect(screen.getByText('Nothing yet').parentElement!.textContent).toContain('bets on your races')
    cleanup()
    book = false
    render(<InboxTab />)
    expect(screen.getByText('Nothing yet').parentElement!.textContent).not.toMatch(/bet/i)
    book = true
  })

  it('names someone no longer a friend as someone, and a crew-mate only for a crew’s things', () => {
    state = {
      ...state,
      recent: [
        { id: 'k9', kind: 'kudos', from: 'gone', at: NOW - H, rideId: 'a1' },
        { id: 'm9', kind: 'mention', from: 'zed', at: NOW - 2 * H, crewId: 'c9' },
      ],
    }
    render(<InboxTab />)
    expect(screen.getAllByTestId('inbox-line').map((l) => l.textContent)).toEqual([expect.stringContaining('Someone gave kudos to your ride'), expect.stringContaining('A crew-mate mentioned you')])
  })
})
