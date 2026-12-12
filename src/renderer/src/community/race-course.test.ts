import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrewRace } from '@cloud/crew-race'
import { shareCourse } from '@core/crew-race/course'
import { EMPTY_INFO } from '@core/crew-race/info'
import { parseRouteFile } from '@core/routes/parse'
import { syntheticPoints } from '@core/routes/synthetic'
import { db } from '../db/db'
import { listRoutes, loadRoute } from '../routes/routes-repo'
import { downloadRaceCourse, raceCourseFile, saveRaceCourse } from './race-course'

const saved = vi.hoisted(() => ({ calls: [] as { channel: string; req: { defaultName: string; bytes: Uint8Array; filters?: unknown } }[], path: 'Downloads/x.gpx' as string | null }))
vi.mock('../platform/bridge', () => ({
  bridge: () => ({
    invoke: async (channel: string, req: { defaultName: string; bytes: Uint8Array }) => {
      saved.calls.push({ channel, req })
      return { path: saved.path }
    },
  }),
}))

const course = (name: string, climbPct: number) =>
  shareCourse(
    name,
    syntheticPoints({
      origin: { lat: 33.15, lon: -96.93 },
      segments: [
        { kind: 'flat', lengthM: 5000 },
        { kind: 'climb', lengthM: 2000, gradePct: climbPct },
        { kind: 'flat', lengthM: 5000 },
      ],
      spacingM: 20,
    }),
  )

const RACE: CrewRace = {
  id: 'r1',
  crewId: 'c1',
  name: 'IRONMAN 70.3 Dallas-Little Elm',
  raceOn: '2027-05-02',
  startsAt: Date.UTC(2027, 4, 2, 12),
  kind: 'tri-70.3',
  bunch: false,
  info: EMPTY_INFO,
  bikeCourse: course('Bike', 4),
  runCourse: course('Run', 1),
  swimCourse: course('Swim', 0),
  bookie: null,
  bookieStatus: null,
  bookieName: null,
  setBy: null,
  updatedAt: 1,
  basisAt: null,
  betsTaken: false,
}

beforeEach(async () => {
  await db().delete()
  await db().open()
  saved.calls = []
  saved.path = 'Downloads/x.gpx'
})

const mine = async () => (await listRoutes()).filter((r) => !r.builtin)

describe('Ride this course', () => {
  it('puts the bike course in the rider’s own routes, named for the race, ready to ride', async () => {
    const { route, duplicate } = await saveRaceCourse(RACE)
    expect(duplicate).toBe(false)
    const routes = await mine()
    expect(routes).toHaveLength(1)
    expect(routes[0]).toMatchObject({ id: route.id, name: 'IRONMAN 70.3 Dallas-Little Elm bike course', source: 'gpx', fileName: 'IRONMAN 70.3 Dallas-Little Elm bike course.gpx' })
    expect(routes[0]!.distanceM).toBeGreaterThan(11_900)
    // what a ride loads: the profile with the climb's grade in it, and where it goes for the map
    const loaded = (await loadRoute(route.id))!
    expect(loaded.profile.length).toBeGreaterThan(100)
    expect(loaded.maxGradePct).toBeGreaterThan(3.5)
    expect(loaded.points[0]!.lat).toBeCloseTo(33.15, 4)
  })

  it('never saves the same course twice', async () => {
    const first = await saveRaceCourse(RACE)
    const again = await saveRaceCourse(RACE)
    expect(again.duplicate).toBe(true)
    expect(again.route.id).toBe(first.route.id)
    // the race renamed, or fetched again with a newer update: still the same road
    const renamed = await saveRaceCourse({ ...RACE, name: 'Little Elm 70.3', updatedAt: 2 })
    expect(renamed.duplicate).toBe(true)
    expect(await db().routes.count()).toBe(1)
    expect((await mine()).map((r) => r.name)).toEqual(['IRONMAN 70.3 Dallas-Little Elm bike course'])
  })

  it('keeps a rider’s own name for it when they save it again', async () => {
    const { route } = await saveRaceCourse(RACE)
    await db().routes.update(route.id, { name: 'Race day' })
    const again = await saveRaceCourse(RACE)
    expect(again.route.name).toBe('Race day')
  })

  it('adds a changed course as a route of its own', async () => {
    const first = await saveRaceCourse(RACE)
    const moved = await saveRaceCourse({ ...RACE, bikeCourse: course('Bike', 5), updatedAt: 2 })
    expect(moved.duplicate).toBe(false)
    expect(moved.route.id).not.toBe(first.route.id)
    expect(await db().routes.count()).toBe(2)
  })

  it('marks the course public, so the real map may show it, even when the rider had it already', async () => {
    const { route } = await saveRaceCourse(RACE)
    expect(route.public).toBe(true)
    expect((await mine())[0]!.public).toBe(true)
    expect((await loadRoute(route.id))!.public).toBe(true)
    // the same GPX imported by hand first, then saved from the race: the race's public course all the same
    await db().routes.clear()
    const file = raceCourseFile(RACE, 'bike')!
    const { importRouteFile } = await import('../routes/routes-repo')
    expect((await importRouteFile(file.fileName, file.gpx)).route.public).toBeUndefined()
    const again = await saveRaceCourse(RACE)
    expect(again).toMatchObject({ duplicate: true, route: { public: true } })
    expect((await mine())[0]!.public).toBe(true)
  })

  it('says so when the race has no bike course', async () => {
    await expect(saveRaceCourse({ ...RACE, bikeCourse: null })).rejects.toThrow('no bike course')
    expect(await db().routes.count()).toBe(0)
  })
})

describe('Download GPX', () => {
  it('saves the bike or run course as a GPX file named for the race and leg, through the save dialog', async () => {
    expect(await downloadRaceCourse(RACE, 'run')).toBe('Downloads/x.gpx')
    expect(saved.calls).toHaveLength(1)
    const { channel, req } = saved.calls[0]!
    expect(channel).toBe('files.saveAs')
    expect(req.defaultName).toBe('IRONMAN 70.3 Dallas-Little Elm run course.gpx')
    expect(req.filters).toEqual([{ name: 'GPX', extensions: ['gpx'] }])
    const parsed = parseRouteFile(req.bytes)
    expect(parsed.name).toBe('IRONMAN 70.3 Dallas-Little Elm run course')
    expect(parsed.points.length).toBeGreaterThan(100)
    // a download never touches the route library
    expect(await db().routes.count()).toBe(0)
  })

  it('is null when the rider cancels, and refuses a leg with no course', async () => {
    saved.path = null
    expect(await downloadRaceCourse(RACE, 'bike')).toBeNull()
    await expect(downloadRaceCourse({ ...RACE, runCourse: null }, 'run')).rejects.toThrow('no run course')
  })

  it('writes the same file the library saves, so a GPX imported by hand is the same route', async () => {
    const file = raceCourseFile(RACE, 'bike')!
    const { route } = await saveRaceCourse(RACE)
    const { importRouteFile } = await import('../routes/routes-repo')
    const byHand = await importRouteFile(file.fileName, new TextEncoder().encode(file.gpx))
    expect(byHand).toMatchObject({ duplicate: true, route: { id: route.id } })
  })
})
