// The shop's silly shelf while the app runs (core/hogbucks/silly.ts): what the
// database says is on the rider's road (their own and friends' stars, hill
// names, statues, and boards friends put up), read after each sync, at the
// start of a ride and after anything is set; and the Pixel Road's and the 3D
// view's pieces of it for the ride on screen. Only ever the rider's own screen,
// never a watcher's view, and never a ride moment (moment-frames.ts draws the
// frame again without it).
import { useCallback, useMemo } from 'react'
import { createStore, useStore } from 'zustand'
import { climbsOf, type Climb } from '@core/journeys/climbs'
import type { JourneyCourse } from '@core/journeys/course'
import { isShippedCourse } from '@core/community/watch'
import { drawnLines, drawnWords, hillNames, NO_SILLY, spotOf, type HillName, type SillyRoad } from '@core/hogbucks/silly'
import { lookKey } from '@core/pixel-road/sprites-wardrobe'
import type { SceneSilly } from '@core/pixel-road'
import type { Look } from '@core/wardrobe'
import { cloudStore } from '../cloud/runtime'
import { rideStore } from '../stores/ride'
import { friendLook } from '../wardrobe/friend-look'
import { wardrobeStore } from '../wardrobe/store'
import { hogbucksCloud } from './client'

export interface SillyState {
  road: SillyRoad
  /** When it was last read, ms (0: never). */
  at: number
}

export const sillyStore = createStore<SillyState>(() => ({ road: NO_SILLY, at: 0 }))
export const useSilly = <T>(pick: (s: SillyState) => T): T => useStore(sillyStore, pick)

/** Reads what's on the rider's road again (signed in only). */
export async function refreshSilly(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  const road = await hogbucksCloud.sillyRoad().catch(() => null)
  if (road) sillyStore.setState({ road, at: Date.now() })
}

let started = false
/** Read again at the start of every ride, and emptied when the rider signs out. */
export function startSilly(): void {
  if (started) return
  started = true
  rideStore.subscribe((s, prev) => {
    if (s.active && !prev.active) void refreshSilly()
  })
  cloudStore.subscribe((s, prev) => {
    if (prev.status.signedIn && !s.status.signedIn) sillyStore.setState({ road: NO_SILLY, at: 0 })
  })
}

// ---- the ride's pieces ----

const climbCache = new WeakMap<JourneyCourse, Climb[]>()
/** A course's climbs, found once per course. */
export function climbsFor(course: JourneyCourse): Climb[] {
  let c = climbCache.get(course)
  if (!c) {
    c = climbsOf(course)
    climbCache.set(course, c)
  }
  return c
}

/** Where something stands on the ride's journey, in course metres, with the name it shows. */
export interface OnCourse {
  courseM: number
  name: string
  /** A statue's rider. */
  look?: Look
  key: string
}

/**
 * The statues and named climbs on `course` (a shipped journey's), in course metres: the statue at its spot, a named
 * climb's sign at its foot (its top when ridden the other way). The rider's own statue in the look they wear now.
 */
export function onCourse(road: SillyRoad, course: JourneyCourse, reversed: boolean, own: Look): { statues: OnCourse[]; signs: OnCourse[] } {
  if (!isShippedCourse(course.id)) return { statues: [], signs: [] }
  const statues = road.statues
    .filter((s) => s.course === course.id && s.atM <= course.lengthM)
    .map((s) => {
      const look = s.mine ? own : friendLook(s.avatar)
      // the key changes with what's drawn (a name held back or changed, a new look), so nothing old is kept
      return { courseM: s.atM, name: s.name, look, key: `statue:${s.user}|${s.name}|${lookKey(look)}` }
    })
  const names = hillNames(road.hills)
  const signs: OnCourse[] = []
  for (const c of climbsFor(course)) {
    const h: HillName | undefined = names.get(`${course.id}|${c.id}`)
    if (h) signs.push({ courseM: reversed ? c.toM : c.fromM, name: h.name, key: `hill:${h.id}|${h.name}` })
  }
  return { statues, signs }
}

/**
 * The friends' boards as the Pixel Road draws them, the same objects while the list is: their words and names as the
 * road's lettering draws them, held to the filter in that form (`drawnWords`), and a picture key that changes with
 * anything drawn (words, name, look), so a name held back or a new look never keeps an old picture.
 */
function boardsOf(road: SillyRoad): SceneSilly['boards'] {
  return road.boards
    .map((b) => {
      const look = friendLook(b.avatar)
      const lines = drawnLines(b.words, 12, 3)
      const name = drawnWords(b.name)
      return { id: b.id, key: `${b.id}|${lines.join('/')}|${name}|${lookKey(look)}`, look, lines, name }
    })
    .filter((b) => b.lines.length > 0)
}

