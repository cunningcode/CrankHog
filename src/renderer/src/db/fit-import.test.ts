import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { finalizeRide } from '@core/ride/finalize'
import type { RideRecord } from '@core/ride/recorder'
import { db } from './db'
import { importFitFiles, rideName } from './fit-import'

const T0 = Date.UTC(2026, 8, 12, 5, 10, 0)
const records: RideRecord[] = Array.from({ length: 1200 }, (_, t) => ({
  t, ts: T0 + (t + 1) * 1000, power: 180 + (t % 40), cadence: 90, hr: 135, speed: 9, distance: t * 9, altitude: null, grade: null,
  targetW: null, lrBalance: null, coreTemp: null, skinTemp: null, smo2: null, lap: 0, rr: [],
}))
const fitBytes = (recs: RideRecord[] = records) =>
  finalizeRide({ rideId: 'src', name: 'Tempo', kind: 'free', simulated: false, startedAt: T0, athlete: { ftpW: 250, weightKg: 75 }, records: recs, utcOffsetMin: 0, softwareVersion: 10, now: T0 }).fit!

/** The same ride, synced from intervals.icu before its file came in. */
const twin = (icuLoad: number | null) =>
  db().activities.put({ id: 'icu-9', startedAt: T0 + 20_000, sport: 'Ride', subSport: null, name: 'Morning ride', movingS: 1200, distanceM: 10_800, avgHr: 135, maxHr: 150, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals', group: 'ride', icuLoad, externalId: '9' })

beforeEach(async () => {
  await db().delete()
  await db().open()
})

describe('importFitFiles', () => {
  it('imports a ride with full metrics, then skips it as a duplicate', async () => {
    const r1 = await importFitFiles([{ name: 'garmin-export.fit', bytes: fitBytes() }])
    expect(r1.skipped).toEqual([])
    expect(r1.imported).toHaveLength(1)
    const ride = (await db().rides.get(r1.imported[0]!.rideId))!
    expect(ride).toMatchObject({ kind: 'free', simulated: false, startedAt: T0, movingS: 1200, imported: { fileName: 'garmin-export.fit' } })
    expect(ride.np).toBeGreaterThan(195)
    expect(ride.fit).toBeUndefined() // nothing re-exported
    expect((await db().rideStreams.get(ride.id))!.length).toBe(1200)

    const r2 = await importFitFiles([{ name: 'copy.fit', bytes: fitBytes() }])
    expect(r2.imported).toEqual([])
    expect(r2.skipped[0]!.reason).toMatch(/Already in your history/)
  })

  it('takes the place of the same ride synced from intervals.icu, keeping its load when the file has no power', async () => {
    await twin(48)
    const noPower = records.map((r) => ({ ...r, power: null }))
    const r = await importFitFiles([{ name: 'hr-only.fit', bytes: fitBytes(noPower) }])
    const ride = (await db().rides.get(r.imported[0]!.rideId))!
    expect(ride.tss).toBeNull()
    expect(ride.icuLoad).toBe(48)
    expect(await db().activities.get('icu-9')).toBeUndefined()
  })

  it('takes the place of the same ride brought in from Garmin Connect, so it counts once', async () => {
    await db().activities.put({ id: 'garmin-9', startedAt: T0 + 30_000, sport: 'Ride', subSport: null, name: 'Morning ride', movingS: 1200, distanceM: 10_800, avgHr: 135, maxHr: 150, hrLoad: 30, trainingEffect: null, garminLoad: null, device: 'Edge 840', source: 'garmin', group: 'ride', garminId: '9' })
    await importFitFiles([{ name: 'power.fit', bytes: fitBytes() }])
    expect(await db().activities.get('garmin-9')).toBeUndefined()
  })

  it('keeps its own TSS when the file has power', async () => {
    await twin(48)
    const r = await importFitFiles([{ name: 'power.fit', bytes: fitBytes() }])
    const ride = (await db().rides.get(r.imported[0]!.rideId))!
    expect(ride.tss).toBeGreaterThan(0)
    expect(ride.icuLoad).toBeUndefined()
    expect(await db().activities.count()).toBe(0)
  })

  it('reports unreadable files instead of throwing', async () => {
    const r = await importFitFiles([{ name: 'junk.fit', bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) }])
    expect(r.skipped).toEqual([{ name: 'junk.fit', reason: 'Not a readable FIT file.' }])
  })

  it('keeps CrankHog file names and names other rides by time of day', () => {
    expect(rideName('2026-09-29 0712 - Sweet Spot 3x15.fit', true, T0)).toBe('Sweet Spot 3x15')
    expect(rideName('12345_ACTIVITY.fit', false, new Date(2026, 8, 12, 7, 0).getTime())).toBe('Morning ride')
  })
})
