// JourneyLayer: a free ride or workout, somewhere. The ride session applies
// it on top of the ride's own plan, which keeps its say over the trainer (so a
// workout is still a WorkoutPlan everywhere that matters), and it moves a dot
// along the journey's road at the speed the rider's power would give them there
// (the same physics as route rides). The dot's position goes into the FIT file
// as GPS, and its speed into the ride's speed and distance, so the activity's
// numbers match its map.
//
// Road (December 2026, Ray's decision): where the plan says the trainer may
// ride the journey's road (`PlanTick.followsRoad`: a free ride in Road mode, a
// workout's ERG-off step), the layer gives it the road's grade under the dot,
// `{ mode: 'sim' }`, so the rider feels the climbs and descents through their
// Trainer feel scaling, as on a route. Anywhere else a journey never sets the
// trainer: ERG holds its watts, and Level or the rider's own Slope stay as set.
//
// Zero watts is freewheeling: the dot rolls on (faster down a descent). In
// Road on real terrain, where the rider rides the real course (Ray's call),
// that's a coast, not a stop: auto-pause waits until the dot has nearly
// stopped (`freewheels`, `rollsOn`), with no limit for now. In any other mode
// (ERG, Level, Slope, a drop from Road) a stop is a stop, as on a flat ride. A
// pause stands still. A bike that has given no power reading this ride but a wheel speed (a
// classic trainer's speed sensor) rides at its wheel speed, which the ride
// keeps. Once a power reading has come, a missing one is coasting (pedals that
// sleep when the cranks stop), so a trainer's flywheel spinning down never
// slows the dot on a descent; only after a minute without one does a wheel
// still turning say the meter is gone, and the dot rides on the wheel again.
//
// Scenery (Journeys off, a road just to look at) records exactly what a flat
// road would (FlatRoadLayer: the same speed, wheel speed passed through, no
// freewheeling past auto-pause), never sets the trainer, and the dot only
// follows that distance.
import { DEFAULT_BIKE, stepSpeed, type BikeParams } from '../physics/bike'
import { FlatRoadLayer } from '../ride/flat-road'
import type { ErgOffDesired, PlanInput, PlanTick } from '../ride/plan'
import { sampleAt } from '../routes/lookup'
import type { JourneyCourse } from './course'
import type { JourneyTick, MilestoneEvent } from './types'

export interface JourneyRider {
  riderKg?: number
  bikeKg?: number
  cda?: number
  crr?: number
}

export interface JourneyLayerOptions {
  course: JourneyCourse
  /** Saved journey being continued, or null for a one-off. */
  journeyId: string | null
  /** Where on the course this ride starts, m. */
  startM: number
  /** Real terrain slows you on the climbs; flat is watts to distance only. */
  terrain: 'real' | 'flat'
  rider: JourneyRider
  /** Write the position into the ride (and so its FIT file). */
  gps: boolean
  /**
   * Just for the view (Journeys off: the rider is dropped somewhere at random to look at). The ride is recorded as on
   * a flat road with no journey (FlatRoadLayer), and nothing of where goes into it: no position, altitude or grade.
   * The dot follows the ride's distance along the road.
   */
  scenery?: boolean
}

/** Moving time standing still this long (a pause) means the dot has stopped. */
const STOPPED_AFTER_MS = 1500
/** After a power reading, none for this long and a wheel still turning means the meter is gone, not a coast. */
const POWER_GONE_MS = 60_000
/** A wheel turning at least this fast (about 7 km/h) after that minute is being pedalled. */
const WHEEL_TURNING_MPS = 2

const positiveOr = (v: number | undefined, fallback: number) => (v !== undefined && Number.isFinite(v) && v > 0 ? v : fallback)

/** Position on an out-and-back of a course: past the end, ride back; past the start again, turn again. */
export function foldPosition(distM: number, lengthM: number): { positionM: number; reversed: boolean } {
  if (lengthM <= 0) return { positionM: 0, reversed: false }
  if (distM <= lengthM) return { positionM: Math.max(0, distM), reversed: false }
  const over = distM - lengthM
  const lap = Math.floor(over / lengthM)
  const into = over - lap * lengthM
  return lap % 2 === 0 ? { positionM: lengthM - into, reversed: true } : { positionM: into, reversed: false }
}

