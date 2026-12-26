import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { liveStore } from '../../stores/live'
import { rideStore } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { advanceRideAlong, rideAlongGapM } from './race'

const live = liveStore.getState()
const ride = rideStore.getState()
const settings = settingsStore.getState()

describe('the coach’s race', () => {
  beforeEach(() => {
    settingsStore.setState({ ...settings, coach: { ...settings.coach, onRoad: 'target' } })
    liveStore.setState({ ...live, power3s: 160, power: 160, speedKmh: 30, trainer: { ...live.trainer, targetW: 220 } })
  })
  afterEach(() => {
    liveStore.setState(live, true)
    rideStore.setState(ride, true)
    settingsStore.setState(settings, true)
  })

  /** Ten seconds of a new ride at 60 frames a second, with the half-second clock running beside the frames. */
  const tenSeconds = (rideId: string, everyFrame: boolean): number[] => {
    rideStore.setState({ ...ride, rideId, active: true })
    const from = 1_000_000 * rideId.length
    advanceRideAlong(from, 200)
    const gaps = [rideAlongGapM()]
    for (let i = 1; i <= 600; i++) {
      const now = from + (i * 1000) / 60
      if (everyFrame || i % 30 === 0) advanceRideAlong(now, 200)
      if (everyFrame && i % 30 === 0) advanceRideAlong(now, 200)
      gaps.push(rideAlongGapM())
    }
    return gaps
  }

  it('moves the coach a little every frame when a view steps it, and never counts the clock beside it twice', () => {
    const frames = tenSeconds('frames', true)
    const clock = tenSeconds('clock-only', false)
    const hop = (g: number[]) => Math.max(...g.slice(1).map((v, i) => Math.abs(v - g[i]!)))
    const gained = (g: number[]) => g.at(-1)! - g[0]!
    expect(gained(frames)).toBeGreaterThan(1)
    expect(gained(frames)).toBeCloseTo(gained(clock), 3)
    // read off the clock alone they'd stand still for 29 frames and hop on the 30th, which is what 3D used to draw
    expect(hop(clock)).toBeGreaterThan(20 * hop(frames))
  })
})
