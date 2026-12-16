import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { createWebShim } from '../../platform/web-shim'
import { settingsStore } from '../../stores/settings'
import { JourneysSection } from './JourneysSection'

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))
const options = () => Array.from(screen.getByTestId<HTMLSelectElement>('journey-mode').options).map((o) => o.text)

beforeEach(() => {
  localStorage.clear()
  window.crankhog = createWebShim()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})
afterEach(cleanup)

describe('JourneysSection', () => {
  it('starts on, carrying on a journey or else dropping a ride nobody chose somewhere famous', () => {
    expect(settingsStore.getState().journeys).toMatchObject({ enabled: true, mode: 'drop' })
    render(<JourneysSection />)
    expect(screen.getByTestId<HTMLSelectElement>('journey-mode').value).toBe('drop')
    expect(options()).toEqual(['Carry on my journey, else somewhere famous', 'No journey'])
  })

  it('lets a rider with Journeys off keep every ride map-free, and back', async () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, enabled: false } }, true)
    render(<JourneysSection />)
    const mode = screen.getByTestId<HTMLSelectElement>('journey-mode')
    expect(mode.disabled).toBe(false)
    expect(options()).toEqual(['Somewhere random, for the view', 'No map'])
    expect(mode.value).toBe('drop')
    fireEvent.change(mode, { target: { value: 'none' } })
    await flush()
    expect(settingsStore.getState().journeys.mode).toBe('none')
    fireEvent.change(mode, { target: { value: 'drop' } })
    await flush()
    expect(settingsStore.getState().journeys.mode).toBe('drop')
  })

  it('shows an older build’s “carry on” as the one journey-first choice', async () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, enabled: true, mode: 'continue' } }, true)
    render(<JourneysSection />)
    expect(options()).toEqual(['Carry on my journey, else somewhere famous', 'No journey'])
    expect(screen.getByTestId<HTMLSelectElement>('journey-mode').value).toBe('drop')
  })
})
