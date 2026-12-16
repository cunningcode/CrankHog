import { Profiler } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { liveStore } from '../stores/live'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { createWebShim } from '../platform/web-shim'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { DEFAULT_LAYOUT, PRESETS, WIDGET_BY_ID } from './catalog'
import { HudTile } from './HudGrid'

const athlete = { ftpW: 250, weightKg: 75 }

describe('HUD tiles', () => {
  it('re-render only when their own value changes, not on every 4 Hz frame', () => {
    let renders = 0
    render(
      <Profiler id="hr" onRender={() => renders++}>
        <HudTile def={WIDGET_BY_ID.get('hr')!} athlete={athlete} />
      </Profiler>,
    )
    const base = renders
    // 40 frames (10 s at 4 Hz) where only power and cadence move.
    act(() => {
      for (let i = 0; i < 40; i++) liveStore.setState({ ...liveStore.getState(), t: i * 250, power: 200 + i, power3s: 200 + i, cadence: 85 + (i % 5), hr: 140 })
    })
    const afterHrSet = renders
    act(() => {
      for (let i = 0; i < 40; i++) liveStore.setState({ ...liveStore.getState(), t: 10_000 + i * 250, power: 250 - i, hr: 140 })
      rideStore.setState({ saving: false })
    })
    expect(renders).toBe(afterHrSet) // nothing it shows changed
    expect(afterHrSet - base).toBe(1) // one render for 140 bpm arriving
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 152 }))
    expect(renders).toBe(afterHrSet + 1)
    expect(screen.getByTestId('hud-hr-value').textContent).toBe('152')
  })

  it('show a heart rate in its zone’s colour, Garmin’s, with the zone named under it', () => {
    cleanup()
    const zoned = { ...athlete, hrZones: { maxHr: 199, bottoms: [102, 120, 140, 164, 180], source: 'garmin' as const } }
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 166 }))
    render(<HudTile def={WIDGET_BY_ID.get('hr')!} athlete={zoned} />)
    // Garmin's Z4 is orange: power's Z5 token
    expect(screen.getByTestId('hud-hr-value').getAttribute('style')).toContain('var(--color-z5)')
    expect(screen.getByTestId('hud-hr-sub').textContent).toBe('Z4 Threshold')
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 185 }))
    expect(screen.getByTestId('hud-hr-value').getAttribute('style')).toContain('var(--color-z6)')
    expect(screen.getByTestId('hud-hr-sub').textContent).toBe('Z5 Maximum')
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 110 }))
    expect(screen.getByTestId('hud-hr-value').getAttribute('style')).toContain('var(--color-z1)')
    expect(screen.getByTestId('hud-hr-sub').textContent).toBe('Z1 Warm up')
    // no reading: a dash, no colour, no zone
    act(() => liveStore.setState({ ...liveStore.getState(), hr: null }))
    expect(screen.getByTestId('hud-hr-value').textContent).toBe('—')
    expect(screen.getByTestId('hud-hr-value').getAttribute('style')).toBeNull()
    expect(screen.queryByTestId('hud-hr-sub')).toBeNull()
    cleanup()
  })

  it('show the HR zone tile in the zone’s colour, and a heart rate with no zones known in ink', () => {
    const zoned = { ...athlete, hrZones: { maxHr: 199, bottoms: [102, 120, 140, 164, 180], source: 'garmin' as const } }
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 150 }))
    render(<HudTile def={WIDGET_BY_ID.get('hrZone')!} athlete={zoned} />)
    expect(screen.getByTestId('hud-hrZone-value').textContent).toBe('Z3 Aerobic')
    expect(screen.getByTestId('hud-hrZone-value').getAttribute('style')).toContain('var(--color-z3)')
    cleanup()
    render(<HudTile def={WIDGET_BY_ID.get('hr')!} athlete={athlete} />)
    expect(screen.getByTestId('hud-hr-value').textContent).toBe('150')
    expect(screen.getByTestId('hud-hr-value').getAttribute('style')).toBeNull()
    act(() => liveStore.setState({ ...liveStore.getState(), hr: null }))
    cleanup()
  })

  it('show missing values as an em dash, never 0', () => {
    act(() => liveStore.setState({ ...liveStore.getState(), cadence: null }))
    render(<HudTile def={WIDGET_BY_ID.get('cadence')!} athlete={athlete} />)
    expect(screen.getByTestId('hud-cadence-value').textContent).toBe('—')
  })

  it("show the trainer's slope as the grade on a journey, never the scenery's climb", () => {
    const journey = { gradePct: 6.3, terrain: 'real', scenery: true }
    const trainer = (rawGradePct: number | null) => ({ ...liveStore.getState(), trainer: { ...liveStore.getState().trainer, rawGradePct } })
    act(() => {
      rideStore.setState({ plan: { grade: null, journey } as never })
      liveStore.setState(trainer(-0.7))
    })
    render(<HudTile def={WIDGET_BY_ID.get('grade')!} athlete={athlete} />)
    expect(screen.getByTestId('hud-grade-value').textContent).toBe('-0.7')
    // ERG on scenery: no grade at all
    act(() => liveStore.setState(trainer(null)))
    expect(screen.getByTestId('hud-grade-value').textContent).toBe('—')
    // ERG on the journey's real terrain: its grade, which the ride rides
    act(() => rideStore.setState({ plan: { grade: 6.3, journey: { ...journey, scenery: false } } as never }))
    expect(screen.getByTestId('hud-grade-value').textContent).toBe('6.3')
    act(() => rideStore.setState({ plan: null }))
  })

  it('derive W/kg and % FTP from the athlete snapshot', () => {
    act(() => liveStore.setState({ ...liveStore.getState(), power3s: 300 }))
    render(
      <>
        <HudTile def={WIDGET_BY_ID.get('wkg')!} athlete={athlete} />
        <HudTile def={WIDGET_BY_ID.get('pctFtp')!} athlete={athlete} />
      </>,
    )
    expect(screen.getByTestId('hud-wkg-value').textContent).toBe('4.00')
    expect(screen.getByTestId('hud-pctFtp-value').textContent).toBe('120')
  })

  it('show calories with the kJ they come from, and nothing before there is power to count', () => {
    act(() => rideStore.setState({ snapshot: { kj: 0 } as never, metrics: { avgPower: null } as never }))
    render(<HudTile def={WIDGET_BY_ID.get('kcal')!} athlete={athlete} />)
    expect(screen.getByTestId('hud-kcal-value').textContent).toBe('—')
    expect(screen.getByTestId('hud-kcal').textContent).toContain('Estimate')
    act(() => rideStore.setState({ snapshot: { kj: 812 } as never, metrics: { avgPower: 205 } as never }))
    expect(screen.getByTestId('hud-kcal-value').textContent).toBe('812')
    expect(screen.getByTestId('hud-kcal').textContent).toContain('812kcal812\u00a0kJ · estimate')
    act(() => rideStore.setState({ snapshot: null, metrics: null }))
  })

  it('put calories on the ride screen by default, and never leave a default without them', () => {
    for (const tiles of [DEFAULT_LAYOUT.free, DEFAULT_LAYOUT.workout, DEFAULT_LAYOUT.route]) {
      expect(tiles).toContain('kcal')
      expect(tiles).toHaveLength(8) // one row of the widest grid
    }
    for (const p of PRESETS) for (const id of p.tiles) expect(WIDGET_BY_ID.has(id), id).toBe(true)
  })

  it('flip speed between km/h and mph from the unit label', async () => {
    localStorage.clear()
    window.crankhog = createWebShim()
    // A metric rider: the default is imperial now, so say so through the shim
    // as well as the store, or the patch below merges onto imperial.
    await window.crankhog.invoke('settings.patch', { units: 'metric', speedUnit: 'kmh' })
    settingsStore.setState({ ...DEFAULT_SETTINGS, units: 'metric', speedUnit: 'kmh' }, true)
    act(() => liveStore.setState({ ...liveStore.getState(), speedKmh: 32.4 }))
    render(<HudTile def={WIDGET_BY_ID.get('speed')!} athlete={athlete} />)
    expect(screen.getByTestId('hud-speed-value').textContent).toBe('32.4')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Switch speed units' }))
      await new Promise<void>((r) => setTimeout(r, 0))
    })
    expect(settingsStore.getState().speedUnit).toBe('mph')
    expect(settingsStore.getState().units).toBe('metric') // distance stays put
    expect(screen.getByTestId('hud-speed-unit').textContent).toBe('mph')
    expect(screen.getByTestId('hud-speed-value').textContent).toBe('20.1')
  })
})
