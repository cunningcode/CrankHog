// A crew race's course as the crew shares it: the race's own route, thinned to
// at most COURSE_MAX_POINTS points, positions to a metre and heights to a
// decimetre, with no times. A race course is a public route the race
// publishes, so its points may go up (a rider's own rides never do: the
// owner is told to use the race's course, not a ride from home). Each app
// builds a Route back from it, for the map, the elevation chart and the
// predictions.
import { haversineM } from '../routes/geo'
import { gpxFile } from '../routes/gpx'
import type { Route, RoutePoint } from '../routes/model'
import { buildRoute } from '../routes/route'

export const COURSE_VERSION = 1
/** At most this many points go up: a 180 km course keeps one every 45 m. */
export const COURSE_MAX_POINTS = 4000
/** Points never closer than this, m. */
const MIN_SPACING_M = 10
/** What the database takes for one course, bytes of jsonb text (supabase/migrations/*_crew_races.sql). */
export const COURSE_DB_BYTES = 196_608

export interface SharedCourse {
  v: typeof COURSE_VERSION
  name: string
  /** lat, lon, elevation (null where the file had none) for each point, flattened. */
  pts: (number | null)[]
}

const round = (x: number, places: number) => {
  const f = 10 ** places
  return Math.round(x * f) / f
}

/** The course to share from a route's raw points (its times left behind). */
export function shareCourse(name: string, points: readonly RoutePoint[]): SharedCourse {
  const total = points.at(-1)?.distM ?? 0
  const spacing = Math.max(MIN_SPACING_M, total / (COURSE_MAX_POINTS - 1))
  const kept: RoutePoint[] = []
  let next = 0
  points.forEach((p, i) => {
    if (i === points.length - 1 || p.distM >= next) {
      kept.push(p)
      next = p.distM + spacing
    }
  })
  const pts: (number | null)[] = []
  for (const p of kept) pts.push(round(p.lat, 5), round(p.lon, 5), p.ele === null ? null : round(p.ele, 1))
  return { v: COURSE_VERSION, name: name.trim().slice(0, 120) || 'Course', pts }
}

/** A shared course read back, or null when it isn't one. */
export function readCourse(raw: unknown): SharedCourse | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<SharedCourse>
  if (c.v !== COURSE_VERSION || !Array.isArray(c.pts) || c.pts.length < 6 || c.pts.length % 3 !== 0) return null
  for (let i = 0; i < c.pts.length; i += 3) {
    const [lat, lon, ele] = [c.pts[i], c.pts[i + 1], c.pts[i + 2]]
    if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
    if (ele !== null && (typeof ele !== 'number' || !Number.isFinite(ele))) return null
  }
  return { v: COURSE_VERSION, name: typeof c.name === 'string' ? c.name.slice(0, 120) : 'Course', pts: c.pts }
}

/** The course's points, with distances along it. */
export function coursePoints(c: SharedCourse): RoutePoint[] {
  const out: RoutePoint[] = []
  let d = 0
  for (let i = 0; i < c.pts.length; i += 3) {
    const lat = c.pts[i] as number
    const lon = c.pts[i + 1] as number
    const prev = out.at(-1)
    if (prev) d += haversineM(prev.lat, prev.lon, lat, lon)
    out.push({ lat, lon, ele: c.pts[i + 2] ?? null, distM: d })
  }
  return out
}

/** The course as a Route: its profile (smoothed grades), length and climbing. */
export function courseRoute(c: SharedCourse, id: string): Route {
  return buildRoute(coursePoints(c), { id, name: c.name, source: 'gpx' })
}

export type CourseLeg = 'swim' | 'bike' | 'run'

/** "IRONMAN 70.3 Dallas-Little Elm bike course": a race's course as the rider keeps it, in their routes or as a file. */
export function courseTitle(raceName: string, leg: CourseLeg): string {
  const race = raceName.replace(/\s+/g, ' ').trim().slice(0, 100)
  return race ? `${race} ${leg} course` : `${leg[0]!.toUpperCase()}${leg.slice(1)} course`
}

/** The course as a GPX file of its own, under that title (the importer reads the same points back, so it's the same route every time). */
export function courseGpx(c: SharedCourse, title: string, leg: CourseLeg): string {
  return gpxFile(title, coursePoints(c), { type: leg === 'bike' ? 'cycling' : leg === 'run' ? 'running' : undefined })
}

/** A file name for it that every system takes: no path characters, no leading dot. */
export function courseFileName(title: string): string {
  const base = title
    .replace(/[/\\?%*:|"<>\p{Cc}]/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120)
  return `${base || 'Course'}.gpx`
}
