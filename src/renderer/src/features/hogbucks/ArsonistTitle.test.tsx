import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogBoards } from '@core/hogbucks/social'

const ME = '00000000-0000-0000-0000-00000000000a'
let burned = 7_000
const worn: (string | null)[] = []
vi.mock('../../community/runtime', () => ({ useCommunity: <T,>(pick: (s: { profile: { userId: string } }) => T) => pick({ profile: { userId: ME } }) }))
vi.mock('../../hogbucks/social', () => ({
  hogbucksSocial: { boards: async (): Promise<HogBoards> => ({ period: 'all', riders: [{ userId: ME, meter: 0, boars: null, bolts: null, burned, given: 0 }] }) },
}))
vi.mock('../../hogbucks/flair', () => ({
  wearFlair: async (_slot: string, item: string | null) => {
    worn.push(item)
  },
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { NO_FLAIR } = await import('@core/hogbucks/flair')
const { ArsonistTitle } = await import('./ArsonistTitle')

afterEach(() => {
  cleanup()
  hogbucksStore.setState({ ...EMPTY }, true)
  worn.length = 0
  burned = 7_000
})

describe('the burn pile’s title', () => {
  it('says how much more there is to burn before the title is the rider’s', async () => {
    render(<ArsonistTitle />)
    await waitFor(() => expect(screen.getByTestId('arsonist-to-go').textContent).toBe('Burn 3,000 more for the title Arsonist.'))
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('once the database has granted it, wears it under the rider’s name and takes it off', async () => {
    hogbucksStore.setState({ owned: [{ item: 'title-arsonist', uses: 0, until: null }], flair: NO_FLAIR })
    render(<ArsonistTitle />)
    const sw = screen.getByRole('switch')
    expect(sw.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(sw)
    await waitFor(() => expect(worn).toEqual(['title-arsonist']))
    cleanup()
    hogbucksStore.setState({ flair: { ...NO_FLAIR, title: 'Arsonist' } })
    render(<ArsonistTitle />)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(worn).toEqual(['title-arsonist', null]))
  })
})
