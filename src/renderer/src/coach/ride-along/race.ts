// The coach's race, shared by the ride-along and the Pixel Road.
//
// One race for the whole app, so folding the panel or switching ride views
// doesn't reset who's ahead. Advanced by whichever scene is on screen, and
// started over for every new ride.
import { RIDE_ALONG_START, coachPaceW, stepRideAlong, type RideAlongState } from '@core/coach'
import { liveStore } from '../../stores/live'
import { rideStore, riderSpeedKmh } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'

const race = { state: RIDE_ALONG_START, rideId: null as string | null, last: 0 }

/** The coach's lead on the ride-along road, m (negative: behind) as of the last step, for a friend watching (community/watch-host.ts). */
export const rideAlongGapM = (): number => (race.rideId === rideStore.getState().rideId ? race.state.gapM : 0)

/** Moves the race to `now` (a performance.now() reading) and hands back where it is. */
export function advanceRideAlong(now: number, ftpW: number): RideAlongState {
  const ride = rideStore.getState()
  if (ride.rideId !== race.rideId) {
    race.rideId = ride.rideId
    race.state = RIDE_ALONG_START
  }
  const dt = race.last === 0 ? 0 : (now - race.last) / 1000
  race.last = now
  const f = liveStore.getState()
  // waiting for the first pedal stroke holds still too
  const paused = ride.snapshot?.state === 'paused' || ride.snapshot?.state === 'waiting'
  // nobody is riding: hold still rather than let the coach ride off
  if (paused || (!ride.active && !(f.power3s ?? f.power))) return race.state
  const rider = { watts: f.power3s ?? f.power, kmh: riderSpeedKmh(ride.plan, f.speedKmh) }
  // where the rider wants the coach (Settings → Coach): at a pace of their own, or beside them
  const mode = settingsStore.getState().coach.onRoad
  const coachW = mode === 'target' ? coachPaceW(f.trainer.targetW, ftpW) : mode === 'average' ? (ride.metrics?.avgPower ?? null) : null
  if (coachW !== null && coachW > 0) {
    race.state = stepRideAlong(race.state, dt, rider, coachW)
    return race.state
  }
  // beside the rider: matching their speed, and any gap left from another pace closing over a few seconds
  const next = stepRideAlong(race.state, dt, rider, rider.watts ?? 0)
  const gapM = Math.abs(next.gapM) < 0.05 ? 0 : next.gapM * Math.exp(-dt / 2)
  race.state = { ...next, gapM }
  return race.state
}

/** Where the race is, without moving it. */
export function rideAlongState(): RideAlongState {
  return race.state
}
