import 'fake-indexeddb/auto'
import { gzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PREP_VERSION, type RoutePrep } from '@core/journeys/prep'
import { lineTrack, toGpx } from '@core/routes/fixtures/tracks'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/settings'
import { db } from '../db/db'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { coursePrepIdle, fetchAll, prepRoutesSoon, resetCoursePrep, retryDue, sameOrigin, startCoursePrep, unpackTile, wantsPrep } from './course-prep'
import { importRouteFile } from './routes-repo'

const prep = (v: number): RoutePrep => ({ v, at: 0, bridges: [], towns: [], heights: [] })
const realMap = (value: AppSettings['journeys']['realMap']) =>
  settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, realMap: value } }, true)

describe('wantsPrep', () => {
  it('prepares an imported route only where the real map may show it', () => {
    const row = { id: 'gpx-1', source: 'gpx' as const }
    expect(wantsPrep(row, 'all')).toBe(true)
    // the rider's own routes stay offline under the default, and with the map off
    expect(wantsPrep(row, 'famous')).toBe(false)
    expect(wantsPrep(row, 'off')).toBe(false)
  })

  it("prepares a crew race's course, which is public, under the default setting too, but not with the map off", () => {
    const race = { id: 'gpx-2', source: 'gpx' as const, public: true as const }
    expect(wantsPrep(race, 'famous')).toBe(true)
    expect(wantsPrep(race, 'all')).toBe(true)
    expect(wantsPrep(race, 'off')).toBe(false)
  })

  it('leaves a route prepared by this version or a newer one alone, and prepares one from an older version again', () => {
    expect(wantsPrep({ id: 'gpx-1', source: 'gpx', prep: prep(PREP_VERSION) }, 'all')).toBe(false)
    // an older app never prepares again over a newer one's prep (they'd take turns, every sync)
    expect(wantsPrep({ id: 'gpx-1', source: 'gpx', prep: prep(PREP_VERSION + 1) }, 'all')).toBe(false)
    expect(wantsPrep({ id: 'gpx-1', source: 'gpx', prep: prep(PREP_VERSION - 1) }, 'all')).toBe(true)
  })

  it('never prepares a made-up demo road', () => {
    expect(wantsPrep({ id: 'synthetic-1', source: 'synthetic' }, 'all')).toBe(false)
  })
})

describe('retryDue', () => {
  it('waits longer after each failure, and gives up for the session after three', () => {
    const min = 60_000
    expect(retryDue(undefined, 0)).toBe(true)
    expect(retryDue({ count: 1, at: 0 }, 9 * min)).toBe(false)
    expect(retryDue({ count: 1, at: 0 }, 10 * min)).toBe(true)
    expect(retryDue({ count: 2, at: 0 }, 19 * min)).toBe(false)
    expect(retryDue({ count: 2, at: 0 }, 20 * min)).toBe(true)
    expect(retryDue({ count: 3, at: 0 }, 1000 * min)).toBe(false)
  })
})

