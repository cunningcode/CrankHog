// FlatRoadLayer: virtual speed for a ride with no road of its own (a free
// ride, a workout or an FTP test without a journey). The rider's power moves
// them along a flat road with the same physics as routes and journeys
// (physics/bike.ts), so the speed and distance follow the watts. They don't
// depend on the gear, as a trainer's flywheel speed does in ERG, or on whether
// the trainer reports a speed at all. The speed goes into the ride's records,
// and so into its distance, FIT file and uploads, and onto the HUD.
//
// No power reading leaves the tick alone: a bike with only a speed sensor
// keeps its wheel speed. A route sets its own speed and passes through. Unlike
// a journey this road never freewheels past auto-pause, so a workout stopped
// for a bottle stops its clock after 3 s, as it always has.
//
// Given a flat course (Map on Strava on, a ride with no journey) the road has a place: the ride goes round that
// course's lap in CrankHogLandia (journeys/flat-courses.ts) as far as it has gone, so a Flat ride's FIT file has
// positions and Strava draws its map. Only the positions: no altitude or grade, and the trainer never hears of it.
import { DEFAULT_BIKE, stepSpeed, type BikeParams } from '../physics/bike'
import type { PlanLayer } from '../journeys/layer'
import { flatCourseAt, type FlatCourse } from '../journeys/flat-courses'
import type { PlanInput, PlanTick } from './plan'

/** The rider and bike: the athlete snapshot's weight, plus the bike mass, CdA and Crr from the trainer prefs. */
export type FlatRoadRider = Partial<Pick<BikeParams, 'riderKg' | 'bikeKg' | 'cda' | 'crr'>>

const positiveOr = (v: number | undefined, fallback: number) => (v !== undefined && Number.isFinite(v) && v > 0 ? v : fallback)

export class FlatRoadLayer implements PlanLayer {
  private readonly bike: BikeParams
  private lastMovingS = 0
  private speedMps = 0
  /** Ridden on this road, m: where the ride is on its flat course. */
  private distM = 0

  constructor(
    rider: FlatRoadRider = {},
    private readonly course: FlatCourse | null = null,
  ) {
    this.bike = {
      ...DEFAULT_BIKE,
      riderKg: positiveOr(rider.riderKg, DEFAULT_BIKE.riderKg),
      bikeKg: positiveOr(rider.bikeKg, DEFAULT_BIKE.bikeKg),
      cda: positiveOr(rider.cda, DEFAULT_BIKE.cda),
      crr: positiveOr(rider.crr, DEFAULT_BIKE.crr),
    }
  }

  tick(input: PlanInput, base: PlanTick): PlanTick {
    if (base.speed !== undefined) return base
    const t = input.movingS
    const dt = Number.isFinite(t) ? Math.max(0, t - this.lastMovingS) : 0
    if (dt > 0) this.lastMovingS = t
    if (input.power === null || !Number.isFinite(input.power)) {
      // the wheel's own speed moves the rider round the course
      const wheel = input.speed
      const rolls = wheel !== null && wheel !== undefined && Number.isFinite(wheel) && wheel > 0 ? wheel : 0
      if (dt > 0) this.distM += rolls * Math.min(dt, 2)
      return this.placed(base, rolls)
    }
    // 0 W rolls to a stop, as on the road; a long gap (a stall) shouldn't fling the rider forward
    if (dt > 0) {
      this.speedMps = stepSpeed(this.speedMps, Math.max(0, input.power), 0, Math.min(dt, 2), this.bike)
      this.distM += this.speedMps * Math.min(dt, 2)
    }
    return this.placed({ ...base, speed: this.speedMps }, this.speedMps)
  }

  private placed(tick: PlanTick, speedMps: number): PlanTick {
    if (this.distM > 0) tick = { ...tick, flatRoad: { distM: this.distM, speedMps } }
    if (!this.course) return tick
    const here = flatCourseAt(this.course, this.distM)
    return { ...tick, lat: here.lat, lon: here.lon }
  }
}
