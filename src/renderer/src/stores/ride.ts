import { createStore, useStore } from 'zustand'
import type { Emote } from '@core/avatar/animate'
import type { FtpUpdateDecision } from '@core/ride/ftp-update'
import type { JourneyCourse } from '@core/journeys/course'
import { routeViewTick } from '@core/journeys/route-view'
import { flatViewTick, madeUpRouteTick } from '@core/journeys/view-course'
import type { JourneyTick } from '@core/journeys/types'
import { isRouteTick } from '@core/ride/route-plan'
import type { PlanTick, RescueOffer } from '@core/ride/plan'
import type { RideSession } from '@core/ride/session'
import type { RideKind } from '@core/ride/types'
import type { WorkoutPlan } from '@core/ride/workout-plan'
import type { FtpTestResult } from '@core/workout/ftp-tests'
import type { FtpTestProtocol } from '@core/workout/model'
import type { SaveResult, PendingRecovery } from '../db/rides-repo'
import type { FuelingReminder } from '@core/ride/fueling'
import type { LiveRide } from '@shared/live'

/** How long a workout cue holds the cue banner, ms (CueBanner; a friend's dare waits for it). */
export const CUE_SHOW_MS = 10_000

export interface Toast {
  id: number
  tone: 'pr' | 'fuel' | 'info' | 'wave' | 'hogbucks'
  title: string
  body?: string
  at: number
  /** A way to what it's about (a bout taken: Open), going to this path with this search. */
  action?: { label: string; to: string; search?: Record<string, string> }
  /** Held up this long rather than the usual few seconds (a bout taken: as long as its first turn can be made). */
  holdMs?: number
  /** A friend's wave: who, to wave back, and their avatar (core/avatar/card.ts) to wave on the toast. */
  wave?: {
    from: string
    avatar: unknown
    back: boolean
    /** Their wave style from the shop (core/hogbucks/flair.ts), or null for the plain wave. */
    style?: Emote | null
    /** Their name, for the title in gold when their gold name was running as the wave came. */
    name?: string
    gold?: boolean
  }
}

export interface FtpTestOutcome {
  rideId: string
  testName: string
  protocol: FtpTestProtocol
  simulated: boolean
  result: FtpTestResult
  decision: FtpUpdateDecision
  previousFtpW: number | null
  /** Set once the new FTP is saved (auto or by the rider): the history row, for undo. */
  savedEntryId: number | null
}

interface RideStoreState {
  /** A ride is recording (riding or paused). */
  active: boolean
  rideId: string | null
  snapshot: LiveRide | null
  metrics: ReturnType<RideSession['liveMetrics']> | null
  lastSaved: SaveResult | null
  saving: boolean
  error: string | null
  recoveries: PendingRecovery[]
  cue: { text: string; at: number } | null
  /** The ride's latest plan tick, as the screen shows it (updated at the engine rate while a ride runs). */
  plan: PlanTick | null
  /** The workout being ridden, with its timeline revision (bumped by extend/rescue). */
  workout: { plan: WorkoutPlan; rev: number } | null
  /**
   * The road the map and 3D views show: the ride's journey, or on a route ride of a real road, that route
   * (routeViewCourse). Where the rider is on it: `courseTickOf`.
   */
  journeyCourse: JourneyCourse | null
  /**
   * On a ride with no road on any map (a Flat ride, a demo route, a shared track), the road the 3D view draws for it
   * (view-course.ts); null when `journeyCourse` has one. Only the 3D view reads it, through `viewCourseOf`: to the rest of
   * the app such a ride has no course.
   */
  viewCourse: JourneyCourse | null
  /** What kind of ride is recording, and the flat course (its id) a ride with no road goes round, or null. */
  kind: RideKind | null
  flatCourse: string | null
  /** Recorded power per second of workout timeline (for the chart overlay). */
  actual: (number | null)[] | null
  /** Recorded heart rate per second of workout timeline, beside `actual` (the chart's heart-rate line). */
  actualHr: (number | null)[] | null
  rescue: (RescueOffer & { at: number }) | null
  planFinished: boolean
  ftpTest: FtpTestOutcome | null
  toasts: Toast[]
  /** The flashing eat and drink alarm on screen (FuelAlarm.tsx), or null; `at` tells one from the next. */
  fuelAlarm: { reminders: readonly FuelingReminder[]; at: number } | null
  /** The hidden mission this ride is (Operation Hoarfrost plays its footage over the ride screen), or null. */
  mission: 'hoarfrost' | null
}

