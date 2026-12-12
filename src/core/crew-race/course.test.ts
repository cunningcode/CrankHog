import { describe, expect, it } from 'vitest'
import { routeFromFile } from '../routes/route'
import { syntheticPoints } from '../routes/synthetic'
import { courseFileName, courseGpx, courseRoute, courseTitle, readCourse, shareCourse } from './course'

const BIKE = shareCourse(
  'IM703 bike',
  syntheticPoints({
    origin: { lat: 33.15, lon: -96.93 },
    segments: [
      { kind: 'flat', lengthM: 20_000 },
      { kind: 'rolling', lengthM: 30_000, amplitudeM: 12, wavelengthM: 2000 },
      { kind: 'climb', lengthM: 3_000, gradePct: 3 },
      { kind: 'flat', lengthM: 37_000 },
    ],
    spacingM: 20,
  }),
)

describe('a crew race course taken home', () => {
  it('is titled by the race and the leg', () => {
    expect(courseTitle('IRONMAN 70.3 Dallas-Little Elm', 'bike')).toBe('IRONMAN 70.3 Dallas-Little Elm bike course')
    expect(courseTitle('  Spring   sprint ', 'run')).toBe('Spring sprint run course')
    expect(courseTitle('', 'bike')).toBe('Bike course')
  })

  it('gets a file name every system takes', () => {
    expect(courseFileName('IRONMAN 70.3 Dallas-Little Elm bike course')).toBe('IRONMAN 70.3 Dallas-Little Elm bike course.gpx')
    expect(courseFileName('Dallas/Little Elm: "the" bike course?')).toBe('Dallas-Little Elm- -the- bike course-.gpx')
    expect(courseFileName('..hidden\tcourse')).toBe('hidden-course.gpx')
    expect(courseFileName('...')).toBe('Course.gpx')
    expect(courseFileName('x'.repeat(300))).toHaveLength(124)
  })

  it('rides the same as the course the crew sees: the GPX reads back to the same length, climbing and grades', () => {
    const title = courseTitle('IRONMAN 70.3 Dallas-Little Elm', 'bike')
    const gpx = courseGpx(BIKE, title, 'bike')
    expect(gpx).toContain('<type>cycling</type>')
    const saved = routeFromFile(gpx, { fileName: courseFileName(title) })
    const shown = courseRoute(BIKE, 'crew-race-r1-bike')
    expect(saved.name).toBe(title)
    expect(saved.source).toBe('gpx')
    expect(saved.points).toHaveLength(shown.points.length)
    expect(saved.distanceM).toBeCloseTo(shown.distanceM, 3)
    expect(saved.elevationGainM).toBeCloseTo(shown.elevationGainM, 3)
    expect(saved.maxGradePct).toBeCloseTo(shown.maxGradePct, 6)
    expect(saved.profile.map((p) => p.gradePct)).toEqual(shown.profile.map((p) => p.gradePct))
  })

  it('reads back with the same id however it is named, and a course from the database the same way', () => {
    const fromDb = readCourse(JSON.parse(JSON.stringify(BIKE)))!
    const a = routeFromFile(courseGpx(BIKE, 'One name', 'bike'))
    const b = routeFromFile(courseGpx(fromDb, 'Another name', 'bike'))
    expect(a.id).toBe(b.id)
  })

  it('keeps a course without heights without making any up', () => {
    const flat = { ...BIKE, pts: BIKE.pts.map((v, i) => (i % 3 === 2 ? null : v)) }
    const gpx = courseGpx(flat, 'No heights', 'run')
    expect(gpx).not.toContain('<ele>')
    expect(gpx).toContain('<type>running</type>')
    expect(routeFromFile(gpx).points.every((p) => p.ele === null)).toBe(true)
  })
})
