import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Crew } from '@cloud/community'
import type { CrewRaceState } from './use-crew-race'
import { EMPTY_CREW_HOGBUCKS, type CrewHogbucks } from '@core/hogbucks/crew-pot'

const ME = '00000000-0000-0000-0000-00000000000a'
const DANA = '00000000-0000-0000-0000-00000000000b'
const RACE = '20000000-0000-0000-0000-000000000001'

const h = vi.hoisted(() => ({ book: true, finished: [] as unknown[][] }))
vi.mock('./use-crew-race', () => ({ bookShown: () => h.book, onScreen: () => true }))
vi.mock('../../../cloud/runtime', () => ({ useCloud: <T,>(pick: (s: { status: { signedIn: boolean } }) => T) => pick({ status: { signedIn: true } }) }))
vi.mock('../../../hogbucks/client', () => ({
  hogbucksCloud: {
    raceFinish: async (...a: unknown[]) => {
      h.finished.push(a)
      return { paid: 500, details: { raceId: RACE, name: 'Big Race', kind: 'road', seconds: 3540 } }
    },
  },
}))
vi.mock('../../../hogbucks/bets', () => ({ useBets: <T,>(pick: (s: { mine: null }) => T) => pick({ mine: null }), refreshBets: async () => false }))
vi.mock('../../../hogbucks/runtime', () => ({ refreshHogbucks: async () => undefined }))
// the figures draw on a canvas happy-dom doesn't have
vi.mock('./LiveFigure', () => ({ LiveFigure: ({ title }: { title?: string }) => <span data-testid="figure">{title}</span> }))

const { CrewHogbucksPanel } = await import('./CrewHogbucks')

const crew = { id: '30000000-0000-0000-0000-000000000001', name: 'Hogs', owner: ME } as unknown as Crew
const people = new Map([
  [ME, 'Ann'],
  [DANA, 'Dana'],
])
const panel = (data: CrewHogbucks, race: CrewRaceState | null = null) =>
  render(<CrewHogbucksPanel crew={crew} me={ME} people={people} avatars={new Map()} data={{ data, reload: async () => undefined }} race={race} onPaid={() => undefined} />)

afterEach(() => {
  cleanup()
  h.book = true
  h.finished = []
})

describe('a crew’s Hogbucks on Home', () => {
  it('shows crew-mates who aren’t friends where a bounty’s riders came, not their numbers', () => {
    const bounty = {
      id: '40000000-0000-0000-0000-000000000001',
      kind: 'bounty' as const,
      metric: 'zone' as const,
      owner: ME,
      crewId: null,
      stake: 100,
      target: null,
      startsAt: 0,
      endsAt: 1,
      status: 'settled' as const,
      result: null,
      createdAt: 0,
      settledAt: 1,
      riders: [
        { userId: ME, name: 'Ann', status: 'in' as const, score: 180, payout: 0, rank: 2 },
        { userId: DANA, name: 'Dana', status: 'in' as const, score: null, payout: 200, rank: 1 },
      ],
    }
    panel({ ...EMPTY_CREW_HOGBUCKS, bounties: [bounty] })
    const row = screen.getByTestId('bounty-row').textContent ?? ''
    expect(row).toContain('1. Dana (won)')
    expect(row).toContain('2. You 180 zone min')
    expect(row).not.toMatch(/Dana \d/)
  })

  it('crowns hog of the week, without the number, everywhere', () => {
    panel({ ...EMPTY_CREW_HOGBUCKS, hogWeek: { week: '2026-11-30', winners: [DANA] } })
    const card = screen.getByTestId('hog-of-the-week')
    expect(card.textContent).toContain('Dana had the most zone minutes in the crew')
    expect(card.textContent).not.toMatch(/\d+ zone/)
    expect(screen.getByTestId('crew-pot')).toBeTruthy()
    expect(screen.getByTestId('crew-bounties')).toBeTruthy()
  })

  it('leaves the pot and the bounties out where the book is left out (the iPhone)', () => {
    h.book = false
    panel(EMPTY_CREW_HOGBUCKS)
    expect(screen.getByTestId('hog-of-the-week')).toBeTruthy()
    expect(screen.queryByTestId('crew-pot')).toBeNull()
    expect(screen.queryByTestId('crew-bounties')).toBeNull()
  })

  it('lets only the captain buy from the pot, once it has enough', () => {
    panel({ ...EMPTY_CREW_HOGBUCKS, pot: 9_000, owned: ['crew-banner'] })
    const rows = screen.getAllByTestId('crew-upgrade')
    expect(rows[0]!.textContent).toContain('On the banner')
    expect(rows[1]!.textContent).toContain('Buy for 7,500')
  })

  it('asks the database for a race finish once the rider gave one and results are final, never before', async () => {
    const entries = [{ userId: ME, result: { userId: ME, status: 'finished', seconds: 3540 } }]
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
    const { unmount } = panel(EMPTY_CREW_HOGBUCKS, { race: { id: RACE, startsAt: 1_000, raceOn: day(3) }, entries } as unknown as CrewRaceState)
    await new Promise((r) => setTimeout(r, 10))
    expect(h.finished).toEqual([])
    unmount()
    panel(EMPTY_CREW_HOGBUCKS, { race: { id: RACE, startsAt: 1_000, raceOn: day(9) }, entries } as unknown as CrewRaceState)
    await waitFor(() => expect(h.finished).toEqual([[RACE]]))
  })
})
