// A route as Garmin Connect's Courses API takes it, so a rider can send one of
// their routes (or a crew race's course they saved) to their Garmin bike
// computer or watch (renderer routes/garmin-course-push.ts; CrankHog's server
// sends it, supabase/functions/garmin-oauth). Pure, so the shape is tested here.
//
// The points come from the route's profile: the file's track resampled every
// 10 m, with heights the map put right (course prep) and smoothed, so the
// course's climbing matches what CrankHog shows. Garmin wants a point at least
// every 100 m and takes about 10,000, so it's thinned to one every 50 m, or as
// far apart as 10,000 points need (never past 100 m): a longer course is refused.
import type { ProfilePoint, RouteSummary } from './model'

export type GarminCourseType = 'ROAD_CYCLING' | 'GRAVEL_CYCLING' | 'MOUNTAIN_BIKING' | 'RUNNING' | 'TRAIL_RUNNING' | 'HIKING' | 'OTHER'

export interface GarminCourse {
  courseName: string
  description: string | null
  distance: number
  elevationGain: number
  elevationLoss: number
  activityType: GarminCourseType
  coordinateSystem: 'WGS84'
  geoPoints: { latitude: number; longitude: number; elevation: number }[]
}

export type GarminCourseResult = { ok: true; course: GarminCourse } | { ok: false; problem: string }

/** Garmin's most points in a course, and the furthest apart two may be. */
export const GARMIN_MAX_POINTS = 10_000
const MAX_GAP_M = 100
const AIM_GAP_M = 50

const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const r1 = (v: number) => Math.round(v * 10) / 10

/** The route's profile as a Garmin course. `type`: what it's for (a road ride unless said otherwise). */
export function garminCourse(input: { name: string; description?: string | null; profile: readonly ProfilePoint[]; summary: Pick<RouteSummary, 'distanceM' | 'elevationGainM' | 'elevationLossM'>; type?: GarminCourseType }): GarminCourseResult {
  const p = input.profile
  if (p.length < 2) return { ok: false, problem: 'The route has no track to send.' }
  const length = p[p.length - 1]!.distM - p[0]!.distM
  if (!(length > 0)) return { ok: false, problem: 'The route has no length to send.' }
  // one point every `gap` metres of the profile, ends kept
  const gap = Math.max(AIM_GAP_M, length / (GARMIN_MAX_POINTS - 1))
  if (gap > MAX_GAP_M) return { ok: false, problem: `It’s ${Math.round(length / 1000)} km long, and Garmin takes courses up to about ${Math.floor(((GARMIN_MAX_POINTS - 1) * MAX_GAP_M) / 1000)} km.` }
  const out: ProfilePoint[] = [p[0]!]
  let next = p[0]!.distM + gap
  for (let i = 1; i < p.length - 1; i++) {
    const pt = p[i]!
    if (pt.distM + 1e-6 >= next) {
      out.push(pt)
      next = pt.distM + gap
    }
  }
  out.push(p[p.length - 1]!)
  return {
    ok: true,
    course: {
      courseName: input.name.trim().slice(0, 80) || 'CrankHog route',
      description: input.description?.trim().slice(0, 500) || null,
      distance: r1(input.summary.distanceM > 0 ? input.summary.distanceM : length),
      elevationGain: r1(Math.max(0, input.summary.elevationGainM)),
      elevationLoss: r1(Math.max(0, input.summary.elevationLossM)),
      activityType: input.type ?? 'ROAD_CYCLING',
      coordinateSystem: 'WGS84',
      geoPoints: out.map((pt) => ({ latitude: r6(pt.lat), longitude: r6(pt.lon), elevation: r1(pt.ele) })),
    },
  }
}
