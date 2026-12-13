import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { WatchSends } = await import('./WatchSends')

afterEach(() => {
  cleanup()
  hogbucksStore.setState(EMPTY)
})

describe('the shop’s greyed list of what watchers send', () => {
  it('shows every send with its price, greyed and with nothing to press', () => {
    render(<WatchSends />)
    const list = screen.getByTestId('watch-sends')
    expect(within(list).queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByTestId('watch-send-dare-bolt').textContent).toContain('50')
    expect(screen.getByTestId('watch-send-boar-father').textContent).toContain('500')
    expect(screen.getByTestId('watch-send-gift-tip').textContent).toContain('Any amount')
    expect(screen.getByTestId('watch-send-double-dare').textContent).toContain('Twice the dare')
    expect(screen.getByTestId('watch-send-counter-storm').textContent).toContain('Pooled, while watching')
    expect(screen.getByTestId('watch-send-dare-bolt').getAttribute('aria-disabled')).toBe('true')
    expect(list.textContent).toContain('Only from the tray on a friend’s Watch page')
  })

  it('takes the database’s prices once the shop has read them', () => {
    hogbucksStore.setState({ ...EMPTY, sendPrices: new Map([['dare-bolt', 65]]) })
    render(<WatchSends />)
    expect(screen.getByTestId('watch-send-dare-bolt').textContent).toContain('65')
  })
})
