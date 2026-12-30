// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rideStore } from '../../stores/ride'
import { FinishTime } from './FinishTime'
import { GuardBanner } from './GuardBanner'

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const start = Date.UTC(2026, 11, 30, 1, 0, 10)

beforeEach(() => {
  vi.useFakeTimers({ now: start })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  rideStore.setState(rideStore.getInitialState(), true)
})

describe('FinishTime', () => {
  it('says when the ride ends, later as a pause goes on', () => {
    rideStore.setState({ active: true, plan: { remainingS: 1800 } as never })
    render(<FinishTime />)
    expect(screen.getByTestId('finish-time').textContent).toBe(`Est. finish ${time(start + 1_800_000)}`)
    act(() => vi.advanceTimersByTime(120_000))
    expect(screen.getByTestId('finish-time').textContent).toBe(`Est. finish ${time(start + 1_920_000)}`)
  })

  it('is nothing on a ride with no end', () => {
    rideStore.setState({ active: true, plan: { remainingS: null } as never })
    render(<FinishTime />)
    expect(screen.queryByTestId('finish-time')).toBeNull()
  })
})

describe('GuardBanner', () => {
  it('says how to go on while the ride is paused, not while it waits to start', () => {
    rideStore.setState({ active: true, snapshot: { state: 'waiting' } as never })
    render(<GuardBanner />)
    expect(screen.queryByTestId('paused-banner')).toBeNull()
    act(() => rideStore.setState({ snapshot: { state: 'paused' } as never }))
    expect(screen.getByTestId('paused-banner').textContent).toBe('Paused. Start pedaling to resume.')
  })
})
