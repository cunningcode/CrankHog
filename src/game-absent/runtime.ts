// What the app tells the game as things happen: it starts with the app, and hears of each ride and of cheers.
import type { AthleteSnapshot } from '@core/ride/types'
import type { RideRecord } from '@core/ride/recorder'

export interface FinishedRide {
  readonly rideId: string
  readonly startedAt: number
  readonly endedAt: number
  readonly simulated: boolean
  readonly athlete: AthleteSnapshot
  readonly records: readonly RideRecord[]
  readonly movingS: number
  readonly distanceM: number
  /** The flat course it went round, or null. */
  readonly flatCourse: string | null
}

/** Once, as the app starts. */
export const startGame = (): void => undefined

/** A ride began recording. */
export const gameRideStarted = (): void => undefined
/** It was saved. Waited for before the saved ride's card goes up; never throws. */
export const gameRideFinished = async (_ride: FinishedRide): Promise<void> => undefined
/** It was thrown away. */
export const gameRideThrown = (): void => undefined
/** It's over, saved or not. */
export const gameRideOver = (): void => undefined

/** The rider cheered a friend they're watching. */
export const gameCheered = (): void => undefined
