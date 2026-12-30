import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const H = 3_600_000
const now = Date.now()
const ride = (id: string, at: number) => ({ id, userId: 'jax', rideId: id, startedAt: at, name: `Ride ${id}`, kind: 'free', movingS: 3600, distanceM: 30_000, climbM: 0, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: null, ftpW: null, weightKg: null, powerTrace: null, hasDetail: false, hasStreams: false, extras: null })
const sport = (id: string, userId: string, kind: string, at: number, distanceM: number) => ({ id, userId, shareId: 'garmin-1', startedAt: at, name: `${kind === 'run' ? 'Run' : 'Strength training'} · Garmin Forerunner 265`, sport: kind, movingS: 6240, distanceM, climbM: null, hasPage: false })
const none = { kudos: [], comments: [], reactions: [] }
const feed = vi.fn(async (_limit: number, before?: number) =>
  before === undefined
    ? { ...none, activities: [ride('new', now - 5 * H), ride('old', now - 90 * H)], sports: [sport('s1', 'jax', 'run', now - 20 * H, 19_312), sport('s2', 'me', 'other', now - 30 * H, 0)], before: now - 90 * H }
    : { ...none, activities: [], sports: [sport('s3', 'jax', 'run', now - 100 * H, 5000)], before: null },
)
const gave = vi.fn(async (..._a: unknown[]) => undefined)
vi.mock('../../community/client', () => ({ community: { feed: (l: number, b?: number) => feed(l, b), feedRide: async () => null, kudos: (...a: unknown[]) => gave(...a), comment: async (id: string, body: string, of: string) => ({ id: 'c1', activityId: id, userId: 'me', body: `${body} (${of})`, at: 1 }) } }))
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }))
const state = { loaded: true, profile: { userId: 'me', displayName: 'Ray', photo: null }, friends: [{ userId: 'jax', name: 'Jax', photo: null, ftpW: null, weightKg: null, direction: 'friend' }] }
vi.mock('../../community/runtime', () => ({ useCommunity: <T,>(pick: (s: typeof state) => T) => pick(state) }))
vi.mock('../hogbucks/Flair', () => ({ GoldName: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('../pixel-road/RideSnapshot', () => ({ RideSnapshot: () => null }))
vi.mock('./safety', () => ({ SafetyMenu: ({ onBlocked }: { onBlocked: () => void }) => <button onClick={onBlocked}>Block</button>, ReportCommentButton: () => null }))
vi.mock('./shared', () => ({
  RiderFace: () => null,
  PowerSpark: () => null,
  FriendCoachAvatar: () => null,
  Empty: ({ title }: { title: string }) => <div>{title}</div>,
  FeedStat: ({ label, value }: { label: string; value: string }) => <div>{`${label} ${value}`}</div>,
}))

const { FeedTab } = await import('./FeedTab')
afterEach(() => cleanup())
const titles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)

describe('the feed', () => {
  it('puts runs and gym sessions among the rides by when they were, and pages on through both', async () => {
    render(<FeedTab onFindFriends={() => undefined} />)
    await waitFor(() => expect(titles()).toEqual(['Ride new', 'Run', 'Strength training', 'Ride old']))
    const [run, gym] = screen.getAllByTestId('feed-sport')
    expect(run!.textContent).toContain('Pace')
    expect(run!.textContent).toContain('Garmin Forerunner 265')
    expect(gym!.textContent).not.toContain('Distance')
    fireEvent.click(screen.getByRole('button', { name: 'Older activities' }))
    await waitFor(() => expect(titles()).toHaveLength(5))
    expect(feed).toHaveBeenLastCalledWith(30, now - 90 * H)
    expect(screen.queryByRole('button', { name: 'Older activities' })).toBeNull()
  })

  it('takes a blocked friend’s runs off with their rides', async () => {
    render(<FeedTab onFindFriends={() => undefined} />)
    await waitFor(() => expect(titles()).toHaveLength(4))
    fireEvent.click(within(screen.getAllByTestId('feed-sport')[0]!).getByRole('button', { name: 'Block' }))
    expect(titles()).toEqual(['Strength training'])
  })

  it('gives kudos and a comment on a friend’s run as on a ride, and none to your own', async () => {
    render(<FeedTab onFindFriends={() => undefined} />)
    await waitFor(() => expect(titles()).toHaveLength(4))
    const [run, mine] = screen.getAllByTestId('feed-sport')
    fireEvent.click(within(run!).getByTestId('kudos'))
    expect(gave).toHaveBeenCalledWith('s1', true, 'sport')
    expect(within(run!).getByTestId('kudos').textContent).toContain('1 kudos')
    fireEvent.click(within(run!).getByRole('button', { name: 'Comment' }))
    fireEvent.change(within(run!).getByLabelText('Comment'), { target: { value: 'Strong' } })
    fireEvent.click(within(run!).getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(within(run!).getByTestId('comment').textContent).toContain('Strong (sport)'))
    expect((within(mine!).getByTestId('kudos') as HTMLButtonElement).disabled).toBe(true)
  })
})
