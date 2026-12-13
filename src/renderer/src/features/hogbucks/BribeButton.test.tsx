import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ScheduledWorkout } from '@core/workout/schedule'

// The bribe beside today's workout: never on one from intervals.icu, which the next sync would only bring back after
// the coach had been paid.
const { cloudStore } = await import('../../cloud/runtime')
const { BribeButton } = await import('./BribeButton')

const entry = (source: ScheduledWorkout['source']): ScheduledWorkout => ({ id: 'e1', date: '2026-12-13', workoutId: 'builtin:vo2max-5x4', workout: null, name: '5x4 VO2', source, createdAt: 0 })

afterEach(() => cleanup())

describe('the bribe', () => {
  it('is offered on the rider’s own workouts, signed in, and never on intervals.icu’s', () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
    const { unmount } = render(<BribeButton entry={entry('manual')} />)
    expect(screen.queryByTestId('bribe-open')).not.toBeNull()
    unmount()
    render(<BribeButton entry={entry('intervals')} />)
    expect(screen.queryByTestId('bribe-open')).toBeNull()
  })
})