/** What the ride session needs from a journey: its say on top of the plan's tick. */
export interface PlanLayer {
  tick(input: PlanInput, base: PlanTick): PlanTick
}

export class JourneyLayer implements PlanLayer {
  private readonly bike: BikeParams
  private lastMovingS = 0
  private lastAdvanceAt = 0
  private rideM = 0
  private speedMps = 0
  /** When the last power reading came (null: none this ride, a bike that rides on its wheel). */
  private lastPowerAt: number | null = null
  private passed: number
  private readonly passedNames: string[] = []
  private readonly startedFinished: boolean
  /** Scenery: what the ride records is a flat road's. */
  private readonly flat: FlatRoadLayer | null

  constructor(readonly opts: JourneyLayerOptions) {
    const r = opts.rider
    this.bike = {
      ...DEFAULT_BIKE,
      riderKg: positiveOr(r.riderKg, DEFAULT_BIKE.riderKg),
      bikeKg: positiveOr(r.bikeKg, DEFAULT_BIKE.bikeKg),
      cda: positiveOr(r.cda, DEFAULT_BIKE.cda),
      crr: positiveOr(r.crr, DEFAULT_BIKE.crr),
    }
    this.flat = opts.scenery ? new FlatRoadLayer(r) : null
    // milestones behind the start were celebrated on an earlier ride
    this.passed = opts.course.milestones.filter((m) => m.atM <= opts.startM).length
    this.startedFinished = opts.startM >= opts.course.lengthM
  }

  get course(): JourneyCourse {
    return this.opts.course
  }

  /** Ridden this ride, m. */
  get riddenM(): number {
    return this.rideM
  }

  /** The milestones passed so far this ride, in order. */
  get passedThisRide(): string[] {
    return this.passedNames.slice()
  }

