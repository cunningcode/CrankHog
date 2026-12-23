import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RideSummary } from '@core/ride/types'
import { addDays, dateKey } from '@core/workout/schedule'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { db, type OtherActivity } from '../db/db'
import { otherActivities } from '../db/fitness'
import { ownCopies } from '../db/icu-copies'
import { settingsStore } from '../stores/settings'
import { removeActivity } from './activities-repo'
import { chunkDays, CLIMB_BACKFILL_KEY, fullLookbackDays, RESYNC_DAYS, lastActivitySync, lookbackDays, startActivitySync, syncIfOn, syncIntervalsActivities } from './intervals-activities'

const invoke = vi.fn()
const NOW = new Date(2026, 10, 18, 21).getTime()
const today = dateKey(NOW)
const at = (h: number) => new Date(2026, 10, 18, h).getTime()

const icu = (id: string, startedAt: number, extra: Record<string, unknown> = {}) => ({
  id,
  start_date_local: '2026-11-18T07:00:00',
  start_date: new Date(startedAt).toISOString(),
  type: 'Run',
  name: 'Morning Run',
  moving_time: 2400,
  distance: 8000,
  average_heartrate: 150,
  max_heartrate: 170,
  icu_training_load: 52,
  source: 'GARMIN_CONNECT',
  external_id: null,
  ...extra,
})

/** intervals.icu as a stand-in: each request gets the activities in its own range (the Strava count with the last). */
const respond = (activities: { start_date: string }[], fromStrava = 0) =>
  invoke.mockImplementation(async (channel: string, req?: { oldest: string; newest: string }) => {
    if (channel === 'intervals.status') return { configured: true }
    const inRange = activities.filter((a) => {
      const day = dateKey(Date.parse(a.start_date))
      return !req || (day >= req.oldest && day <= req.newest)
    })
    return { activities: inRange, fromStrava: req?.newest === dateKey(Date.now()) || req?.newest === today ? fromStrava : 0 }
  })

/** The ranges asked of intervals.icu, in order. */
const asked = () => invoke.mock.calls.filter(([c]) => c === 'intervals.activities').map(([, r]) => r as { oldest: string; newest: string })

beforeEach(async () => {
  await db().delete()
  await db().open()
  invoke.mockReset()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})

describe('syncIntervalsActivities', () => {
  it('looks back 90 days the first time and two weeks after, and adds a run and a squash game', async () => {
    respond([icu('i1', at(7)), icu('i2', at(19), { type: 'Squash', name: 'Squash', distance: null, icu_training_load: 70 })], 3)
    const r = await syncIntervalsActivities(NOW)
    // the first time, back to the first of January, in pieces intervals.icu answers for
    expect(asked()).toEqual(chunkDays(addDays(today, -fullLookbackDays(NOW)), today).map(([oldest, newest]) => ({ oldest, newest })))
    expect(asked()[0]!.oldest).toBe('2026-01-01')
    expect(r).toMatchObject({ added: 2, updated: 0, removed: 0, fromStrava: 3 })
    expect(await db().activities.get('icu-i2')).toMatchObject({ source: 'intervals', group: 'other', icuLoad: 70, externalId: 'i2', hrLoad: null })
    expect(await lastActivitySync()).toMatchObject({ fromStrava: 3, at: NOW })

    respond([icu('i1', at(7), { icu_training_load: 55 })])
    const again = await syncIntervalsActivities(NOW + 3_600_000)
    expect(invoke).toHaveBeenLastCalledWith('intervals.activities', { oldest: addDays(today, -RESYNC_DAYS), newest: today })
    // the squash game is gone from intervals.icu, so it goes here too
    expect(again).toMatchObject({ added: 0, updated: 1, removed: 1 })
    expect((await db().activities.toArray()).map((a) => [a.id, a.icuLoad])).toEqual([['icu-i1', 55]])
  })

  it('leaves out a ride already in the history, matches a FIT import, and keeps out what was removed', async () => {
    await db().rides.put({ id: 'r1', startedAt: at(8), simulated: false } as unknown as RideSummary)
    await db().activities.put({ id: 'act-1', startedAt: at(7) + 10_000, sport: 'running', subSport: null, name: 'Morning run', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 170, hrLoad: 48, trainingEffect: null, garminLoad: null, device: null, fileName: 'run.fit', source: 'fit', group: 'run' })
    respond([icu('i1', at(7)), icu('ride', at(8), { type: 'Ride' }), icu('i3', at(12))])
    await syncIntervalsActivities(NOW)
    expect(await db().activities.get('act-1')).toMatchObject({ externalId: 'i1', icuLoad: 52, hrLoad: 48 })
    expect(await db().activities.get('icu-ride')).toBeUndefined()
    expect(await db().activities.get('icu-i3')).toBeTruthy()

    await removeActivity((await db().activities.get('icu-i3'))!)
    await syncIntervalsActivities(NOW + 60_000)
    expect(await db().activities.get('icu-i3')).toBeUndefined()
  })
})

