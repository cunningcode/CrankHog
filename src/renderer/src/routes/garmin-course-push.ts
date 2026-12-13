// A route from the rider's library to their Garmin Connect courses, which Garmin
// syncs to their bike computer or watch (Courses API, through CrankHog's server:
// src/cloud/garmin.ts; the shape is core/routes/garmin-course.ts). Only the
// rider's own routes and crew race courses they saved: never a built-in demo or
// a shared track. Sent again, it replaces the copy sent before. Only when the
// rider presses Send (Garmin's agreement §4.5; the notice is in the route dialog).
import { garminCourse } from '@core/routes/garmin-course'
import { db } from '../db/db'
import { bridge } from '../platform/bridge'
import { loadRoute } from './routes-repo'

async function garmin<T>(op: { op: 'status' } | { op: 'sendCourse'; course: Record<string, unknown>; replace?: number } | { op: 'removeCourse'; courseId: number }): Promise<T> {
  const r = await bridge().invoke('garmin', op)
  if (!r.ok) throw new Error(r.error ?? 'Garmin Connect didn’t answer.')
  return r.data as T
}

/** Whether this rider can send courses to Garmin now: connected, and Garmin lets CrankHog import courses. Never throws. */
export async function garminTakesCourses(): Promise<boolean> {
  try {
    const s = await garmin<{ connected: boolean; permissions: string[] }>({ op: 'status' })
    return s.connected && s.permissions.includes('COURSE_IMPORT')
  } catch {
    return false
  }
}

/** Sends a route of the rider's to Garmin Connect as a course, or again in place of the copy sent before. Returns Garmin's course id. */
export async function sendRouteToGarmin(routeId: string): Promise<number> {
  const stored = await db().routes.get(routeId)
  if (!stored) throw new Error('Only routes in your library go to Garmin.')
  const route = await loadRoute(routeId)
  if (!route) throw new Error('That route is no longer in your library.')
  const made = garminCourse({ name: route.name, profile: route.profile, summary: route })
  if (!made.ok) throw new Error(made.problem)
  const r = await garmin<{ courseId: number }>({ op: 'sendCourse', course: made.course as unknown as Record<string, unknown>, ...(stored.garminCourseId ? { replace: stored.garminCourseId } : {}) })
  await db().routes.update(routeId, { garminCourseId: r.courseId })
  return r.courseId
}

/**
 * A route going from the library takes its Garmin course with it, as a session removed here leaves Garmin's calendar.
 * Best effort: offline or disconnected, the course stays in Garmin Connect, and the delete here goes ahead.
 */
export async function removeRouteFromGarmin(routeId: string): Promise<void> {
  const stored = await db().routes.get(routeId)
  if (!stored?.garminCourseId) return
  try {
    await garmin({ op: 'removeCourse', courseId: stored.garminCourseId })
  } catch {
    // as above
  }
}
