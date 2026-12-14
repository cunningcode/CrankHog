import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge, UpdateStatus } from '@shared/ipc/contract'
import { rideStore } from '../../stores/ride'
import { checkForUpdatesIfDue, requiredUpdateNow, startUpdateStatus } from '../../stores/updates'
import { CommunityUpdateGate, UpdateGate, UpdateGateBar } from './UpdateGate'

let path = '/'
vi.mock('@tanstack/react-router', () => ({
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) => select({ location: { pathname: path } }),
}))

const invoke = vi.fn()
let push: (s: UpdateStatus) => void = () => undefined
const RIDE = rideStore.getState()

beforeEach(() => {
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string) => (channel === 'update.install' ? { ok: true } : { state: 'checking' }))
  window.crankhog = {
    invoke,
    on: (channel: string, fn: (s: UpdateStatus) => void) => {
      if (channel === 'update.status') push = fn
      return () => undefined
    },
    send: () => undefined,
  } as unknown as CrankHogBridge
  startUpdateStatus()
  rideStore.setState(RIDE, true)
})
afterEach(() => cleanup())

describe('the update a ride or Community waits for', () => {
  it('follows the Mac updater, and never holds up a ride already recording', () => {
    act(() => push({ state: 'up-to-date', checkedAt: Date.now() }))
    expect(requiredUpdateNow()).toBeNull()
    act(() => push({ state: 'downloading', version: '2.3.5', percent: 0 }))
    expect(requiredUpdateNow()).toEqual({ version: '2.3.5', step: 'downloading', percent: 0, bytes: null })
    act(() => push({ state: 'ready', version: '2.3.5' }))
    expect(requiredUpdateNow()?.step).toBe('restart')
    rideStore.setState({ active: true })
    expect(requiredUpdateNow()).toBeNull()
    // dev, web, iPhone and unsigned builds can't update themselves
    rideStore.setState({ active: false })
    act(() => push({ state: 'unsupported', reason: 'web' }))
    expect(requiredUpdateNow()).toBeNull()
  })

  it('checks on the way in once a while, not on every visit', () => {
    act(() => push({ state: 'idle', checkedAt: null }))
    checkForUpdatesIfDue()
    checkForUpdatesIfDue()
    expect(invoke.mock.calls.filter(([c]) => c === 'update.check')).toHaveLength(1)
  })
})

describe('UpdateGate', () => {
  it('restarts into a downloaded update', () => {
    render(<UpdateGate what="ride" update={{ version: '2.3.5', step: 'restart', percent: 100, bytes: null }} />)
    expect(screen.getByRole('heading').textContent).toBe('Update to ride')
    expect(screen.getByTestId('update-gate').textContent).toContain('CrankHog 2.3.5 is out')
    fireEvent.click(screen.getByTestId('update-gate-restart'))
    expect(invoke).toHaveBeenCalledWith('update.install', {})
  })

  it('downloads one found with automatic updates off', () => {
    render(<UpdateGate what="community" update={{ version: '2.3.5', step: 'download', percent: 0, bytes: null }} />)
    expect(screen.getByRole('heading').textContent).toBe('Update to use Community')
    fireEvent.click(screen.getByTestId('update-gate-download'))
    expect(invoke).toHaveBeenCalledWith('update.download', {})
  })

  it('shows a download under way, with nothing to press', () => {
    render(<UpdateGateBar update={{ version: '2.3.5', step: 'downloading', percent: 41, bytes: 182_000_000 }} />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('41')
    expect(screen.getByTestId('update-gate-progress').textContent).toBe('41 % of 182 MB')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('CommunityUpdateGate', () => {
  const page = () => render(<CommunityUpdateGate><p data-testid="page">the page</p></CommunityUpdateGate>)
  const go = (to: string, view: ReturnType<typeof page>) => {
    path = to
    view.rerender(<CommunityUpdateGate><p data-testid="page">the page</p></CommunityUpdateGate>)
  }
  const shown = () => ({ page: !!screen.queryByTestId('page'), gate: !!screen.queryByTestId('update-gate'), bar: !!screen.queryByTestId('update-bar') })

  it('holds the way in, never a page already open', () => {
    act(() => push({ state: 'up-to-date', checkedAt: Date.now() }))
    path = '/community/watch/friend'
    const view = page()
    expect(shown()).toEqual({ page: true, gate: false, bar: false })
    // a friend's ride being watched, a post half typed: the page stays, with the update over it
    act(() => push({ state: 'ready', version: '2.3.5' }))
    expect(shown()).toEqual({ page: true, gate: false, bar: true })
    // another Community page is another way in
    go('/community/crew/c1', view)
    expect(shown()).toEqual({ page: false, gate: true, bar: false })
    // and so is coming back, or coming back from elsewhere
    go('/community/watch/friend', view)
    expect(shown()).toEqual({ page: false, gate: true, bar: false })
    go('/history', view)
    expect(shown()).toEqual({ page: true, gate: false, bar: false })
    go('/community/watch/friend', view)
    expect(shown()).toEqual({ page: false, gate: true, bar: false })
  })
})