describe('a ride already in the history without power', () => {
  it('takes intervals.icu’s load for it, and a ride with power keeps its own', async () => {
    await db().rides.bulkPut([
      { id: 'hr-only', startedAt: at(8), simulated: false, tss: null } as unknown as RideSummary,
      { id: 'power', startedAt: at(12), simulated: false, tss: 70 } as unknown as RideSummary,
    ])
    respond([icu('a', at(8) + 20_000, { type: 'Ride', icu_training_load: 44 }), icu('b', at(12), { type: 'Ride', icu_training_load: 90 })])
    await syncIntervalsActivities(NOW)
    expect(await db().rides.get('hr-only')).toMatchObject({ icuLoad: 44 })
    expect((await db().rides.get('power'))!.icuLoad).toBeUndefined()
    // and the synced copies don't go in twice
    expect(await db().activities.count()).toBe(0)
  })

  it('takes it from a watch recording of the same ride started minutes apart, never from a run alongside it', async () => {
    await db().rides.bulkPut([
      { id: 'watched', startedAt: at(8), movingS: 3600, simulated: false, tss: null } as unknown as RideSummary,
      { id: 'ran-over', startedAt: at(12), movingS: 3600, simulated: false, tss: null } as unknown as RideSummary,
    ])
    respond([
      icu('w', at(8) - 180_000, { type: 'VirtualRide', moving_time: 3900, icu_training_load: 61 }),
      icu('r', at(12) + 600_000, { type: 'Run', moving_time: 2400, icu_training_load: 38 }),
    ])
    await syncIntervalsActivities(NOW)
    expect(await db().rides.get('watched')).toMatchObject({ icuLoad: 61 })
    expect((await db().rides.get('ran-over'))!.icuLoad).toBeUndefined()
  })
})

describe('syncIfOn', () => {
  it('goes over the whole year once for climbing and power on a device that synced before they were kept, then two weeks', async () => {
    respond([icu('r', at(7), { type: 'Ride', total_elevation_gain: 410 })])
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: true } })
    // a sync from before: its time kept, but not that it kept the detail
    await db().kv.put({ key: 'intervals.activities.lastSync', value: { added: 1, updated: 0, removed: 0, fromStrava: 0, at: NOW - 3_600_000 } })
    await syncIfOn(NOW)
    expect(asked()[0]!.oldest).toBe('2026-01-01')
    expect(await db().activities.get('icu-r')).toMatchObject({ climbM: 410 })
    invoke.mockClear()
    await syncIfOn(NOW + 60_000)
    expect(asked()).toEqual([{ oldest: addDays(today, -RESYNC_DAYS), newest: today }])
  })

  it('does nothing until the rider turns it on', async () => {
    respond([icu('i1', at(7))])
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: false } })
    expect(await syncIfOn(NOW)).toBeNull()
    expect(invoke).not.toHaveBeenCalled()
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: true } })
    expect(await syncIfOn(NOW)).toMatchObject({ added: 1 })
  })

  it('does nothing without intervals.icu set up, and swallows a failure for the next try', async () => {
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: true } })
    invoke.mockImplementation(async (channel: string) => (channel === 'intervals.status' ? { configured: false } : { activities: [], fromStrava: 0 }))
    expect(await syncIfOn(NOW)).toBeNull()
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'intervals.status') return { configured: true }
      throw new Error('offline')
    })
    expect(await syncIfOn(NOW)).toBeNull()
  })
})

