import { afterEach, describe, expect, it } from 'vitest'
import { NEUTRAL_GEAR } from '@core/control/gears'
import { TrainerController } from '@core/control/trainer-controller'
import { gearStore } from '../stores/gear'
import { captureShifter, handlePress, onShift, resetGear, shift } from './shifter'

const press = (direction: 'up' | 'down' | null) => ({ button: direction === 'down' ? ('minus' as const) : ('plus' as const), direction, t: 0 })

function controllerIn(mode: 'sim' | 'resistance' | 'erg') {
  const controller = new TrainerController()
  controller.setDesired(mode === 'sim' ? { mode, gradePct: 3 } : mode === 'resistance' ? { mode, pct: 30 } : { mode, watts: 200 })
  controller.tick({ now: 1000, cadence: 90, power: 200, hr: null, paused: false })
  return controller
}

afterEach(() => gearStore.setState({ gear: NEUTRAL_GEAR, changedAt: 0 }))

describe('shifter presses', () => {
  it('shift gears with ERG off', () => {
    for (const mode of ['sim', 'resistance'] as const) {
      const controller = controllerIn(mode)
      const heard: string[] = []
      const off = onShift((d) => heard.push(d))
      handlePress({ controller }, press('up'))
      handlePress({ controller }, press('up'))
      handlePress({ controller }, press('down'))
      off()
      expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR + 1)
      expect(controller.currentSettings.gear).toBe(NEUTRAL_GEAR + 1)
      expect(heard).toEqual([])
      resetGear(controller)
      expect(controller.currentSettings.gear).toBe(NEUTRAL_GEAR)
    }
  })

  it('stay ERG’s ↑ / ↓ while ERG is paused or let go at low cadence', () => {
    const controller = new TrainerController()
    controller.setDesired({ mode: 'erg', watts: 200 })
    controller.tick({ now: 1000, cadence: 90, power: 200, hr: null, paused: false })
    controller.tick({ now: 2000, cadence: 90, power: 200, hr: null, paused: true })
    expect(controller.snapshot.effective.kind).toBe('resistance')
    const heard: string[] = []
    const off = onShift((d) => heard.push(d))
    handlePress({ controller }, press('down'))
    off()
    expect(heard).toEqual(['down'])
    expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR)
  })

  it('do nothing with no ride', () => {
    const controller = new TrainerController()
    const heard: string[] = []
    const off = onShift((d) => heard.push(d))
    handlePress({ controller }, press('up'))
    off()
    expect(heard).toEqual([])
    expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR)
  })

  it('are the ride screen’s ↑ / ↓ in ERG', () => {
    const controller = controllerIn('erg')
    const heard: string[] = []
    const off = onShift((d) => heard.push(d))
    handlePress({ controller }, press('up'))
    handlePress({ controller }, press('down'))
    handlePress({ controller }, press(null))
    off()
    expect(heard).toEqual(['up', 'down'])
    expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR)
  })

  it('take the phone remote’s shifts the same way as a Click’s', () => {
    const sim = controllerIn('sim')
    shift({ controller: sim }, 'up')
    shift({ controller: sim }, 'up')
    expect(sim.currentSettings.gear).toBe(NEUTRAL_GEAR + 2)
    resetGear(sim)
    const erg = controllerIn('erg')
    const heard: string[] = []
    const off = onShift((d) => heard.push(d))
    shift({ controller: erg }, 'down')
    shift({ controller: new TrainerController() }, 'up')
    off()
    expect(heard).toEqual(['down'])
    expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR)
  })

  it('go to a screen picking with them, from a Click and the phone remote alike, and leave the gear alone', () => {
    const controller = controllerIn('sim')
    const got: string[] = []
    const letGo = captureShifter((d) => got.push(d))
    handlePress({ controller }, press('up'))
    handlePress({ controller }, press(null))
    shift({ controller }, 'down')
    letGo()
    expect(got).toEqual(['up', 'down'])
    expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR)
    shift({ controller }, 'up')
    expect(gearStore.getState().gear).toBe(NEUTRAL_GEAR + 1)
  })
})
