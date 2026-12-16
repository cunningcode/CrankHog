import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { pixelLayout } from '@core/pixel-road'
import type { PlanTick } from '@core/ride/plan'
import { liveStore } from '../../stores/live'
import { rideStore } from '../../stores/ride'
import { PixelHud } from './PixelHud'

const athlete = { ftpW: 250, weightKg: 75 }

describe('the Pixel Road boxes', () => {
  afterEach(cleanup)

  it('show the ride’s real grade, whatever hill is drawn', () => {
    act(() => rideStore.setState({ plan: { grade: 2 } as PlanTick }))
    render(<PixelHud layout={pixelLayout(1000, 1)} place={{ biome: 'Mountains', weather: 'snow', sky: '#8fb4d8' }} athlete={athlete} />)
    expect(screen.getByTestId('pixel-hud-grade').textContent).toContain('2.0')
    expect(screen.getByTestId('pixel-place').textContent).toBe('Mountains · Snow')
  })

  it('colour the watts box by power zone and name the zone', () => {
    act(() => liveStore.setState({ ...liveStore.getState(), power3s: 240 }))
    render(<PixelHud layout={pixelLayout(1000, 1)} place={null} athlete={athlete} />)
    const box = screen.getByTestId('pixel-hud-power3s')
    expect(box.dataset.zone).toBe('Z4')
    expect(box.textContent).toContain('Z4')
    expect(box.getAttribute('style')).toContain('--color-z4')
    act(() => liveStore.setState({ ...liveStore.getState(), power3s: null }))
    expect(screen.getByTestId('pixel-hud-power3s').dataset.zone).toBeUndefined()
  })

  it('colour the heart rate by its zone, Garmin’s, and name the zone beside it', () => {
    const zoned = { ...athlete, hrZones: { maxHr: 199, bottoms: [102, 120, 140, 164, 180], source: 'garmin' as const } }
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 166 }))
    render(<PixelHud layout={pixelLayout(1000, 1)} place={null} athlete={zoned} />)
    const box = screen.getByTestId('pixel-hud-hr')
    expect(box.dataset.zone).toBe('Z4')
    expect(box.textContent).toContain('Z4')
    expect(screen.getByTestId('pixel-value-hr').getAttribute('style')).toContain('var(--color-z5)')
    // the box itself stays a plain panel: only the number and the zone's name take the colour
    expect(box.getAttribute('style')).not.toContain('--color-z')
    act(() => liveStore.setState({ ...liveStore.getState(), hr: null }))
    expect(screen.getByTestId('pixel-hud-hr').dataset.zone).toBeUndefined()
    expect(screen.getByTestId('pixel-value-hr').getAttribute('style')).toBeNull()
  })

  it('drop boxes from the end on a narrow panel, never wrapping', () => {
    render(<PixelHud layout={pixelLayout(360, 3)} place={{ biome: 'City', weather: 'rain', sky: '#5d6b7c' }} athlete={athlete} />)
    const hud = screen.getByTestId('pixel-hud')
    expect(hud.querySelectorAll('[data-testid^="pixel-hud-"]').length).toBeLessThan(5)
    expect(screen.getByTestId('pixel-hud-power3s')).toBeTruthy()
  })
})
