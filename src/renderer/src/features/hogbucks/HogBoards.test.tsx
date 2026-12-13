import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogBoardPeriod, HogBoards as Boards } from '@core/hogbucks/social'

const ME = '00000000-0000-0000-0000-00000000000a'
const DANA = '00000000-0000-0000-0000-00000000000b'
const THEO = '00000000-0000-0000-0000-00000000000c'

const state = {
  profile: { userId: ME, displayName: 'Ray', photo: null, ftpW: null, weightKg: null },
  friends: [
    { userId: DANA, name: 'Dana', photo: null, ftpW: null, weightKg: null, direction: 'friend' },
    { userId: THEO, name: 'Theo', photo: null, ftpW: null, weightKg: null, direction: 'friend' },
  ],
  now: [],
}
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock('../../community/runtime', () => ({
  refreshFriendsNow: async () => undefined,
  useCommunity: <T,>(pick: (s: typeof state) => T) => pick(state),
}))
let boards: (p: HogBoardPeriod) => Promise<Boards> = async () => ({ period: 'all', riders: [] })
const asked: HogBoardPeriod[] = []
vi.mock('../../hogbucks/social', () => ({
  hogbucksSocial: {
    boards: (p: HogBoardPeriod) => {
      asked.push(p)
      return boards(p)
    },
  },
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { HogBoards } = await import('./HogBoards')

const signIn = () => hogbucksStore.setState({ me: { startedAt: 0, balance: 99_999, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [1, 2, 3, 4, 5, 6, 7], ftpPerWatt: 10 } })

afterEach(() => {
  cleanup()
  hogbucksStore.setState({ ...EMPTY }, true)
  asked.length = 0
})

describe('the Hogbucks boards', () => {
  it('stays away signed out', () => {
    render(<HogBoards />)
    expect(screen.queryByTestId('hog-boards')).toBeNull()
    expect(asked).toEqual([])
  })

  it('ranks the lifetime meter with rank badges, all time, and never shows a balance', async () => {
    signIn()
    boards = async (p) => ({
      period: p,
      riders: [
        { userId: ME, meter: 12_000, boars: null, bolts: 4, burned: 10_001, given: 0 },
        { userId: DANA, meter: 30_000, boars: null, bolts: 1, burned: 0, given: 250 },
      ],
    })
    render(<HogBoards />)
    const list = await screen.findByTestId('hog-board')
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringMatching(/^1.*Dana.*Hog.*30,000$/), expect.stringMatching(/^2.*Ray \(you\).*Porker.*12,000$/)])
    expect(document.body.textContent).not.toContain('99,999')
    // the boars board stays away until the database counts boars; the bolts board is there
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['Lifetime meter', 'Bolts grounded', 'Most burned', 'Most generous'])
  })

  it('switches boards and to this year', async () => {
    signIn()
    boards = async (p) => ({
      period: p,
      riders: [
        { userId: ME, meter: p === 'year' ? 500 : 12_000, boars: 3, bolts: 4, burned: 10_001, given: 0 },
        { userId: DANA, meter: 900, boars: 7, bolts: 1, burned: 0, given: 250 },
        { userId: THEO, meter: 100, boars: 0, bolts: 0, burned: 0, given: 0 },
      ],
    })
    render(<HogBoards />)
    await screen.findByTestId('hog-board')
    fireEvent.click(screen.getByRole('tab', { name: /Most burned/ }))
    let rows = within(screen.getByTestId('hog-board')).getAllByRole('listitem')
    expect(rows[0]!.textContent).toMatch(/^1.*Ray.*10,001$/)
    // nothing burned: listed, unranked
    expect(rows[1]!.textContent).toMatch(/^·/)
    fireEvent.click(screen.getByRole('tab', { name: /Boars escaped/ }))
    rows = within(screen.getByTestId('hog-board')).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent?.slice(0, 1))).toEqual(['1', '2', '·'])
    fireEvent.click(screen.getByRole('radio', { name: 'This year' }))
    await waitFor(() => expect(asked).toContain('year'))
    fireEvent.click(screen.getByRole('tab', { name: /Earned this year/ }))
    await waitFor(() => expect(within(screen.getByTestId('hog-board')).getAllByRole('listitem')[0]!.textContent).toMatch(/Dana.*900$/))
    // the rank goes with the lifetime meter, so not on this year's
    expect(screen.getByTestId('hog-board').textContent).not.toMatch(/Piglet|Porker/)
  })

  it('says why a friend isn’t there', async () => {
    signIn()
    boards = async (p) => ({ period: p, riders: [{ userId: ME, meter: 10, boars: null, bolts: null, burned: 0, given: 0 }] })
    render(<HogBoards />)
    expect(await screen.findByText(/once they share their rides and show their Hogbucks meter/)).toBeTruthy()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Lifetime meter', 'Most burned', 'Most generous'])
  })
})