describe('the climbing back-fill, three years back', () => {
  const DAY = 86_400_000
  /** A 70.3 a year and a half ago, before CrankHog's first sync: never brought in. */
  const raceDay = NOW - 540 * DAY
  const old = [
    icu('s', raceDay, { type: 'OpenWaterSwim', moving_time: 2400, elapsed_time: 2460 }),
    icu('b', raceDay + 2_700_000, { type: 'Ride', distance: 90_000, moving_time: 10_080, elapsed_time: 10_186, total_elevation_gain: 760 }),
    icu('r', raceDay + 2_700_000 + 10_186_000 + 300_000, { type: 'Run', distance: 21_100, moving_time: 7200 }),
  ]
  /** intervals.icu: the old race in the range that holds it, nothing else; every range asked for. */
  const asked: { oldest: string; newest: string }[] = []
  const withOldRace = (fail = false) =>
    invoke.mockImplementation(async (channel: string, req: { oldest: string; newest: string }) => {
      if (channel === 'intervals.status') return { configured: true }
      asked.push(req)
      // the back-fill's pages from before this year fail; the sync's own (the year, from January) go through
      if (fail && req.newest < '2026-01-01') throw new Error('offline')
      const inRange = old.filter((a) => a.start_date.slice(0, 10) >= req.oldest && a.start_date.slice(0, 10) <= req.newest)
      return { activities: inRange, fromStrava: 0 }
    })

  beforeEach(() => {
    asked.length = 0
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: true } })
  })

  it('runs once after a sync, bringing in a past triathlon’s legs and filling in a FIT import’s climbing', async () => {
    withOldRace()
    await db().activities.put({ id: 'act-fit', startedAt: raceDay + 2_700_000 + 30_000, sport: 'cycling', subSport: null, name: 'Race', movingS: 10_080, distanceM: 90_000, avgHr: 150, maxHr: 165, hrLoad: 140, trainingEffect: null, garminLoad: null, device: null, source: 'fit' })
    await syncIfOn(NOW)
    // the sync's own range (the first one: the year since January, in pieces), then 13 pages of 90 days
    expect(asked.length).toBe(chunkDays(addDays(today, -fullLookbackDays(NOW)), today).length + 13)
    expect((await db().activities.get('act-fit'))!).toMatchObject({ climbM: 760, elapsedS: 10_186, name: 'Race', source: 'fit' })
    // the bike was here already (the FIT import), so only the swim and the run come in
    expect((await db().activities.toArray()).map((a) => a.id).sort()).toEqual(['act-fit', 'icu-r', 'icu-s'])
    expect((await db().kv.get(CLIMB_BACKFILL_KEY))?.value).toBe(NOW)
    asked.length = 0
    await syncIfOn(NOW + 3_600_000)
    expect(asked.length).toBe(1)
  })

  it('tries again after the next sync when it failed', async () => {
    withOldRace(true)
    expect(await syncIfOn(NOW)).not.toBeNull()
    expect(await db().kv.get(CLIMB_BACKFILL_KEY)).toBeUndefined()
    withOldRace()
    asked.length = 0
    await syncIfOn(NOW + 3_600_000)
    expect(await db().kv.get(CLIMB_BACKFILL_KEY)).toBeDefined()
    expect((await db().activities.toArray()).map((a) => a.id).sort()).toEqual(['icu-b', 'icu-r', 'icu-s'])
  })
})

