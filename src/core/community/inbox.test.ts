import { describe, expect, it } from 'vitest'
import type { Bet } from '../crew-race/types'
import { betEvents, groupInbox, INBOX_WINDOW_MS, inboxWhat, namesLine, unseenCount, type InboxEvent } from './inbox'

const NOW = Date.UTC(2026, 11, 12, 12)
const H = 3_600_000
const ev = (e: Partial<InboxEvent> & Pick<InboxEvent, 'id' | 'kind' | 'from'>): InboxEvent => ({ at: NOW - H, ...e })

describe('groupInbox', () => {
  it('puts kudos on one ride on one line, newest rider first, and keeps comments apart', () => {
    const items = groupInbox(
      [
        ev({ id: 'k1', kind: 'kudos', from: 'jax', rideId: 'r1', rideName: 'Morning Ride', at: NOW - 3 * H }),
        ev({ id: 'k2', kind: 'kudos', from: 'sam', rideId: 'r1', rideName: 'Morning Ride', at: NOW - H }),
        ev({ id: 'k3', kind: 'kudos', from: 'jax', rideId: 'r2', rideName: 'Hill reps', at: NOW - 2 * H }),
        ev({ id: 'c1', kind: 'comment', from: 'jax', rideId: 'r1', body: 'Strong', at: NOW - 4 * H }),
        ev({ id: 'c2', kind: 'comment', from: 'sam', rideId: 'r1', body: 'Nice', at: NOW - 5 * H }),
      ],
      0,
      NOW,
    )
    expect(items.map((i) => [i.key, i.from])).toEqual([
      ['kudos:r1', ['sam', 'jax']],
      ['kudos:r2', ['jax']],
      ['comment:c1', ['jax']],
      ['comment:c2', ['sam']],
    ])
    expect(items[0]!.at).toBe(NOW - H)
  })

  it('marks a line new when anything in it came after the rider last looked', () => {
    const events = [
      ev({ id: 'k1', kind: 'kudos', from: 'jax', rideId: 'r1', at: NOW - 3 * H }),
      ev({ id: 'k2', kind: 'kudos', from: 'sam', rideId: 'r1', at: NOW - H }),
      ev({ id: 'c1', kind: 'comment', from: 'jax', rideId: 'r1', at: NOW - 4 * H }),
    ]
    const items = groupInbox(events, NOW - 2 * H, NOW)
    expect(items.map((i) => [i.key, i.unseen])).toEqual([
      ['kudos:r1', true],
      ['comment:c1', false],
    ])
    expect(unseenCount(events, NOW - 2 * H, NOW)).toBe(1)
    expect(unseenCount(events, NOW, NOW)).toBe(0)
  })

  it('lists waves, answered workouts and bets up for the whole crew, but never counts them', () => {
    const events = [ev({ id: 'w1', kind: 'wave', from: 'jax' }), ev({ id: 'g1', kind: 'gift', from: 'jax' }), ev({ id: 'b1', kind: 'bet-offered', from: 'sam' }), ev({ id: 'b2', kind: 'bet-on-you', from: 'sam' })]
    expect(groupInbox(events, 0, NOW)).toHaveLength(4)
    expect(unseenCount(events, 0, NOW)).toBe(1)
  })

  it('leaves out anything older than the window, and the same event twice', () => {
    const items = groupInbox(
      [ev({ id: 'old', kind: 'cheer', from: 'jax', at: NOW - INBOX_WINDOW_MS - 1 }), ev({ id: 'f1', kind: 'friend', from: 'sam' }), ev({ id: 'f1', kind: 'friend', from: 'sam' })],
      0,
      NOW,
    )
    expect(items.map((i) => i.key)).toEqual(['friend:f1'])
  })
})

describe('words', () => {
  it('names one, two, three and more', () => {
    expect(namesLine([])).toBe('Someone')
    expect(namesLine(['Jax'])).toBe('Jax')
    expect(namesLine(['Jax', 'Sam'])).toBe('Jax and Sam')
    expect(namesLine(['Jax', 'Sam', 'Kim'])).toBe('Jax, Sam and Kim')
    expect(namesLine(['Jax', 'Sam', 'Kim', 'Lee', 'Max'])).toBe('Jax, Sam and 3 others')
  })

  it('says what each line is about', () => {
    const what = (e: Partial<InboxEvent> & Pick<InboxEvent, 'kind'>) => inboxWhat({ kind: e.kind, lead: ev({ id: 'x', from: 'jax', ...e }) })
    expect(what({ kind: 'kudos', rideName: 'Morning Ride' })).toBe('gave kudos to your ride Morning Ride')
    expect(what({ kind: 'comment' })).toBe('commented on your ride')
    expect(what({ kind: 'cheer', raceName: 'Ironman Texas' })).toBe('cheered you on for Ironman Texas')
    expect(what({ kind: 'mention', crewName: 'Crankers' })).toBe('mentioned you on Crankers’s smack board')
    expect(what({ kind: 'wave', back: true })).toBe('waved back')
    expect(what({ kind: 'gift', workoutName: 'Over-unders', accepted: true })).toBe('sent you Over-unders, now in your library under Custom')
    expect(what({ kind: 'bet-taken', stake: 20, bet: 'you under 2:53:04' })).toBe('took your bet ($20): you under 2:53:04')
  })
})

describe('betEvents', () => {
  const race = { crewId: 'c1', crewName: 'Crankers', raceName: 'Dallas 70.3' }
  const names: Record<string, string> = { jax: 'Jax', sam: 'Sam' }
  const name = (id: string) => names[id] ?? 'A crew-mate'
  const bet = (b: Partial<Bet> & Pick<Bet, 'id' | 'bettor'>): Bet => ({ counter: null, via: 'offer', legs: [{ market: 'ou', rider: 'sam', side: 'under', lineS: 10_384, odds: -110 }], odds: -110, stake: 20, at: NOW - 2 * H, ...b })

  it('tells the rider when someone took their offer, at the time they took it', () => {
    const [e] = betEvents([bet({ id: 'b1', bettor: 'me', counter: 'jax', takenAt: NOW - H })], 'me', race, name)
    expect(e).toMatchObject({ kind: 'bet-taken', from: 'jax', at: NOW - H, bet: 'Sam under 2:53', stake: 20, crewId: 'c1' })
  })

  it('says nothing of their own bets otherwise', () => {
    expect(betEvents([bet({ id: 'b1', bettor: 'me' }), bet({ id: 'b2', bettor: 'me', via: 'book', counter: 'jax' })], 'me', race, name)).toEqual([])
  })

  it('names the rider as "you" in a bet on them, and tells the bookie about bets with the book', () => {
    const out = betEvents(
      [
        bet({ id: 'b1', bettor: 'jax', legs: [{ market: 'h2h', rider: 'sam', other: 'me', odds: 120 }] }),
        bet({ id: 'b2', bettor: 'sam', via: 'book', counter: 'me' }),
        bet({ id: 'b3', bettor: 'sam' }),
        bet({ id: 'b4', bettor: 'sam', counter: 'jax' }),
      ],
      'me',
      race,
      name,
    )
    expect(out.map((e) => [e.kind, e.from, e.bet])).toEqual([
      ['bet-on-you', 'jax', 'Sam to beat you'],
      ['book-bet', 'sam', 'Sam under 2:53'],
      ['bet-offered', 'sam', 'Sam under 2:53'],
    ])
  })
})
