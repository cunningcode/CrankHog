// Handlebar shifter buttons (Zwift Click) to the ride. With ERG off (Slope: a
// route, a journey's Road, a Slope step or free ride; or Level) + and − shift
// virtual gears (core/control/gears.ts). In ERG they go to whichever ride
// screen is up, through onShift, and do what its ↑ / ↓ keys do there. The
// phone remote's Shift buttons come the same way (a 'shift' RideCommand,
// through RideRunner), so a phone on the bars stands in for a Click.
import { clampGear, NEUTRAL_GEAR } from '@core/control/gears'
import { isShifterDriver, type ShifterPress } from '@core/devices/driver'
import type { ShiftDirection } from '@core/ble/codecs'
import { gearStore } from '../stores/gear'
import type { Runtime } from './composition'

const listeners = new Set<(direction: ShiftDirection) => void>()
const pressListeners = new Set<(press: ShifterPress) => void>()
const releaseListeners = new Set<(press: ShifterPress) => void>()

/** Calls `listener` with 'up' (harder) or 'down' (easier) for each shift press that isn't a gear change. */
export function onShift(listener: (direction: ShiftDirection) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Every button press, shifting or not (the Devices page's test line). */
export function onShifterPress(listener: (press: ShifterPress) => void): () => void {
  pressListeners.add(listener)
  return () => pressListeners.delete(listener)
}

/** Every button coming back up, from a shifter that says so (a hold: the mission's chord). */
export function onShifterRelease(listener: (press: ShifterPress) => void): () => void {
  releaseListeners.add(listener)
  return () => releaseListeners.delete(listener)
}

let captor: ((direction: ShiftDirection) => void) | null = null

/**
 * While a screen picks with the shifter (a live bout's moves: + to the next, − to pick), its presses go there and not to
 * the gears, so choosing a move never changes the rider's gear. The last to capture has them; the returned function lets go.
 */
export function captureShifter(fn: (direction: ShiftDirection) => void): () => void {
  captor = fn
  return () => {
    if (captor === fn) captor = null
  }
}

/** Moves the virtual gear one up or down and hands it to the trainer. */
export function shiftGear(rt: Pick<Runtime, 'controller'>, direction: ShiftDirection): number {
  const gear = clampGear(gearStore.getState().gear + (direction === 'up' ? 1 : -1))
  gearStore.setState({ gear, changedAt: Date.now() })
  rt.controller.updateSettings({ gear })
  return gear
}

/** Back to the bike's own gear, quietly (a ride starting). */
export function resetGear(controller: Runtime['controller']): void {
  gearStore.setState({ gear: NEUTRAL_GEAR, changedAt: 0 })
  controller.updateSettings({ gear: NEUTRAL_GEAR })
}

/** What a press does: a gear on Slope or Level, else the ride screen's ↑ / ↓. */
export function handlePress(rt: Pick<Runtime, 'controller'>, press: ShifterPress): void {
  for (const l of pressListeners) l(press)
  if (press.direction) shift(rt, press.direction)
}

/** A shift from anywhere (a shifter's button, the phone remote): a gear on Slope or Level, else the ride screen's ↑ / ↓. */
export function shift(rt: Pick<Runtime, 'controller'>, direction: ShiftDirection): void {
  // a screen picking with the shifter has it, from a Click or the phone alike (the Mac's test: the phone's Shift changed gear)
  if (captor) return captor(direction)
  // by what the ride wants, not what the trainer is sent: ERG sends a Level while paused or let go at low cadence, and
  // that's just when the rider wants ERG easier
  const mode = rt.controller.snapshot.desired.mode
  if (mode === 'idle') return
  if (mode === 'sim' || mode === 'resistance') shiftGear(rt, direction)
  else for (const l of listeners) l(direction)
}

export function startShifter(rt: Pick<Runtime, 'devices' | 'controller'>): () => void {
  rt.controller.updateSettings({ gear: gearStore.getState().gear })
  let offs: (() => void)[] = []
  const bind = () => {
    for (const off of offs) off()
    offs = rt.devices
      .drivers('shifter')
      .filter(isShifterDriver)
      .flatMap((d) => [
        d.onPress((p) => handlePress(rt, p)),
        d.onRelease?.((p) => {
          for (const l of releaseListeners) l(p)
        }) ?? (() => undefined),
      ])
  }
  const offEvents = rt.devices.onEvent((e) => {
    if (e.role === 'shifter' && (e.type === 'connected' || e.type === 'reconnected')) bind()
  })
  bind()
  return () => {
    offEvents()
    for (const off of offs) off()
  }
}
