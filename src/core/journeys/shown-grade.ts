// Which grade a ride on a journey shows: what the legs feel, never a mountain
// they don't. In Road the trainer is given the journey's grade under the dot
// (JourneyTick.trainerOnRoad), so that grade shows, and its profile ahead is
// the road the rider will ride. Otherwise a journey doesn't set the trainer, so
// when the trainer is on a slope of its own (a workout's road, an FTP test's
// climb, the rider's Slope mode) that slope is the one under the wheels, and
// the journey is only where the dot is. Off a slope (ERG, Level), the
// journey's own grade shows when the dot rides its climbs (real terrain), 0 on
// flat terrain, and none on scenery (Journeys off), whose road the ride
// doesn't ride at all. A route ride's own place in these views (routeRide) is
// always its road's grade: that road is the trainer's.
import type { JourneyTick } from './types'

export interface ShownGrade {
  /** The grade to show, %, or null for none. */
  gradePct: number | null
  /** It is the journey's road, so its profile ahead (and the next kilometre) is the road the rider will ride. */
  road: boolean
}

/** `trainerGradePct` is the slope the trainer is told (the live frame's `rawGradePct`), null off a slope. */
export function shownGrade(tick: Pick<JourneyTick, 'gradePct' | 'terrain' | 'scenery' | 'routeRide' | 'trainerOnRoad'>, trainerGradePct: number | null): ShownGrade {
  // a route ride's road is the trainer's (or, under Level or ERG, still the one the rider rolls along): its true grade,
  // as the route ride shows it everywhere else
  if (tick.routeRide) return { gradePct: tick.gradePct, road: true }
  // Road: the trainer is given this road's grade, so it's the one under the wheels
  if (tick.trainerOnRoad && !tick.scenery) return { gradePct: tick.gradePct, road: tick.terrain === 'real' }
  if (trainerGradePct !== null) return { gradePct: trainerGradePct, road: false }
  if (tick.scenery) return { gradePct: null, road: false }
  return { gradePct: tick.gradePct, road: tick.terrain === 'real' }
}
