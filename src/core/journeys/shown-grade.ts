// Which grade a ride on a journey shows. A journey never sets the trainer, so
// when the trainer is on a slope (a workout's road, an FTP test's climb, the
// rider's Slope mode) that slope is the one under the wheels, and the journey
// is only where the dot is: the screen says what the legs feel, never the
// mountain behind it. Off a slope (ERG, Level), the journey's own grade shows
// when the dot rides its climbs (real terrain), 0 on flat terrain, and none on
// scenery (Journeys off), whose road the ride doesn't ride at all.
import type { JourneyTick } from './types'

export interface ShownGrade {
  /** The grade to show, %, or null for none. */
  gradePct: number | null
  /** It is the journey's road, so its profile ahead (and the next kilometre) is the road the rider will ride. */
  road: boolean
}

/** `trainerGradePct` is the slope the trainer is told (the live frame's `rawGradePct`), null off a slope. */
export function shownGrade(tick: Pick<JourneyTick, 'gradePct' | 'terrain' | 'scenery' | 'routeRide'>, trainerGradePct: number | null): ShownGrade {
  // a route ride's road is the trainer's (or, under Level or ERG, still the one the rider rolls along): its true grade,
  // as the route ride shows it everywhere else
  if (tick.routeRide) return { gradePct: tick.gradePct, road: true }
  if (trainerGradePct !== null) return { gradePct: trainerGradePct, road: false }
  if (tick.scenery) return { gradePct: null, road: false }
  return { gradePct: tick.gradePct, road: tick.terrain === 'real' }
}
