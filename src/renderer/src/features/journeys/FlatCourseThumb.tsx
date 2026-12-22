import { useMemo } from 'react'
import { HOGLAND_CENTER, flatCourseAt, type FlatCourse } from '@core/journeys/flat-courses'

// A flat course as Strava will draw it: its lap, north up, in the box it's given.

const SAMPLES = 240
// a degree east in degrees north, out there
const EAST = Math.cos((HOGLAND_CENTER.lat * Math.PI) / 180)

export function FlatCourseThumb({ course, height, stroke = 4 }: { course: FlatCourse; height: number; /** Its line's width, a course being 100 across. */ stroke?: number }) {
  const { d, box } = useMemo(() => {
    const pts = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const p = flatCourseAt(course, (course.lapM * i) / SAMPLES)
      return [(p.lon - HOGLAND_CENTER.lon) * EAST, -p.lat] as const
    })
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
    const s = 100 / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0)
    const path = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${((x - x0) * s).toFixed(1)} ${((y - y0) * s).toFixed(1)}`).join('')
    return {
      d: path,
      box: `-8 -8 ${((Math.max(...xs) - x0) * s + 16).toFixed(1)} ${((Math.max(...ys) - y0) * s + 16).toFixed(1)}`,
    }
  }, [course])
  return (
    <svg viewBox={box} height={height} className="mx-auto block h-full w-full text-accent" preserveAspectRatio="xMidYMid meet" aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
