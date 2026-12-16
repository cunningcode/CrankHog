import { createStore, useStore } from 'zustand'
import { NEUTRAL_GEAR } from '@core/control/gears'

export interface GearState {
  gear: number
  /** When it last changed (Date.now()), so the gear chip shows for a moment; 0 never. */
  changedAt: number
}

export const gearStore = createStore<GearState>(() => ({ gear: NEUTRAL_GEAR, changedAt: 0 }))

export const useGear = <T,>(selector: (s: GearState) => T): T => useStore(gearStore, selector)