describe('fetchAll', () => {
  it('runs a few at a time and stops starting more at the first failure, aborting the ones under way', async () => {
    const started: number[] = []
    const aborted: number[] = []
    const run = fetchAll(
      Array.from({ length: 50 }, (_, i) => i),
      (i, signal) =>
        new Promise<void>((resolve, reject) => {
          started.push(i)
          signal.addEventListener('abort', () => {
            aborted.push(i)
            reject(signal.reason)
          })
          if (i === 2) setTimeout(() => reject(new Error('tile 2: 500')), 5)
        }),
      new AbortController().signal,
      4,
    )
    await expect(run).rejects.toThrow('tile 2: 500')
    expect(started).toEqual([0, 1, 2, 3])
    // the others under way are called off (2 has already failed)
    expect(aborted).toEqual(expect.arrayContaining([0, 1, 3]))
  })

  it('stops when told to', async () => {
    const stop = new AbortController()
    let calls = 0
    const run = fetchAll(
      Array.from({ length: 20 }, (_, i) => i),
      (_, signal) =>
        new Promise<void>((_resolve, reject) => {
          calls++
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
      stop.signal,
      2,
    )
    stop.abort(new DOMException('Real map changed', 'AbortError'))
    await expect(run).rejects.toThrow('Real map changed')
    expect(calls).toBe(2)
  })
})

describe('the tile host and the tiles', () => {
  it('takes a tile list only on the map host itself', () => {
    expect(sameOrigin('https://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf', 'https://tiles.openfreemap.org/planet')).toBe(true)
    expect(sameOrigin('https://tiles.openfreemap.org.evil.example/{z}/{x}/{y}.pbf', 'https://tiles.openfreemap.org/planet')).toBe(false)
    expect(sameOrigin('not a url', 'https://tiles.openfreemap.org/planet')).toBe(false)
  })

  it('unzips a gzipped tile, and refuses one that would unpack too big', () => {
    const tile = new Uint8Array([0x1a, 0x02, 0x08, 0x01])
    expect(unpackTile(gzipSync(tile))).toEqual(tile)
    expect(unpackTile(tile)).toBe(tile)
    const bomb = gzipSync(new Uint8Array(64))
    // the trailer says 1 GB
    bomb.set([0, 0, 0, 0x40], bomb.length - 4)
    expect(() => unpackTile(bomb)).toThrow(/too big/)
  })
})

describe('the background prep', () => {
  const GPX = toGpx(lineTrack({ lengthM: 2000, spacingM: 20, ele: (s) => 100 + s / 100 }), 'Lake Loop')
  let stop: () => void = () => undefined

  beforeEach(async () => {
    await db().delete()
    await db().open()
    resetCoursePrep()
    rideStore.setState({ active: false })
    realMap('all')
  })
  afterEach(async () => {
    stop()
    await coursePrepIdle()
    vi.unstubAllGlobals()
  })

  it('reads nothing at all while a ride is under way, and starts when it ends', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    stop = startCoursePrep()
    rideStore.setState({ active: true })
    await importRouteFile('lake.gpx', GPX)
    await coursePrepIdle()
    expect(fetchMock).not.toHaveBeenCalled()
    rideStore.setState({ active: false })
    await coursePrepIdle()
    expect(fetchMock).toHaveBeenCalled()
  })

  it("doesn't read a route the setting doesn't allow again on every sweep", async () => {
    realMap('famous')
    await importRouteFile('lake.gpx', GPX)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const get = vi.spyOn(db().routes, 'get')
    prepRoutesSoon()
    await coursePrepIdle()
    prepRoutesSoon()
    await coursePrepIdle()
    expect(get).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('backs off a route whose prep failed, rather than fetching it all again at once', async () => {
    await importRouteFile('lake.gpx', GPX)
    const fetchMock = vi.fn(async () => new Response('', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    prepRoutesSoon()
    await coursePrepIdle()
    const calls = fetchMock.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    prepRoutesSoon()
    await coursePrepIdle()
    expect(fetchMock.mock.calls.length).toBe(calls)
  })

  it('stops fetching the moment Real map is turned off', async () => {
    await importRouteFile('lake.gpx', GPX)
    const signals: AbortSignal[] = []
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (String(_url).endsWith('/planet')) return resolve(new Response(JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/t/{z}/{x}/{y}.pbf'] })))
          signals.push(init!.signal!)
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    stop = startCoursePrep()
    prepRoutesSoon()
    await vi.waitFor(() => expect(signals.length).toBeGreaterThan(0))
    const before = fetchMock.mock.calls.length
    realMap('off')
    await coursePrepIdle()
    expect(signals.every((s) => s.aborted)).toBe(true)
    expect(fetchMock.mock.calls.length).toBe(before)
    expect((await db().routes.toArray())[0]!.prep).toBeUndefined()
  })
})
