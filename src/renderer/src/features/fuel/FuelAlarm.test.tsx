import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALARM_SHOW_MS } from '@core/ride/fueling'
import { windowCovered } from '../../moments/covered'
import { dismissFuelAlarm, showFuelAlarm } from '../../stores/ride'
import { FuelAlarm } from './FuelAlarm'

const reduceMotion = (on: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: on, addEventListener: () => undefined, removeEventListener: () => undefined }))

beforeEach(() => {
  vi.useFakeTimers()
  reduceMotion(false)
})
afterEach(() => {
  cleanup()
  dismissFuelAlarm()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const show = () => act(() => showFuelAlarm([{ kind: 'drink', ml: 0 }, { kind: 'eat', grams: 20 }]))

describe('FuelAlarm', () => {
  it('flashes with what to take for three seconds, nothing to press, and no ride moment is taken under it', () => {
    render(<FuelAlarm />)
    expect(screen.queryByTestId('fuel-alarm')).toBeNull()
    show()
    expect(screen.getByRole('alert').textContent).toContain('Eat about 20 g of carbs')
    expect(screen.getByTestId('fuel-flash').style.animation).toContain('1000ms')
    expect(screen.queryByRole('button')).toBeNull()
    expect(windowCovered()).toBe(true)
    act(() => vi.advanceTimersByTime(2999))
    expect(screen.queryByTestId('fuel-alarm')).not.toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByTestId('fuel-alarm')).toBeNull()
    expect(windowCovered()).toBe(false)
  })

  it('goes by itself, a second alarm starting the time again', () => {
    render(<FuelAlarm />)
    show()
    act(() => vi.advanceTimersByTime(ALARM_SHOW_MS - 1000))
    show()
    act(() => vi.advanceTimersByTime(ALARM_SHOW_MS - 1000))
    expect(screen.queryByTestId('fuel-alarm')).not.toBeNull()
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.queryByTestId('fuel-alarm')).toBeNull()
  })

  it('leaves Esc to the page', () => {
    const page = vi.fn()
    window.addEventListener('keydown', page)
    render(<FuelAlarm />)
    show()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(page).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', page)
  })

  it('shows without flashing under Reduce Motion', () => {
    reduceMotion(true)
    render(<FuelAlarm />)
    show()
    expect(screen.queryByTestId('fuel-alarm')).not.toBeNull()
    expect(screen.queryByTestId('fuel-flash')).toBeNull()
  })
})