  tick(input: PlanInput, base: PlanTick): PlanTick {
    const { course, terrain } = this.opts
    const t = input.movingS
    const dt = Number.isFinite(t) ? Math.max(0, t - this.lastMovingS) : 0
    const power = input.power !== null && Number.isFinite(input.power) ? Math.max(0, input.power) : null
    const wheel = input.speed !== undefined && input.speed !== null && Number.isFinite(input.speed) ? Math.max(0, input.speed) : null
    // scenery: the ride's record is a flat road's, worked out whatever the dot does
    const flat = this.flat?.tick(input, base) ?? null
    if (power !== null) this.lastPowerAt = input.now
    // a bike with no power reading but a wheel speed rides at that speed, which the ride keeps; one that has had power
    // and lost it (pedals that sleep when the cranks stop) is coasting, whatever the trainer's flywheel says, until a
    // minute on with the wheel still turning says the meter is gone
    const powerGone = this.lastPowerAt === null || (input.now - this.lastPowerAt >= POWER_GONE_MS && wheel !== null && wheel >= WHEEL_TURNING_MPS)
    const onWheel = !flat && power === null && wheel !== null && powerGone
    if (dt > 0) {
      this.lastMovingS = t
      this.lastAdvanceAt = input.now
      if (flat) {
        // the speed the ride records (the flat road's, or the wheel's without power); none at all is standing still
        this.speedMps = flat.speed ?? wheel ?? 0
      } else if (onWheel) {
        this.speedMps = wheel
      } else {
        const before = foldPosition(this.opts.startM + this.rideM, course.lengthM)
        const grade = terrain === 'flat' ? 0 : sampleAt(course.route.profile, before.positionM).gradePct * (before.reversed ? -1 : 1)
        // zero watts (or no reading at all) is freewheeling: on the flat you roll to a stop, downhill you
        // pick up speed, uphill you stop, just as on the road. stepSpeed is stable for any dt,
        // but a long gap (a stall) shouldn't fling the rider forward
        this.speedMps = stepSpeed(this.speedMps, power ?? 0, grade, Math.min(dt, 2), this.bike)
      }
      this.rideM += this.speedMps * dt
    } else if (input.now - this.lastAdvanceAt > STOPPED_AFTER_MS) {
      // moving time has stopped (paused): the dot is standing still
      this.speedMps = 0
    }

    const { positionM, reversed } = foldPosition(this.opts.startM + this.rideM, course.lengthM)
    const here = sampleAt(course.route.profile, positionM)
    const gradePct = terrain === 'flat' ? 0 : Math.round(here.gradePct * (reversed ? -1 : 1) * 100) / 100
    // Road: the trainer gets the grade under the dot (scenery is only to look at, and never does)
    const onRoad = !this.flat && base.followsRoad === true
    const progressM = Math.min(course.lengthM, this.opts.startM + this.rideM)
    const finished = this.startedFinished || progressM >= course.lengthM

    // one milestone per tick at most; a fast tick past two catches the second on the next
    let milestone: MilestoneEvent | null = null
    const nextMs = course.milestones[this.passed]
    if (nextMs && progressM >= nextMs.atM) {
      this.passed++
      if (nextMs.kind !== 'halfway') this.passedNames.push(nextMs.name)
      milestone = {
        name: nextMs.name,
        kind: nextMs.kind,
        atM: nextMs.atM,
        journeyName: course.name,
        kmDone: Math.round(nextMs.atM / 1000),
        kmLeft: Math.max(0, Math.round((course.lengthM - nextMs.atM) / 1000)),
      }
    }
    const upcoming = course.milestones[this.passed]
    const journey: JourneyTick = {
      courseId: course.id,
      journeyId: this.opts.journeyId,
      name: course.name,
      kind: course.kind,
      lengthM: course.lengthM,
      startM: this.opts.startM,
      rideM: this.rideM,
      positionM,
      progressM,
      reversed,
      lat: here.lat,
      lon: here.lon,
      ele: Math.round(here.ele * 10) / 10,
      gradePct,
      terrain,
      scenery: this.flat !== null,
      trainerOnRoad: onRoad,
      speedMps: this.speedMps,
      finished,
      next: upcoming && !reversed ? { name: upcoming.name, kind: upcoming.kind, inM: Math.max(0, upcoming.atM - progressM) } : null,
    }

    const cue = base.cue ?? (milestone ? milestoneCue(milestone) : null)
    // just for the view: the ride is the flat road's, with nothing of where in it
    if (flat) return { ...flat, cue, journey, milestone }
    const road: ErgOffDesired = { mode: 'sim', gradePct }
    return {
      ...base,
      // the rider rides the road: the trainer feels its grade (a workout's ERG-off step shows it as its road)
      ...(onRoad ? { desired: road, ...(base.road ? { road } : {}) } : {}),
      // the virtual road sets speed and distance, so the activity's numbers match its map
      // (on a wheel speed, the ride keeps the wheel's own)
      ...(onWheel ? {} : { speed: this.speedMps }),
      // a coast rolls on past auto-pause only while the trainer rides the real course's grade
      freewheels: onRoad && terrain === 'real',
      ...(base.altitude === undefined || base.altitude === null ? { altitude: journey.ele } : {}),
      ...(base.grade === undefined || base.grade === null ? { grade: gradePct } : {}),
      ...(this.opts.gps ? { lat: here.lat, lon: here.lon } : {}),
      cue,
      journey,
      milestone,
    }
  }
}

export function milestoneCue(m: MilestoneEvent): string {
  switch (m.kind) {
    case 'finish':
      return `${m.name}: you made it. ${m.kmDone} km of ${m.journeyName}.`
    case 'halfway':
      return `Halfway: ${m.kmDone} km done, ${m.kmLeft} to go.`
    case 'border':
      return `Welcome to ${m.name} · ${m.kmDone} km in.`
    case 'summit':
      return `Top of ${m.name} · ${m.kmDone} km in.`
    default:
      return `${m.name} · ${m.kmDone} km in, ${m.kmLeft} to go.`
  }
}
