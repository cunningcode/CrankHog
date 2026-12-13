import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogbucksMe } from '@cloud/hogbucks'
import type { HogBet, MyBets } from '@core/hogbucks/bets'

const ME = '00000000-0000-0000-0000-00000000000a'
const DANA = '00000000-0000-0000-0000-00000000000b'
const BET = '10000000-0000-0000-0000-000000000001'

const cloud = vi.hoisted(() => ({ answered: [] as [string, boolean][], house: [] as boolean[], challenged: [] as unknown[] }))
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: {
    answerChallenge: async (bet: string, accept: boolean) => void cloud.answered.push([bet, accept]),
    setHouse: async (on: boolean) => void cloud.house.push(on),
    challenge: async (...a: unknown[]) => void cloud.challenged.push(a),
    cancelBet: async () => undefined,
    callShot: async () => 'x',
  },
}))
const bets = vi.hoisted(() => ({ mine: null as MyBets | null }))
vi.mock('../../hogbucks/bets', () => ({
  useBets: <T,>(pick: (s: { mine: MyBets | null; error: string | null }) => T) => pick({ mine: bets.mine, error: null }),
  refreshBets: async () => false,
}))
vi.mock('../../hogbucks/runtime', () => ({ refreshHogbucks: async () => undefined }))
vi.mock('../../community/runtime', () => ({
  useCommunity: <T,>(pick: (s: unknown) => T) =>
    pick({ profile: { userId: ME }, friends: [{ userId: DANA, name: 'Dana', direction: 'friend' }], crews: [] }),
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { BetsCard } = await import('./Bets')

const me = (over: Partial<HogbucksMe> = {}): HogbucksMe => ({
  startedAt: 0,
  balance: 1_240,
  earned: 3_100,
  earnedYear: 3_100,
  lastWorkout: null,
  hungryFrom: null,
  hungryBase: null,
  carryMilli: 0,
  owed: 0,
  rates: [1, 2, 3, 4, 5, 6, 7],
  ftpPerWatt: 10,
  ...over,
})
const asked: HogBet = {
  id: BET,
  kind: 'h2h',
  metric: 'zone',
  owner: DANA,
  crewId: null,
  stake: 300,
  target: null,
  startsAt: 0,
  endsAt: 7 * 86_400_000,
  status: 'asked',
  result: null,
  createdAt: 0,
  settledAt: null,
  riders: [
    { userId: DANA, name: 'Dana', status: 'in', score: null, payout: null, rank: null },
    { userId: ME, name: 'Ann', status: 'asked', score: null, payout: null, rank: null },
  ],
}

afterEach(() => {
  cleanup()
  hogbucksStore.setState({ ...EMPTY })
})

describe('the piggy bank’s bets', () => {
  it('shows what can be staked and what’s held, and a friend’s challenge to answer', async () => {
    hogbucksStore.setState({ me: me(), loaded: true })
    bets.mine = { wagerable: 940, held: 300, house: false, bets: [asked], due: [], races: [], hype: [] }
    render(<BetsCard />)
    const card = screen.getByTestId('hogbucks-bets')
    expect(card.textContent).toContain('940 you can stake')
    expect(card.textContent).toContain('300 held')
    const ask = within(screen.getByTestId('bets-asked'))
    expect(ask.getByText(/challenged you/).textContent).toContain('most zone minutes, 300 each')
    fireEvent.click(ask.getByTestId('bet-accept'))
    await waitFor(() => expect(cloud.answered).toEqual([[BET, true]]))
  })

  it('says staking opens at 1,000 earned, as tipping does', async () => {
    hogbucksStore.setState({ me: me({ earned: 400 }), loaded: true })
    bets.mine = { wagerable: 940, held: 0, house: false, bets: [], due: [], races: [], hype: [] }
    render(<BetsCard />)
    fireEvent.click(screen.getByTestId('bets-call'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Bets open once you’ve earned 1,000 Hogbucks training.')
    expect(dialog.textContent).toContain('your stake comes back')
  })

  it('turns the house hog on and off in the database', async () => {
    hogbucksStore.setState({ me: me(), loaded: true })
    bets.mine = { wagerable: 940, held: 0, house: false, bets: [], due: [], races: [], hype: [] }
    render(<BetsCard />)
    fireEvent.click(screen.getByRole('switch', { name: 'The house hog' }))
    await waitFor(() => expect(cloud.house).toEqual([true]))
  })

  it('won’t send a challenge tips would pay for, and says what can be staked', async () => {
    hogbucksStore.setState({ me: me(), loaded: true })
    bets.mine = { wagerable: 50, held: 0, house: false, bets: [], due: [], races: [], hype: [] }
    render(<BetsCard />)
    fireEvent.click(screen.getByTestId('bets-challenge'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Friend to challenge'), { target: { value: DANA } })
    expect(dialog.textContent).toContain('Tips and what you’ve won in the last 30 days can’t go on a bet. You’ve got 50 you can stake.')
    expect((within(dialog).getByTestId('challenge-send') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(within(dialog).getByLabelText('Stake in Hogbucks'), { target: { value: '40' } })
    expect((within(dialog).getByTestId('challenge-send') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(within(dialog).getByTestId('challenge-send'))
    await waitFor(() => expect(cloud.challenged).toHaveLength(1))
    expect(cloud.challenged[0]).toEqual([DANA, 'zone', 40, expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/)])
  })
})
