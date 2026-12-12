import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cheer, Gift, InboxActivity, Wave } from '@cloud/community'
import type { Bet } from '@core/crew-race/types'
import type { CommunityState } from './runtime'

const NOW = Date.UTC(2026, 11, 12, 12)
const H = 3_600_000
let waves = true
let book = true
const api = {
  inboxActivity: vi.fn<(since: number) => Promise<InboxActivity>>(),
  cheers: vi.fn<() => Promise<Cheer[]>>(async () => []),
  waves: vi.fn<(since: number) => Promise<Wave[]>>(async () => []),
  crewRace: vi.fn(async (_crew: string) => ({ id: 'r1', crewId: 'c1', name: 'Dallas 70.3', startsAt: NOW + 30 * 86_400_000 }) as never),
  raceBets: vi.fn<(race: string) => Promise<Bet[]>>(async () => []),
  raceEntries: vi.fn(async (_race: string) => [{ userId: 'zed', name: 'Zed' }] as never),
}
vi.mock('./client', () => ({ community: api }))
vi.mock('./crew-race', () => ({ bookShown: () => book }))
vi.mock('../stores/settings', () => ({ settingsStore: { getState: () => ({ community: { waves } }) } }))
vi.mock('../platform/web-profiles', () => ({ profileKey: (k: string) => k }))

const { inboxEvents, inboxSeenAt, loadRecent, stateEvents, writeInboxSeen } = await import('./inbox')

const gift = (id: string, to: string, status: Gift['status']): Gift => ({ id, from: 'jax', to, workout: {}, name: 'Over-unders', note: null, status, at: NOW - H })
const state = (over: Partial<CommunityState> = {}): CommunityState =>
  ({
    profile: { userId: 'me' },
    friends: [],
    gifts: [],
    mentions: [],
    crews: [],
    ...over,
  }) as unknown as CommunityState

beforeEach(() => {
  api.inboxActivity.mockResolvedValue({ onMyRides: [], accepted: [] })
})
afterEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  waves = true
  book = true
})

