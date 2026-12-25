import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { climbStore } from '../../runtime/climb'
import { settingsStore } from '../../stores/settings'
import { ClimbChoice } from './ClimbChoice'

const ready = { status: 'ready' as const, limits: { min: -10, max: 20 }, locked: null }
beforeEach(() => {
  window.crankhog = { invoke: vi.fn(async (_c: string, r: { patch?: object }) => ({ ...settingsStore.getState(), ...(r?.patch ?? r) })), on: () => () => undefined, send: () => undefined } as unknown as typeof window.crankhog
  settingsStore.setState({ ...DEFAULT_SETTINGS, climb: { have: true, follow: true } }, true)
  climbStore.setState({ tilt: null })
})
afterEach(cleanup)

describe('ClimbChoice', () => {
  it('shows only to a rider with a CLIMB', () => {
    settingsStore.setState({ climb: { have: false, follow: true } })
    render(<ClimbChoice />)
    expect(screen.queryByTestId('climb-choice')).toBeNull()
  })

  it('says what to press on the CLIMB for each, by what it knows of the lock', () => {
    climbStore.setState({ tilt: ready })
    const { rerender } = render(<ClimbChoice />)
    expect(screen.getByRole('status').textContent).toMatch(/tilts with the road.*Unlock it first/)
    climbStore.setState({ tilt: { ...ready, locked: true } })
    rerender(<ClimbChoice />)
    expect(screen.getByRole('status').textContent).toMatch(/is locked: tap the center button/)
    settingsStore.setState({ climb: { have: true, follow: false } })
    rerender(<ClimbChoice />)
    expect(screen.getByRole('status').textContent).toMatch(/locked, so the bike stays put/)
  })

  it('says ERG won’t tilt it where the KICKR has no tilt control', () => {
    climbStore.setState({ tilt: { status: 'none', limits: null, locked: null } })
    render(<ClimbChoice />)
    expect(screen.getByRole('status').textContent).toMatch(/In ERG it stays where it is/)
  })

  it('keeps the choice', async () => {
    render(<ClimbChoice />)
    fireEvent.click(screen.getByText('Stay level'))
    await waitFor(() => expect(settingsStore.getState().climb.follow).toBe(false))
  })
})