/** Each named star's spot in the sky (from its owner, so it's always the same one) and its name; the rider's own first. */
function starsOf(road: SillyRoad): SceneSilly['stars'] {
  return [...road.stars]
    .sort((a, b) => Number(b.mine) - Number(a.mine))
    .map((s) => ({ x: spotOf(s.user, 1), y: spotOf(s.user, 2), name: drawnWords(s.name) }))
    .filter((s) => s.name.length > 0)
}

/** The Pixel Road's scene, one object kept and filled in again each frame (statues and signs move with the camera). */
interface Built {
  road: SillyRoad
  course: JourneyCourse | null
  reversed: boolean
  own: Look
  scene: { stars: SceneSilly['stars']; boards: SceneSilly['boards']; statues: { m: number; look: Look; name: string }[]; signs: { m: number; name: string }[]; boardIds: readonly string[] }
  statues: OnCourse[]
  signs: OnCourse[]
}
let built: Built | null = null

/**
 * The silly shelf on the Pixel Road for the frame at `cameraM`, or null when there's nothing on it: named stars, the
 * friends' boards (and their ids, for the billboards' `friends`), and on a shipped journey its statues and named climbs
 * where they stand along the ride.
 */
export function pixelSilly(cameraM: number): (SceneSilly & { boardIds: readonly string[] }) | null {
  const { road } = sillyStore.getState()
  if (road === NO_SILLY) return null
  const ride = rideStore.getState()
  const j = ride.plan?.journey && !ride.plan.journey.routeRide ? ride.plan.journey : null
  const course = j && ride.journeyCourse?.id === j.courseId ? ride.journeyCourse : null
  const reversed = !!j?.reversed
  const own = wardrobeStore.getState().look
  if (!built || built.road !== road || built.course !== course || built.reversed !== reversed || built.own !== own) {
    const placed = course ? onCourse(road, course, reversed, own) : { statues: [], signs: [] }
    const boards = boardsOf(road)
    built = {
      road,
      course,
      reversed,
      own,
      statues: placed.statues,
      signs: placed.signs,
      scene: {
        stars: starsOf(road),
        boards,
        statues: placed.statues.map((s) => ({ m: 0, look: s.look!, name: drawnWords(s.name) || 'RIDER' })),
        signs: placed.signs.map((s) => ({ m: 0, name: drawnWords(s.name) })).filter((s) => s.name.length > 0),
        boardIds: boards.map((x) => x.id),
      },
    }
  }
  const b = built
  if (b.scene.stars.length + b.scene.boards.length + b.scene.statues.length + b.scene.signs.length === 0) return null
  // a course metre on the ride, from where the dot is now: the camera eases after the ride's distance
  if (j && ride.snapshot) {
    const dir = reversed ? -1 : 1
    const from = ride.snapshot.distanceM - j.positionM * dir
    // (plain loops: this runs every frame)
    for (let i = 0; i < b.statues.length; i++) b.scene.statues[i]!.m = from + b.statues[i]!.courseM * dir
    for (let i = 0; i < b.signs.length; i++) b.scene.signs[i]!.m = from + b.signs[i]!.courseM * dir
  } else {
    // off a journey, or before it's under way: nowhere along this road
    for (const s of b.scene.statues) s.m = cameraM - 1e6
    for (const s of b.scene.signs) s.m = cameraM - 1e6
  }
  return b.scene
}

/** The 3D view's statues and named climbs on `course` (silly-3d.ts), the same object while nothing changes. */
let built3d: { road: SillyRoad; course: JourneyCourse; reversed: boolean; own: Look; out: { statues: (OnCourse & { look: Look })[]; signs: OnCourse[] } } | null = null
export function sillyCourse3d(course: JourneyCourse, reversed: boolean): { statues: readonly { key: string; courseM: number; look: Look; name: string }[]; signs: readonly OnCourse[] } | null {
  const { road } = sillyStore.getState()
  if (road === NO_SILLY) return null
  const own = wardrobeStore.getState().look
  if (!built3d || built3d.road !== road || built3d.course !== course || built3d.reversed !== reversed || built3d.own !== own) {
    const placed = onCourse(road, course, reversed, own)
    built3d = { road, course, reversed, own, out: { statues: placed.statues.map((s) => ({ ...s, look: s.look! })), signs: placed.signs } }
  }
  return built3d.out
}

/** Whether a shop item's own panel does the buying (the shop's Buy button is left out): a toss, a friend and words. */
export const buysItself = (id: string): boolean => id === 'well' || id === 'billboard'

/** A journey climb's name for this rider: their own name for it, else the first friend's (with its own after), else its own. */
export function useClimbName(): (courseId: string, climbId: string, name: string) => string {
  const hills = useSilly((s) => s.road.hills)
  const names = useMemo(() => hillNames(hills), [hills])
  return useCallback(
    (courseId: string, climbId: string, name: string) => {
      const h = names.get(`${courseId}|${climbId}`)
      return h ? `${h.name} (${name})` : name
    },
    [names],
  )
}
