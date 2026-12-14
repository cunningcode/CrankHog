import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HogbucksMe, LedgerRow } from '@cloud/hogbucks'

let cloud = { signedIn: true, available: true }
vi.mock('../../cloud/runtime', () => ({ useCloud: <T,>(pick: (s: { status: typeof cloud }) => T) => pick({ status: cloud }) }))
// a link is an anchor naming where it goes
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: { tab?: string }; children: ReactNode }) => (
    <a href={`${to}${search?.tab ? `?tab=${search.tab}` : ''}`} {...rest}>
      {children}
    </a>
  ),
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { BalanceChip } = await import('./BalanceChip')
const { GAIN_MS } = await import('../../hogbucks/gain')

const DAY = 86_400_000
const me: HogbucksMe = { startedAt: 0, balance: 4_820, earned: 12_460, earnedYear: 12_460, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [1, 2, 3, 5, 7], ftpPerWatt: 10 }
const row = (id: number, amount: number, dated: number, earned = true): LedgerRow => ({ id, at: dated + 3_600_000, kind: earned ? 'earn' : 'tip', amount, earned, dated, ref: `r${id}`, detail: null })
const amount = () => screen.getByTestId('balance-chip-amount').textContent

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  // Sunday 13 December 2026, noon
  vi.setSystemTime(new Date(2026, 11, 13, 12))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  cloud = { signedIn: true, available: true }
  hogbucksStore.setState(EMPTY)
})

describe('the piggy bank in the top bar', () => {
  it('shows nothing signed out, or before the piggy bank is read', () => {
    cloud = { signedIn: false, available: true }
    hogbucksStore.setState({ ...EMPTY, me })
    const { rerender } = render(<BalanceChip />)
    expect(screen.queryByTestId('balance-chip')).toBeNull()
    cloud = { signedIn: true, available: true }
    hogbucksStore.setState({ ...EMPTY })
    rerender(<BalanceChip />)
    expect(screen.queryByTestId('balance-chip')).toBeNull()
  })

  it('shows what there is to spend and goes to the piggy bank', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip />)
    expect(amount()).toBe('4,820')
    const link = screen.getByRole('link', { name: 'Piggy bank: 4,820 Hogbucks' })
    expect(link.getAttribute('href')).toBe('/you?tab=hogbucks')
    expect(screen.getByRole('link', { name: 'Shop' }).getAttribute('href')).toBe('/you?tab=shop')
  })

  it('is red below zero, and says why', () => {
    hogbucksStore.setState({ ...EMPTY, me: { ...me, balance: -120 } })
    render(<BalanceChip />)
    expect(amount()).toBe('−120')
    expect(screen.getByTestId('balance-chip-amount').className).toContain('text-bad')
    expect(screen.getByRole('link', { name: 'Piggy bank: minus 120 Hogbucks' })).toBeTruthy()
    expect(screen.getByTestId('balance-chip-card').textContent).toContain('A lost dare')
  })

  it('says "+48" when Hogbucks come in, adds up what follows, and lets it go', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip />)
    // the first read is no news
    expect(screen.queryByTestId('balance-chip-gain')).toBeNull()
    act(() => hogbucksStore.setState({ me: { ...me, balance: 4_868 } }))
    expect(screen.getByTestId('balance-chip-gain').textContent).toBe('+48')
    act(() => vi.advanceTimersByTime(GAIN_MS / 2))
    act(() => hogbucksStore.setState({ me: { ...me, balance: 4_880 } }))
    expect(screen.getByTestId('balance-chip-gain').textContent).toBe('+60')
    act(() => vi.advanceTimersByTime(GAIN_MS))
    expect(screen.queryByTestId('balance-chip-gain')).toBeNull()
  })

  it('takes "+N" down at once when Hogbucks go out', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip />)
    act(() => hogbucksStore.setState({ me: { ...me, balance: 5_000 } }))
    expect(screen.getByTestId('balance-chip-gain').textContent).toBe('+180')
    // a lost dare: "+180" beside a piggy bank below zero would read wrong
    act(() => hogbucksStore.setState({ me: { ...me, balance: -120 } }))
    expect(screen.queryByTestId('balance-chip-gain')).toBeNull()
  })

  it('never takes a fall for news, nor the first read after signing in again', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip />)
    act(() => hogbucksStore.setState({ me: { ...me, balance: 3_000 } }))
    expect(screen.queryByTestId('balance-chip-gain')).toBeNull()
    act(() => hogbucksStore.setState({ me: null }))
    act(() => hogbucksStore.setState({ me: { ...me, balance: 9_000 } }))
    expect(screen.queryByTestId('balance-chip-gain')).toBeNull()
  })

  it('on a phone, puts "+N" on the chip\'s corner so the chip never grows', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip compact />)
    act(() => hogbucksStore.setState({ me: { ...me, balance: 4_868 } }))
    expect(screen.getByTestId('balance-chip-gain').className).toContain('absolute')
  })

  it('shortens a big piggy bank on a phone, and only there', () => {
    hogbucksStore.setState({ ...EMPTY, me: { ...me, balance: 12_460 } })
    const { rerender } = render(<BalanceChip compact />)
    expect(amount()).toBe('12.5K')
    expect(screen.getByRole('link', { name: 'Piggy bank: 12,460 Hogbucks' })).toBeTruthy()
    rerender(<BalanceChip />)
    expect(amount()).toBe('12,460')
  })

  it('counts what was earned this week, as the piggy bank does', () => {
    const now = Date.now()
    hogbucksStore.setState({
      ...EMPTY,
      me,
      ledger: [row(4, 120, now - DAY), row(3, 500, now - DAY, false), row(2, 190, now - 4 * DAY), row(1, 75, now - 9 * DAY)],
      more: false,
    })
    render(<BalanceChip />)
    expect(screen.getByTestId('balance-chip-week').textContent).toBe('12,460 earned · +310 this week')
  })

  it('puts the card away on Escape until the pointer comes back', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip />)
    expect(screen.getByTestId('balance-chip-card')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('balance-chip-card')).toBeNull()
    fireEvent.mouseEnter(screen.getByTestId('balance-chip'))
    expect(screen.getByTestId('balance-chip-card')).toBeTruthy()
  })

  it('keeps the card out of the Mac window\'s drag area, gap and all', () => {
    hogbucksStore.setState({ ...EMPTY, me })
    render(<BalanceChip />)
    expect(screen.getByTestId('balance-chip-card').parentElement!.className).toContain('no-drag')
  })

  it('leaves the week out until the list read holds all of it', () => {
    const now = Date.now()
    hogbucksStore.setState({ ...EMPTY, me, ledger: [row(2, 120, now - DAY)], more: true })
    render(<BalanceChip />)
    expect(screen.getByTestId('balance-chip-week').textContent).toBe('12,460 earned')
  })
})
