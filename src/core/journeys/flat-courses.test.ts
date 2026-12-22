import { describe, expect, it } from 'vitest'
import { DEFAULT_FLAT_COURSE, FLAT_COURSES, HOGLAND_CENTER, flatCourse, flatCourseAt, flatCourseForBuild, flatCoursesOffered } from './flat-courses'

const M_PER_DEG = 111_320
const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * M_PER_DEG, (a.lon - b.lon) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180))

describe('flat courses', () => {
  it('names courses by id, none for none, and the default for one this build does not know', () => {
    expect(flatCourse('none')).toBeNull()
    expect(flatCourse('big-fat-hog')?.name).toBe('Big Fat Hog loop')
    expect(flatCourse('the-dick')?.name).toBe('The Dick')
    expect(flatCourse('a-newer-builds-course')?.id).toBe(DEFAULT_FLAT_COURSE)
    expect(new Set(FLAT_COURSES.map((c) => c.id)).size).toBe(FLAT_COURSES.length)
    expect(FLAT_COURSES.map((c) => c.id)).toEqual(['big-fat-hog', 'oval', 'coast-road', 'chainring', 'snout', 'bolt', 'bike', 'the-dick'])
  })

  it('leaves The Dick off the iPhone build, and rides the default there without needing the setting rewritten', () => {
    expect(flatCoursesOffered(false).map((c) => c.id)).toContain('the-dick')
    expect(flatCoursesOffered(true).map((c) => c.id)).not.toContain('the-dick')
    expect(flatCoursesOffered(true).map((c) => c.id)).toEqual(['big-fat-hog', 'oval', 'coast-road', 'chainring', 'snout', 'bolt', 'bike'])
    expect(flatCourseForBuild('the-dick', false)?.id).toBe('the-dick')
    expect(flatCourseForBuild('the-dick', true)?.id).toBe(DEFAULT_FLAT_COURSE)
    expect(flatCourseForBuild('none', true)).toBeNull()
    expect(flatCourseForBuild('oval', true)?.id).toBe('oval')
  })

  for (const c of FLAT_COURSES) {
    describe(c.name, () => {
      it('goes round a lap and comes back to the start', () => {
        expect(metres(flatCourseAt(c, 0), flatCourseAt(c, c.lapM))).toBeLessThan(0.01)
        expect(metres(flatCourseAt(c, 1234), flatCourseAt(c, 1234 + 3 * c.lapM))).toBeLessThan(0.01)
      })

      it('moves along its road as far as the rider rode, never further', () => {
        let total = 0
        for (let d = 0; d < c.lapM; d += 10) {
          const step = metres(flatCourseAt(c, d), flatCourseAt(c, d + 10))
          expect(step).toBeLessThanOrEqual(10.05)
          total += step
        }
        // corners cut a little, never much
        expect(total).toBeGreaterThan(c.lapM * 0.97)
      })

      it('stays out in the open ocean', () => {
        for (let d = 0; d < c.lapM; d += 250) expect(metres(flatCourseAt(c, d), HOGLAND_CENTER)).toBeLessThan(40_000)
      })
    })
  }

  it('takes nonsense as the start', () => {
    const hog = flatCourse('big-fat-hog')!
    expect(flatCourseAt(hog, Number.NaN)).toEqual(flatCourseAt(hog, 0))
    expect(flatCourseAt(hog, -5)).toEqual(flatCourseAt(hog, 0))
  })

  it('never moves a shipped course: riders’ Strava segments would break', () => {
    const p = flatCourseAt(flatCourse('big-fat-hog')!, 2000)
    expect([p.lat.toFixed(5), p.lon.toFixed(5)]).toMatchInlineSnapshot(`
      [
        "-32.49500",
        "-134.99217",
      ]
    `)
  })
})
