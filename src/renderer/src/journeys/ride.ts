// A ride's journey, from start to save: which course and where on it (from
// the ride picker's choice or the Settings default), the layer the session
// applies, and afterwards the journey's new progress and the Strava text.
import type { JourneyCourse } from '@core/journeys/course'
import { JourneyLayer } from '@core/journeys/layer'
import { journeyRideText, nextDay, recordRide, type Journey } from '@core/journeys/progress'
import type { RidePlan } from '@core/ride/plan'
import type { AthleteSnapshot } from '@core/ride/types'
import type { JourneyPrefs } from '@shared/settings'
import { patchSettings, settingsStore } from '../stores/settings'
import { loadCourse, randomDrop } from './catalogue'
import { journeyChoiceStore, type JourneyChoice } from './choice'
import { getJourney, saveJourney, startJourney } from './repo'

export interface RideJourney {
  layer: JourneyLayer
  course: JourneyCourse
  /** The saved journey this ride moves (null for a drop). */
  journey: Journey | null
  /** Journeys off: dropped somewhere at random just for the view, and nothing kept (see prepareRideJourney). */
  scenery?: boolean
}

/** What the saved-ride card shows about the journey. */
export interface SavedJourney {
  name: string
  kind: JourneyCourse['kind']
  courseId: string
  journeyId: string | null
  rodeM: number
  progressM: number
  lengthM: number
  day: number | null
  passed: string[]
  /** This ride reached the end of a saved journey. */
  justFinished: boolean
  /** Not saved: a simulated ride never moves a journey. */
  simulated: boolean
}

/** Shorter than this, a ride didn't really go anywhere: no journey text, no progress. */
const MIN_RIDE_M = 100

let lastDrop: string | null = null

export function defaultChoice(prefs: JourneyPrefs): JourneyChoice {
  // Ray's order (December 2026): your journey if you have one going, else somewhere random; a route only when chosen
  if (prefs.mode === 'none') return { kind: 'none' }
  if (prefs.activeId) return { kind: 'continue', journeyId: prefs.activeId }
  return { kind: 'drop', courseId: null }
}

/**
 * The default as a picker shows it: a journey it doesn't offer (finished, deleted, or its road gone) is somewhere random,
 * which is where the ride would go (`resolve`). "Where to?" and the route card both show this, so they agree.
 */
export function shownDefault(prefs: JourneyPrefs, offered: readonly { id: string }[]): JourneyChoice {
  const d = defaultChoice(prefs)
  return d.kind === 'continue' && !offered.some((j) => j.id === d.journeyId) ? { kind: 'drop', courseId: null } : d
}

async function resolve(choice: JourneyChoice): Promise<{ course: JourneyCourse; journey: Journey | null; startM: number } | null> {
  switch (choice.kind) {
    case 'none':
      return null
    case 'drop': {
      const id = choice.courseId ?? randomDrop(Math.random, lastDrop).id
      lastDrop = id
      return { course: await loadCourse(id), journey: null, startM: 0 }
    }
    case 'continue': {
      const journey = await getJourney(choice.journeyId)
      // a journey that's gone or done: somewhere new instead
      if (!journey || journey.finishedAt !== null) return resolve({ kind: 'drop', courseId: null })
      // a journey whose road is gone (its route deleted): somewhere new, not a flat ride with no map
      const course = await loadCourse(journey.courseId).catch(() => null)
      if (!course) return resolve({ kind: 'drop', courseId: null })
      return { course, journey, startM: journey.progressM }
    }
    case 'start': {
      const course = await loadCourse(choice.courseId).catch(() => null)
      if (!course) return resolve({ kind: 'drop', courseId: null })
      const journey = await startJourney(course)
      await patchSettings({ journeys: { ...settingsStore.getState().journeys, activeId: journey.id } })
      return { course, journey, startM: 0 }
    }
  }
}

/**
 * The journey for a ride about to start, or null (a route ride, or "no journey"). With Journeys off a ride still goes
 * somewhere at random, for the view: nothing of it is kept (no journey moved, no position in the ride's file, no
 * journey text on Strava).
 */
export async function prepareRideJourney(o: { plan?: RidePlan; athlete: AthleteSnapshot }): Promise<RideJourney | null> {
  const prefs = settingsStore.getState().journeys
  const choice = journeyChoiceStore.getState().choice ?? defaultChoice(prefs)
  journeyChoiceStore.setState({ choice: null })
  // a route ride already has its road
  if (o.plan?.kind === 'route' || choice.kind === 'none') return null
  const scenery = !prefs.enabled
  try {
    const r = await resolve(scenery ? { kind: 'drop', courseId: null } : choice)
    if (!r) return null
    const t = settingsStore.getState().trainer
    const layer = new JourneyLayer({
      course: r.course,
      journeyId: r.journey?.id ?? null,
      startM: r.startM,
      terrain: prefs.terrain,
      rider: { riderKg: o.athlete.weightKg, bikeKg: t.bikeKg, cda: t.cda, crr: t.crr },
      gps: prefs.gps && !scenery,
      scenery,
    })
    return { layer, course: r.course, journey: r.journey, scenery }
  } catch {
    // a journey is a nice extra: never let it stop a ride from starting
    return null
  }
}

/** After the ride: the Strava title and description, and the journey moved on (real rides only). */
export async function finishRideJourney(rj: RideJourney, ride: { rideId: string; endedAt: number; simulated: boolean }): Promise<{ title: string; description: string; saved: SavedJourney } | null> {
  const fromM = rj.layer.opts.startM
  const rodeM = rj.layer.riddenM
  // just for the view: nothing to say about it, and nothing to save
  if (rj.scenery || rodeM < MIN_RIDE_M) return null
  const toM = Math.min(rj.course.lengthM, fromM + rodeM)
  const day = rj.journey ? nextDay(rj.journey) : null
  const passed = rj.layer.passedThisRide
  const text = journeyRideText({ course: rj.course, day, fromM, toM, passed })
  let journey = rj.journey
  let justFinished = false
  if (journey && !ride.simulated) {
    const before = journey.finishedAt
    journey = recordRide(journey, { rideId: ride.rideId, at: ride.endedAt, fromM, toM })
    justFinished = before === null && journey.finishedAt !== null
    await saveJourney(journey)
  }
  return {
    ...text,
    saved: {
      name: rj.course.name,
      kind: rj.course.kind,
      courseId: rj.course.id,
      journeyId: journey?.id ?? null,
      rodeM,
      progressM: journey && !ride.simulated ? journey.progressM : toM,
      lengthM: rj.course.lengthM,
      day,
      passed,
      justFinished,
      simulated: ride.simulated,
    },
  }
}
