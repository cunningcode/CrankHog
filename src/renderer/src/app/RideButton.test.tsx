import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CrankHogBridge, EventMap } from '@shared/ipc/contract'
import { rideStore } from '../stores/ride'
import { startWindowShown } from '../stores/window-shown'
import { RideButton } from './RideButton'

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))

let sight: (w: EventMap['window.shown']) => void = () => {}
let stop = () => {}
const before = rideStore.getState()

beforeEach(() => {
  window.crankhog = {
    platform: 'electron',
    on: (_e: string, l: (p: EventMap['window.shown']) => void) => {
      sight = l
      return () => {}
    },
  } as unknown as CrankHogBridge
  stop = startWindowShown()
})
afterEach(() => {
  cleanup()
  stop()
  rideStore.setState(before, true)
})

it('laps the track during a ride, but not while nobody can see the window', () => {
  rideStore.setState({ active: true, snapshot: { state: 'riding', movingS: 60 } as never })
  const { container } = render(<RideButton />)
  const laps = () => container.querySelector('animateMotion') !== null
  expect(laps()).toBe(true)
  for (const gone of [{ shown: false }, { shown: true, covered: true }]) {
    act(() => sight(gone))
    expect(laps()).toBe(false)
    act(() => sight({ shown: true, covered: false }))
    expect(laps()).toBe(true)
  }
})