export const rideStore = createStore<RideStoreState>(() => ({
  active: false,
  rideId: null,
  snapshot: null,
  metrics: null,
  lastSaved: null,
  saving: false,
  error: null,
  recoveries: [],
  cue: null,
  plan: null,
  workout: null,
  journeyCourse: null,
  viewCourse: null,
  kind: null,
  flatCourse: null,
  actual: null,
  actualHr: null,
  rescue: null,
  planFinished: false,
  ftpTest: null,
  toasts: [],
  fuelAlarm: null,
  mission: null,
}))

/**
 * The rider's speed, km/h, wherever the app shows or uses it (the HUD, the fan,
 * the races): the ride's virtual speed, the same one its records and FIT file
 * get, else the trainer's or wheel's own.
 */
export function riderSpeedKmh(plan: PlanTick | null, frameKmh: number | null): number | null {
  return plan?.speed != null ? plan.speed * 3.6 : frameKmh
}

let toastSeq = 0
/** Shows a toast (the newest three stay on screen, each for ~8 s). */
export function pushToast(t: Omit<Toast, 'id' | 'at'>): void {
  rideStore.setState((s) => ({ toasts: [...s.toasts, { ...t, id: ++toastSeq, at: Date.now() }].slice(-3) }))
}
export function dismissToast(id: number): void {
  rideStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

/** Flashes the window for these reminders, in place of any alarm still up. */
export function showFuelAlarm(reminders: readonly FuelingReminder[]): void {
  rideStore.setState({ fuelAlarm: { reminders, at: Date.now() } })
}
export function dismissFuelAlarm(): void {
  if (rideStore.getState().fuelAlarm) rideStore.setState({ fuelAlarm: null })
}

const routeTicks = new WeakMap<PlanTick, JourneyTick>()

/**
 * Where the rider is on `journeyCourse`, for the map and 3D views: the journey's tick, or on a route ride the route's
 * own position read as one (routeViewTick; nothing else moves). The same object for the same plan tick, so it can be
 * a store selector. Null when the ride has no course to show.
 */
export function courseTickOf(s: Pick<RideStoreState, 'plan' | 'journeyCourse'>): JourneyTick | null {
  const { plan, journeyCourse } = s
  if (!plan || !journeyCourse) return null
  if (plan.journey) return plan.journey
  if (!isRouteTick(plan)) return null
  let tick = routeTicks.get(plan)
  if (!tick) {
    tick = routeViewTick(journeyCourse, plan.route)
    routeTicks.set(plan, tick)
  }
  return tick
}

const viewTicks = new WeakMap<PlanTick, JourneyTick>()

/** The road the 3D view draws: the ride's own course, else the one made for it. */
export const viewCourseOf = (s: Pick<RideStoreState, 'journeyCourse' | 'viewCourse'>): JourneyCourse | null => s.journeyCourse ?? s.viewCourse

/** Where the rider is on `viewCourseOf`, for the 3D view (the same object for the same plan tick, as `courseTickOf`). */
export function viewTickOf(s: Pick<RideStoreState, 'plan' | 'journeyCourse' | 'viewCourse'>): JourneyTick | null {
  const { plan, journeyCourse, viewCourse } = s
  if (journeyCourse) return courseTickOf(s)
  if (!plan || !viewCourse) return null
  let tick = viewTicks.get(plan)
  if (!tick) {
    // a flat road's tick says nothing until the ride has moved
    tick = isRouteTick(plan) ? madeUpRouteTick(viewCourse, plan.route) : flatViewTick(viewCourse, plan.flatRoad?.distM ?? 0, plan.flatRoad?.speedMps ?? 0)
    viewTicks.set(plan, tick)
  }
  return tick
}

export function useRide<T>(selector: (s: RideStoreState) => T): T {
  return useStore(rideStore, selector)
}

/** The ride under way is paused, by the rider or by itself (not one still waiting for the first pedal stroke). */
export const usePaused = (): boolean => useRide((s) => s.active && s.snapshot?.state === 'paused')
