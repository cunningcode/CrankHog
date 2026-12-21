import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const tracked = vi.hoisted(() => vi.fn())
vi.mock('../../usage/track', () => ({ track: tracked }))
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }))
const now = { warnings: [] as { kind: string; text: string }[] }
vi.mock('../../db/load-watch', () => ({ unseenLoadWarnings: async () => now.warnings, dismissLoadWarnings: async () => void (now.warnings = []) }))
const { LoadWarningsCard } = await import('./LoadWarningsCard')

afterEach(() => cleanup())

describe('Home’s load warnings', () => {
  it('counts what it showed once a day by kind alone, and Got it puts it away', async () => {
    now.warnings = [
      { kind: 'long-run', text: 'Long run is 3 h 00, 33 % past your longest.' },
      { kind: 'run-volume', text: 'You’ve run 4 h 53.' },
    ]
    render(<LoadWarningsCard />)
    expect((await screen.findByTestId('load-warnings')).textContent).toContain('Long run is 3 h 00')
    cleanup()
    // Home opened again
    render(<LoadWarningsCard />)
    await screen.findByTestId('load-warnings')
    expect(tracked.mock.calls).toEqual([['load.warning', { kinds: 'long-run,run-volume' }]])
    fireEvent.click(screen.getByText('Got it'))
    await waitFor(() => expect(screen.queryByTestId('load-warnings')).toBeNull())
    expect(tracked).toHaveBeenLastCalledWith('load.seen', { kinds: 'long-run,run-volume' })
  })

  it('counts nothing when there’s nothing to say', async () => {
    tracked.mockClear()
    now.warnings = []
    render(<LoadWarningsCard />)
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('load-warnings')).toBeNull()
    expect(tracked).not.toHaveBeenCalled()
  })
})