describe('loadRecent', () => {
  it('turns what the cloud says into events with ids that stay the same across refreshes', async () => {
    api.inboxActivity.mockResolvedValue({
      onMyRides: [
        { kind: 'kudos', id: null, activityId: 'a1', rideName: 'Morning Ride', userId: 'jax', at: NOW - H },
        { kind: 'reaction', id: null, activityId: 'a1', rideName: 'Morning Ride', userId: 'jax', at: NOW - H, reaction: 'fire' },
        { kind: 'comment', id: 'c1', activityId: 'a1', rideName: 'Morning Ride', userId: 'sam', at: NOW - 2 * H, body: 'Strong' },
      ],
      accepted: [{ userId: 'kim', at: NOW - 3 * H }],
    })
    api.cheers.mockResolvedValue([
      { id: 'ch1', from: 'jax', to: 'me', raceOn: '2026-12-20', raceName: 'Ironman', body: 'Go', at: NOW - H },
      { id: 'ch2', from: 'me', to: 'jax', raceOn: '2026-12-20', raceName: null, body: 'You too', at: NOW - H },
    ])
    api.waves.mockResolvedValue([{ id: 'w1', from: 'sam', name: 'Sam', avatar: null, back: false, at: NOW - H }])
    const out = await loadRecent(state(), NOW)
    expect(out.map((e) => e.id).sort()).toEqual(['cheer:ch1', 'comment:c1', 'friend:kim', 'kudos:a1:jax', 'reaction:a1:jax:fire', 'wave:w1'])
  })

  it('works out mentions and answered workouts from the store, as it changes, with no call of its own', () => {
    const s = state({
      gifts: [gift('g1', 'me', 'accepted'), gift('g2', 'me', 'pending'), gift('g3', 'jax', 'accepted')],
      mentions: [{ id: 'm1', crewId: 'c1', crewName: 'Crankers', author: 'zed', name: 'Zed', body: 'Watch out @Ray', at: NOW - H }],
      recent: [{ id: 'cheer:ch1', kind: 'cheer', from: 'jax', at: NOW - H }],
    } as never)
    expect(stateEvents(s, NOW).map((e) => e.id)).toEqual(['mention:m1', 'gift:g1'])
    expect(stateEvents(s, NOW).find((e) => e.id === 'gift:g1')).toMatchObject({ kind: 'gift', accepted: true, workoutName: 'Over-unders' })
    expect(inboxEvents(s, NOW).map((e) => e.id)).toEqual(['mention:m1', 'gift:g1', 'cheer:ch1'])
    expect(api.inboxActivity).not.toHaveBeenCalled()
  })

  it('asks for no waves when the rider turned them off, and no bets where the book is hidden', async () => {
    waves = false
    book = false
    await loadRecent(state({ crews: [{ id: 'c1', name: 'Crankers', myStatus: 'member' }] as never }), NOW)
    expect(api.waves).not.toHaveBeenCalled()
    expect(api.crewRace).not.toHaveBeenCalled()
  })

  it('reads the bets on the races of crews the rider is in, named from the race’s entries', async () => {
    api.raceBets.mockResolvedValue([{ id: 'b1', bettor: 'me', counter: 'zed', via: 'offer', legs: [{ market: 'fastest', rider: 'me', odds: 300 }], odds: 300, stake: 10, at: NOW - 2 * H, takenAt: NOW - H }])
    const out = await loadRecent(state({ crews: [{ id: 'c1', name: 'Crankers', myStatus: 'member' }, { id: 'c2', name: 'Asked', myStatus: 'invited' }] as never }), NOW)
    expect(api.crewRace).toHaveBeenCalledTimes(1)
    expect(out).toEqual([expect.objectContaining({ id: 'bet-taken:b1', from: 'zed', fromName: 'Zed', bet: 'you fastest bike split', crewName: 'Crankers', at: NOW - H })])
  })

  it('keeps the other crews’ bets when one crew’s race fails', async () => {
    api.crewRace.mockImplementation(async (crew: string) => {
      if (crew === 'c1') throw new Error('an older database')
      return { id: `r-${crew}`, crewId: crew, name: 'Dallas 70.3', startsAt: NOW + 30 * 86_400_000 } as never
    })
    api.raceBets.mockImplementation(async (race: string) => {
      if (race === 'r-c2') throw new Error('timed out')
      return [{ id: `b-${race}`, bettor: 'zed', counter: null, via: 'offer', legs: [{ market: 'fastest', rider: 'me', odds: 300 }], odds: 300, stake: 10, at: NOW - H }]
    })
    const crews = ['c1', 'c2', 'c3'].map((id) => ({ id, name: id, myStatus: 'member' }))
    const out = await loadRecent(state({ crews } as never), NOW)
    expect(out.map((e) => e.id)).toEqual(['bet-on-you:b-r-c3'])
  })

  it('still gives the rest when a part fails', async () => {
    api.inboxActivity.mockRejectedValue(new Error('offline'))
    api.cheers.mockResolvedValue([{ id: 'ch1', from: 'jax', to: 'me', raceOn: '2026-12-20', raceName: null, body: 'Go', at: NOW - H }])
    expect((await loadRecent(state(), NOW)).map((e) => e.id)).toEqual(['cheer:ch1'])
  })
})

describe('when the rider last looked', () => {
  it('starts from the first look, so an update never counts a month of kudos as new, and only moves forward', () => {
    expect(inboxSeenAt(NOW)).toBe(NOW)
    expect(inboxSeenAt(NOW + H)).toBe(NOW)
    expect(writeInboxSeen(NOW - H)).toBe(false)
    expect(writeInboxSeen(NOW + H)).toBe(true)
    expect(inboxSeenAt()).toBe(NOW + H)
  })
})
