import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogYear } from '@core/hogbucks/social'

const ME = '00000000-0000-0000-0000-00000000000a'
const DANA = '00000000-0000-0000-0000-00000000000b'
let years: Record<string, HogYear | null> = {}
const asked: [string, number][] = []
// the year comes over the community channel (hogbucks/social.ts), answered here as the database would
vi.mock('../../hogbucks/client', () => ({
  call: async (op: { op: string; userId: string; year: number }) => {
    if (op.op !== 'hogbucksYear') throw new Error(`unexpected ${op.op}`)
    asked.push([op.userId, op.year])
    return years[op.userId] ?? null
  },
}))

const { WrappedHogbucks, WrappedHogbucksRow } = await import('./WrappedHogbucks')

const year = (over: Partial<HogYear> = {}): HogYear => ({
  year: 2026,
  earned: 41_234,
  zoneS: [3600, 216_000, 36_000, 18_000, 1800, 0, 0],
  bolts: 3,
  boars: null,
  burned: 0,
  buys: [
    { item: 'bike-penny', n: 1, spent: 6000 },
    { item: 'kit-duckhat', n: 1, spent: 400 },
  ],
  ...over,
})

afterEach(() => {
  cleanup()
  years = {}
  asked.length = 0
})

describe('the year in review’s Hogbucks', () => {
  it('shows what the year earned, its top zone, the bolts survived and the dumbest thing bought', async () => {
    years = { [ME]: year() }
    render(<WrappedHogbucks userId={ME} year={2026} />)
    const card = await screen.findByTestId('wrapped-hogbucks')
    expect(card.textContent).toContain('41,234')
    expect(card.textContent).toMatch(/Top zoneZ2/)
    expect(card.textContent).toMatch(/78 % of your paid time/)
    expect(card.textContent).toMatch(/Bolts survived3/)
    // boars aren't counted yet: no boars
    expect(card.textContent).not.toMatch(/Boars/)
    expect(screen.getByTestId('wrapped-dumbest').textContent).toMatch(/Penny-farthing.*6,000.*Exactly as fast as the bike you had/)
    // never a word about bets in the year in review
    expect(card.textContent).not.toMatch(/\b(bet|bets|wager|stake|odds)\b/i)
    expect(asked).toEqual([[ME, 2026]])
  })

  it('names the burn pile when the fire cost more than anything bought, and counts boars once they’re counted', async () => {
    years = { [ME]: year({ burned: 12_000, boars: 5 }) }
    render(<WrappedHogbucks userId={ME} year={2026} />)
    expect((await screen.findByTestId('wrapped-dumbest')).textContent).toMatch(/The burn pile.*12,000.*bought nothing at all/)
    expect(screen.getByTestId('wrapped-hogbucks').textContent).toMatch(/Boars escaped5/)
  })

  it('stays away signed out, before Hogbucks, or with nothing to show', async () => {
    const { container } = render(<WrappedHogbucks userId={null} year={2026} />)
    render(<WrappedHogbucks userId={ME} year={2025} />)
    years = { [DANA]: year({ earned: 0, zoneS: [0, 0, 0, 0, 0, 0, 0], bolts: null, buys: [] }) }
    render(<WrappedHogbucks userId={DANA} year={2026} />)
    await Promise.resolve()
    expect(container.textContent).toBe('')
    expect(screen.queryByTestId('wrapped-hogbucks')).toBeNull()
    expect(asked).toEqual([[DANA, 2026]])
  })

  it('puts a friend’s Hogbucks year on their year card, only when the database gives it', async () => {
    years = { [DANA]: year({ boars: 2 }) }
    render(<WrappedHogbucksRow userId={DANA} year={2026} mine={false} />)
    const row = await screen.findByTestId('wrapped-hogbucks-row')
    expect(row.textContent).toMatch(/Hogbucks earned.*41,234/)
    expect(row.textContent).toMatch(/Boars escaped2.*Bolts survived3/)
    expect(row.textContent).toMatch(/Their dumbest buyPenny-farthing/)
    cleanup()
    // a friend who doesn't show their meter: the database says nothing, and nothing shows
    render(<WrappedHogbucksRow userId={ME} year={2026} mine={false} />)
    await Promise.resolve()
    expect(screen.queryByTestId('wrapped-hogbucks-row')).toBeNull()
  })
})
