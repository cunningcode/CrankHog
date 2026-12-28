import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShopItem } from '@core/hogbucks/shop'

const h = vi.hoisted(() => ({ lock: null as string | null, hog: { prices: null, owned: [], me: { balance: 500, owed: 0 } } }))
vi.mock('@game/state', async (real) => ({ ...(await real<object>()), useGameItemLock: () => h.lock }))
vi.mock('../../hogbucks/store', async (real) => ({ ...(await real<object>()), useHogbucks: <T,>(pick: (s: typeof h.hog) => T) => pick(h.hog) }))
vi.mock('@tanstack/react-router', async (real) => ({ ...(await real<object>()), useNavigate: () => vi.fn() }))

const { ItemCard, ItemDialog } = await import('./Shop')
const item: ShopItem = { id: 'thing', shelf: 'pets', name: 'Thing', price: 30, kind: 'use', blurb: 'A thing.', ready: true }

afterEach(() => {
  cleanup()
  h.lock = null
})

describe('one of the game’s items in the Trough', () => {
  it('sells once it’s open', () => {
    render(<ItemDialog item={item} onClose={() => undefined} />)
    expect((screen.getByTestId('shop-buy') as HTMLButtonElement).disabled).toBe(false)
  })
  it('shows it can’t be bought yet, and when it can', () => {
    h.lock = 'Opens later on.'
    render(<ItemCard item={item} onOpen={() => undefined} />)
    expect(screen.getByTestId('shop-item-thing').textContent).toContain('Not open yet')
    cleanup()
    render(<ItemDialog item={item} onClose={() => undefined} />)
    expect((screen.getByTestId('shop-buy') as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).toContain('Opens later on.')
  })
})
