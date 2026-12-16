import 'fake-indexeddb/auto'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { IDLE_TICK } from '@core/ride/plan'
import { WorkoutPlan } from '@core/ride/workout-plan'
import { EIGHT_MIN_TEST } from '@core/workout/ftp-tests'
import { GUESS_MAX_HR, hrZoneNow, zoneBottoms } from '@core/metrics/hr-zones5'
import { liveStore } from '../../stores/live'
import { rideStore } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { Cockpit, IntervalCard, IntervalChip } from './ExpandedHud'

const effort = { label: '20-min test effort', elapsedS: 35, remainingS: 1165, avgW: 185, targetW: 211, projectedFtpW: 176 }

const SETTINGS = settingsStore.getState()

afterEach(() => {
  cleanup()
  rideStore.setState({ plan: null, workout: null, journeyCourse: null, active: false, snapshot: null })
  settingsStore.setState(SETTINGS)
})

describe('the full-window interval card', () => {
  it('shows the average so far and the projected FTP in an ERG-off test effort, not the pacing target', () => {
    act(() =>
      rideStore.setState({
        plan: { ...IDLE_TICK, segmentLabel: '20-min test effort', segmentRemainingS: 1165, segmentElapsedS: 35, targetW: 211, effort, road: { mode: 'sim', gradePct: 3 } },
      }),
    )
    render(<IntervalCard />)
    expect(screen.getByTestId('expanded-effort-avg').textContent).toBe('185W avg')
    expect(screen.getByTestId('expanded-effort-projected').textContent).toBe('Projected FTP 176 W')
    expect(screen.getByTestId('expanded-interval').textContent).not.toContain('211')
  })

  it('leaves off what’s next when compact, for a picture whose riders ride up near it', () => {
    act(() => rideStore.setState({ plan: { ...IDLE_TICK, segmentLabel: 'Threshold', segmentRemainingS: 60, segmentElapsedS: 0, targetW: 240, nextLabel: 'Recovery' } }))
    const { rerender } = render(<IntervalCard />)
    expect(screen.getByTestId('expanded-interval').textContent).toContain('Next: Recovery')
    rerender(<IntervalCard compact />)
    expect(screen.getByTestId('expanded-interval').textContent).not.toContain('Next')
    expect(screen.getByTestId('expanded-interval').textContent).toContain('240W')
  })

  it('shows an ERG step’s target', () => {
    act(() => rideStore.setState({ plan: { ...IDLE_TICK, segmentLabel: 'Threshold', segmentRemainingS: 60, segmentElapsedS: 0, targetW: 240 } }))
    render(<IntervalCard />)
    expect(screen.getByTestId('expanded-interval').textContent).toContain('240W')
    expect(screen.queryByTestId('expanded-effort-avg')).toBeNull()
  })
})

describe('the interval’s chip, for in the banner over the card', () => {
  it('has the time left, and on an ERG-off test effort the average so far and the projected FTP, which show nowhere else', () => {
    const workout = { plan: new WorkoutPlan(EIGHT_MIN_TEST, { ftpW: 250 }), rev: 0 }
    act(() =>
      rideStore.setState({ workout, plan: { ...IDLE_TICK, segmentLabel: '20-min test effort', segmentRemainingS: 1165, segmentElapsedS: 35, targetW: 211, effort, road: { mode: 'sim', gradePct: 3 } } }),
    )
    render(<IntervalChip />)
    const chip = screen.getByTestId('banner-interval')
    expect(chip.textContent).toContain('19:25')
    expect(chip.textContent).toContain('185 W avg')
    expect(chip.textContent).toContain('FTP 176 W')
  })

  it('says Paused, and is nothing on a ride with neither a workout nor a pause', () => {
    act(() => rideStore.setState({ workout: null, active: true, snapshot: { state: 'paused' } as never }))
    const { rerender } = render(<IntervalChip />)
    expect(screen.getByTestId('banner-interval').textContent).toBe('Paused')
    act(() => rideStore.setState({ snapshot: { state: 'riding' } as never }))
    rerender(<IntervalChip />)
    expect(screen.queryByTestId('banner-interval')).toBeNull()
  })
})

describe('the full-window cockpit’s heart rate', () => {
  it('wears its zone’s colour, Garmin’s, with the zone named under it, by the rider’s zones', async () => {
    settingsStore.setState({ hud: { ...SETTINGS.hud, cockpit: { ...SETTINGS.hud.cockpit, left: ['speed'], right: ['hr'] } } })
    act(() => liveStore.setState({ ...liveStore.getState(), hr: 150 }))
    render(<Cockpit idle={false} />)
    // nothing stored: the zones hang on the starting guess's max, 185 (Z4 from 148)
    expect(hrZoneNow(150, zoneBottoms(GUESS_MAX_HR))).toBe(3)
    await waitFor(() => expect(screen.getByTestId('cockpit-hr-value').getAttribute('style')).toContain('var(--color-z5)'))
    expect(screen.getByTestId('cockpit-hr').textContent).toContain('Z4 Threshold')
    act(() => liveStore.setState({ ...liveStore.getState(), hr: null }))
    expect(screen.getByTestId('cockpit-hr-value').textContent).toBe('—')
    expect(screen.getByTestId('cockpit-hr').textContent).not.toContain('Z4')
  })
})

describe('the full-window cockpit in a ride moment', () => {
  it('paints out the interval buttons beside the journey line, and cuts them off with nothing beside them', () => {
    // numbers that need nothing of a real journey's road
    settingsStore.setState({ hud: { ...SETTINGS.hud, cockpit: { ...SETTINGS.hud.cockpit, left: ['speed'], right: ['cadence'] } } })
    const workout = { plan: new WorkoutPlan(EIGHT_MIN_TEST, { ftpW: 250 }), rev: 0 }
    const journey = { progressM: 100, lengthM: 1000, positionM: 100, next: null, finished: false, reversed: false, gradePct: 0 }
    act(() => rideStore.setState({ workout, journeyCourse: { id: 'c', name: 'Course', start: 'Here', end: 'There' } as never, plan: { ...IDLE_TICK, journey } as never }))
    render(<Cockpit idle={false} />)
    expect(screen.getByTestId('expanded-track-buttons').dataset.snapHide).toBe('cover')
    expect(screen.getByTestId('expanded-workout').textContent).toContain('Course')
    cleanup()
    // a workout with no journey: nothing beside them, so the row comes off rather than leaving a blank band
    act(() => rideStore.setState({ journeyCourse: null, plan: IDLE_TICK }))
    render(<Cockpit idle={false} />)
    expect(screen.getByTestId('expanded-track-buttons').dataset.snapHide).toBe('trim')
  })
})
