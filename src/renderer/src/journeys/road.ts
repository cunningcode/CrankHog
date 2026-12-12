// Road on a free ride (December 2026, Ray's decision): on a journey the ride
// really rides, the trainer gets the road's grade under the dot, so the rider
// feels its climbs and descents (src/core/journeys/layer.ts). A free ride on a
// journey starts in Road; a rider who picks another mode keeps it, while the
// app runs, until they pick Road again (the other modes are remembered by the
// trainer controller, as before). ↑/↓ in Road drops only the ride under way to
// Slope: the next one starts as the rider last picked. Never offered on scenery
// or with no journey.
import { createStore, useStore } from 'zustand'
import type { JourneyPrefs } from '@shared/settings'
import type { JourneyChoice } from './choice'
import { defaultChoice } from './ride'

interface RoadChoice {
  /** The rider's last pick on a journey from the mode switch: Road (true), another mode (false), or none yet (null, which is Road). */
  road: boolean | null
  /** ↑/↓ took this ride (or the one about to start) off Road onto Slope; cleared when it ends. */
  dropped: boolean
}

export const freeRideRoadStore = createStore<RoadChoice>(() => ({ road: null, dropped: false }))

const riding = (s: RoadChoice) => s.road !== false && !s.dropped

/** A pick from the mode switch, kept for the rides after this one. */
export const chooseRoad = (road: boolean) => freeRideRoadStore.setState({ road, dropped: false })
/** ↑/↓ in Road: this ride goes on in Slope, and the next one starts as the rider last picked. */
export const dropRoadThisRide = () => freeRideRoadStore.setState({ dropped: true })
/** The ride ended (or never started): a drop to Slope doesn't carry over. */
export const endRoadDrop = () => {
  if (freeRideRoadStore.getState().dropped) freeRideRoadStore.setState({ dropped: false })
}
/** Whether a free ride on a journey rides in Road (asked by the free ride's plan every tick). */
export const wantsRoad = (): boolean => riding(freeRideRoadStore.getState())
export const useWantsRoad = (): boolean => useStore(freeRideRoadStore, riding)

/** Whether the next ride, not started yet, goes on a journey it really rides: Journeys on, and somewhere chosen. */
export function nextRideOnJourney(prefs: JourneyPrefs, choice: JourneyChoice | null): boolean {
  return prefs.enabled && (choice ?? defaultChoice(prefs)).kind !== 'none'
}
