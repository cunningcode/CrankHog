import { afterEach, describe, expect, it } from 'vitest'
import { stepHogRace } from '@core/mascot/race'
import { DEFAULT_OUTFIT, resolveLook } from '@core/wardrobe'
import { EMPTY_FRAME, type LiveRide } from '@shared/live'
import { liveStore } from '../../stores/live'
import { rideStore } from '../../stores/ride'
import { WARDROBE_ACCENT, wardrobeStore } from '../../wardrobe/store'
import { advanceHogRace, hogIsOut, hogRaceState } from './useHogRace'

const ROAD = wardrobeStore.getState().look
/** The rider in the rickshaw, with Sir Loin waving from its cab, or back on their road bike. */
const rickshaw = (on: boolean) => wardrobeStore.setState({ look: on ? resolveLook({ ...DEFAULT_OUTFIT, bike: 'bike.rickshaw' }, WARDROBE_ACCENT) : ROAD })

afterEach(() => {
  rickshaw(false)
  rideStore.setState({ active: false, rideId: null, snapshot: null, plan: null })
  liveStore.setState(EMPTY_FRAME, true)
})

const FTP = 250
const PUSHING = { watts: 400, kmh: 45 }

/** A ride under way, the rider well over FTP so the race moves every step. */
function pushing(rideId: string) {
  rideStore.setState({ active: true, rideId, plan: null, snapshot: { state: 'riding', distanceM: 0, movingS: 0 } as LiveRide })
  liveStore.setState({ ...EMPTY_FRAME, power: PUSHING.watts, power3s: PUSHING.watts, speedKmh: PUSHING.kmh }, true)
}

describe('Sir Loin’s race while he rides in the rickshaw', () => {
  it('says he’s out on the road only while the rickshaw isn’t worn', () => {
    expect(hogIsOut()).toBe(true)
    rickshaw(true)
    expect(hogIsOut()).toBe(false)
    rickshaw(false)
    expect(hogIsOut()).toBe(true)
  })

  it('holds where it was while he’s in the cab, and picks up from there as it comes off, with no catching up', () => {
    pushing('ride-rickshaw-race')
    advanceHogRace(1_000, FTP)
    const racing = advanceHogRace(1_400, FTP)
    expect(racing.gapM).not.toBe(0)

    rickshaw(true)
    expect(advanceHogRace(1_800, FTP)).toBe(racing)
    expect(advanceHogRace(2_200, FTP)).toBe(racing)
    expect(hogRaceState()).toBe(racing)

    // straight back: one step from where it held, as long as the last tick, not the time he was away
    rickshaw(false)
    const back = advanceHogRace(2_600, FTP)
    expect(back).toEqual(stepHogRace(racing, 0.4, PUSHING, FTP))
  })

  it('never starts while the rickshaw is on from the first pedal stroke', () => {
    rickshaw(true)
    pushing('ride-rickshaw-all-along')
    const start = advanceHogRace(1_000, FTP)
    for (let t = 1_400; t <= 5_000; t += 400) expect(advanceHogRace(t, FTP)).toBe(start)
    expect(start.gapM).toBe(0)
  })
})
