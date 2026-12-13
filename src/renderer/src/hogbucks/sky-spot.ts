// Where the rider is on screen, as the view drawing them last saw it (the
// Pixel Road's frame loop, or the 3D layer projecting the rig): the sky's
// flying props aim there, a bottle lobbed from a cloud into their hand, coins
// into their pocket, a banana peel onto the road just ahead. Each view and the
// sky over it share one, through SkySpotContext.
import { createContext } from 'react'

export interface ScreenPoint {
  /** Viewport px (as getBoundingClientRect has them). */
  x: number
  y: number
}

export interface SpotNow {
  /** The rider's hands on the bars. */
  hands: ScreenPoint
  /** The road just ahead of the front wheel. */
  ahead: ScreenPoint
  /** The rider's head. */
  head: ScreenPoint
}

export interface SkySpot {
  set(spot: SpotNow): void
  /** The last spot set, or null when none has been set this second (the view isn't drawing). */
  get(): SpotNow | null
}

/** How long a spot is good for, ms: a view that stopped drawing (Reduce Motion draws once a second) leaves none. */
const FRESH_MS = 1_500

export function createSkySpot(now: () => number = () => performance.now()): SkySpot {
  let spot: SpotNow | null = null
  let at = -Infinity
  return {
    set(s) {
      spot = s
      at = now()
    },
    get() {
      return spot && now() - at < FRESH_MS ? spot : null
    },
  }
}

export const SkySpotContext = createContext<SkySpot | null>(null)
