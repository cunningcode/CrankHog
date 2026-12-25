// The KICKR CLIMB, for a rider who says they have one (Devices): on a ride with
// a road and "Follow the hills" on, it tilts with the road in ERG too
// (core/control/climb-follower.ts), and comes level when the ride ends. The
// tilt goes to the KICKR, which passes it on. Runs on the engine tick.
import { createStore, useStore } from 'zustand'
import { ClimbFollower } from '@core/control/climb-follower'
import { hasClimbTilt, type ClimbTilt, type ClimbTiltState } from '@core/devices/driver'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import type { Runtime } from './composition'

/** What's known of the KICKR's tilt control; null with no trainer that could have one. */
export const climbStore = createStore<{ tilt: ClimbTiltState | null }>(() => ({ tilt: null }))
export const useClimb = () => useStore(climbStore, (s) => s.tilt)

let current: ClimbTilt | null = null

/** Tilts it by hand, to see that it answers (Devices). Level again is 0. */
export const tryTilt = async (pct: number): Promise<boolean> => (await current?.setTilt(pct)) === 'ok'

export function startClimb(rt: Pick<Runtime, 'engine' | 'devices' | 'controller'>): () => void {
  const follower = new ClimbFollower()
  return rt.engine.onTick((now) => {
    const { climb } = settingsStore.getState()
    const driver = rt.devices.trainer()
    const tilt = climb.have && driver && hasClimbTilt(driver) ? driver.climbTilt : null
    if (tilt !== current) {
      current = tilt
      follower.forget()
      void tilt?.open()
    }
    if (climbStore.getState().tilt !== (tilt?.state ?? null)) climbStore.setState({ tilt: tilt?.state ?? null })
    if (!tilt || tilt.state.status !== 'ready') return
    const ride = rideStore.getState()
    const pct = follower.update({
      now,
      riding: ride.active,
      follow: climb.follow,
      mode: liveStore.getState().trainer.mode,
      gradePct: ride.plan?.grade ?? null,
      slope: rt.controller.currentSettings.slope,
    })
    if (pct !== null) void tilt.setTilt(pct).then((r) => r !== 'ok' && follower.forget())
  })
}
