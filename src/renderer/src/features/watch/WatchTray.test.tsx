import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The watch tray's treat for the rider's pet (core/hogbucks/tray.ts TOSS_ITEM): shown with a pet on their card, its
// count as the room last said, "Full" at 50, and the database's refusal in words.

const h = vi.hoisted(() => ({ tossed: [] as unknown[][], refuse: null as string | null }))
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: {
    prices: async () => [{ item: 'pet-treat', price: 50 }],
    me: async () => null,
    tossTreat: async (...a: unknown[]) => {
      h.tossed.push(a)
      if (h.refuse) throw new Error(h.refuse)
      return { id: 'x', pet: 'goose', fed: 34, amount: 50, balance: 450 }
    },
  },
}))
vi.mock('../../hogbucks/bets', () => ({ refreshBets: async () => undefined, useBets: () => null }))
vi.mock('./DareTray', () => ({ DareTray: () => null }))
vi.mock('./BoarTray', () => ({ BoarTray: () => null }))

const { watchViewStore } = await import('../../community/watch-view')
const { hogbucksStore } = await import('../../hogbucks/store')
const { WatchTray } = await import('./WatchTray')

const RIDER = 'bbbbbbbb-0000-4000-8000-00000000000b'
const card = (pet: string, petFed?: number) => ({ v: 1, outfit: { pet }, sex: 'male', skin: 'peach', hair: 'dark-brown', ...(petFed ? { petFed } : {}) })

function watching(avatar: object | null, riderPet: { pet: string; fed: number } | null = null, treats = true) {
  act(() => {
    watchViewStore.setState({ rider: RIDER, status: 'watching', hello: { gifts: true, ...(treats ? { treats: true } : {}) } as never, riderAvatar: avatar as never, riderPet, joinedAt: Date.now() - 60_000 })
    hogbucksStore.setState({ me: { balance: 500, earned: 2_000, owed: 0 } as never })
  })
}

afterEach(() => {
  cleanup()
  h.tossed.length = 0
  h.refuse = null
})

describe('a treat for their pet', () => {
  it('shows only while they have a pet with them', () => {
    watching(card('pet.none'))
    render(<WatchTray name="Jack" />)
    expect(screen.queryByTestId('watch-tray-toss')).toBeNull()
    cleanup()
    watching(card('pet.goose', 33))
    render(<WatchTray name="Jack" />)
    expect(screen.getByTestId('watch-tray-toss-button').textContent).toContain('Treat for their goose')
    expect(screen.getByTestId('watch-tray-toss-count').textContent).toBe('33 of 50 treats')
  })

  it('isn’t offered when the rider’s app can’t play it, and can’t reach a pet riding on the bike', () => {
    watching(card('pet.goose', 33), null, false)
    render(<WatchTray name="Jack" />)
    expect(screen.queryByTestId('watch-tray-toss')).toBeNull()
    cleanup()
    watching({ ...card('pet.dog', 3), outfit: { pet: 'pet.dog', bike: 'bike.tandem' } })
    render(<WatchTray name="Jack" />)
    const button = screen.getByTestId('watch-tray-toss-button') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('title')).toContain('riding on the bike')
  })

  it('takes the room’s count over the card’s, and is full at 50', () => {
    watching(card('pet.goose', 33), { pet: 'goose', fed: 50 })
    render(<WatchTray name="Jack" />)
    const button = screen.getByTestId('watch-tray-toss-button') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.textContent).toContain('Full')
    expect(button.getAttribute('title')).toContain('can’t eat another bite')
  })

  it('tosses it at the price shown, and says the database’s refusal', async () => {
    watching(card('pet.goose', 33))
    render(<WatchTray name="Jack" />)
    await act(async () => {
      fireEvent.click(screen.getByTestId('watch-tray-toss-button'))
    })
    expect(h.tossed[0]?.slice(0, 2)).toEqual([RIDER, 50])
    expect(watchViewStore.getState().riderPet).toEqual({ pet: 'goose', fed: 34 })
    cleanup()
    h.refuse = 'They’ve turned gifts and pranks off.'
    // (past the tray's pace)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 5_000)
    render(<WatchTray name="Jack" />)
    await act(async () => {
      fireEvent.click(screen.getByTestId('watch-tray-toss-button'))
    })
    vi.useRealTimers()
    expect(screen.getByTestId('watch-tray-toss').textContent).toContain('turned gifts and pranks off')
  })
})