describe('how far back a sync looks', () => {
  const DAY = 86_400_000
  const last = (at: number) => ({ added: 0, updated: 0, removed: 0, fromStrava: 0, at })

  it('looks back to the year in review’s start the first time and when turned on, and two weeks, or to the last sync, after', () => {
    expect(lookbackDays(undefined, NOW)).toBe(fullLookbackDays(NOW))
    expect(lookbackDays(last(NOW - 3_600_000), NOW)).toBe(14)
    expect(lookbackDays(last(NOW - 3_600_000), NOW, true)).toBe(fullLookbackDays(NOW))
    // CrankHog shut for three weeks: back to the day before the last sync
    expect(lookbackDays(last(NOW - 20.5 * DAY), NOW)).toBe(22)
    expect(lookbackDays(last(NOW - 200 * DAY), NOW)).toBe(90)
  })

  it('goes back to the first of January (never less than 90 days), and over last year in early January', () => {
    expect(addDays(today, -fullLookbackDays(NOW))).toBe('2026-01-01')
    // a summer's day, the clocks gone forward since January: still the first
    const july = new Date(2026, 6, 1, 0, 30).getTime()
    expect(addDays(dateKey(july), -fullLookbackDays(july))).toBe('2026-01-01')
    expect(fullLookbackDays(new Date(2026, 1, 10, 12).getTime())).toBe(90)
    const jan5 = new Date(2027, 0, 5, 12).getTime()
    expect(addDays(dateKey(jan5), -fullLookbackDays(jan5)) <= '2026-01-01').toBe(true)
  })

  it('asks in pieces of at most 92 days, end to end', () => {
    const parts = chunkDays('2026-01-01', '2026-11-18')
    expect(parts[0]![0]).toBe('2026-01-01')
    expect(parts.at(-1)![1]).toBe('2026-11-18')
    for (let i = 0; i < parts.length; i++) {
      const [a, b] = parts[i]!
      expect((Date.parse(b) - Date.parse(a)) / DAY).toBeLessThanOrEqual(92)
      if (i > 0) expect(a).toBe(addDays(parts[i - 1]![1], 1))
    }
    expect(chunkDays('2026-11-04', '2026-11-18')).toEqual([['2026-11-04', '2026-11-18']])
  })

  it('brings in the year when the rider turns it on, though it has synced before', async () => {
    respond([])
    // the three-year climbing back-fill done already, so only the sync asks
    await db().kv.put({ key: CLIMB_BACKFILL_KEY, value: 1 })
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: true } })
    await syncIntervalsActivities(Date.now())
    settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: false } })
    const stop = startActivitySync()
    try {
      invoke.mockClear()
      settingsStore.setState({ ...settingsStore.getState(), intervalsSync: { activities: true } })
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('intervals.activities', expect.anything()))
      await vi.waitFor(() => expect(asked().at(-1)!.newest).toBe(dateKey(Date.now())))
      expect(asked()[0]!.oldest).toBe(addDays(dateKey(Date.now()), -fullLookbackDays(Date.now())))
    } finally {
      stop()
    }
  })
})

describe('the rider’s own copies, for the AI alone', () => {
  const garminRow = (): OtherActivity => ({ id: 'garmin-1', startedAt: at(7), sport: 'Run', subSport: null, name: 'Boston Running', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 170, hrLoad: 50, trainingEffect: null, garminLoad: null, device: 'Forerunner 965', source: 'garmin', group: 'run', garminId: '1' })

  it('keeps an uploaded file’s activity off the calendar, where only an AI without Garmin’s reads it', async () => {
    await db().activities.put(garminRow())
    respond([icu('up', at(7), { source: 'UPLOAD', name: 'River loop' })])
    await syncIntervalsActivities(NOW)
    expect((await db().activities.toArray()).map((a) => a.id)).toEqual(['garmin-1'])
    // fitness and friends go by Garmin's row, or none
    expect((await otherActivities(0)).map((a) => a.id)).toEqual(['garmin-1'])
    expect(await otherActivities(0, { garmin: false })).toEqual([])
    expect((await otherActivities(0, { garmin: false, copies: true })).map((a) => a.name)).toEqual(['River loop'])
  })

  it('drops a copy once the activity is gone from intervals.icu, and never doubles a file imported here', async () => {
    await db().activities.put(garminRow())
    respond([icu('up', at(7), { source: 'UPLOAD' })])
    await syncIntervalsActivities(NOW)
    await db().activities.put({ ...garminRow(), id: 'act-1', source: 'fit', sport: 'running', garminId: undefined })
    expect((await otherActivities(0, { garmin: false, copies: true })).map((a) => a.id)).toEqual(['act-1'])
    respond([])
    await syncIntervalsActivities(NOW + 60_000)
    expect(await ownCopies()).toEqual([])
  })
})
