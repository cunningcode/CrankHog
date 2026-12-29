import 'fake-indexeddb/auto'
import { gunzipSync, strFromU8 } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordsToStreams } from '@core/ride/streams'
import type { RideRecord } from '@core/ride/recorder'
import type { ActivityPush, PublishHow } from '@core/community/activity'
import { garminShapeOf, readGarminShare, type SportSharePush } from '@core/community/garmin-share'
import type { GarminDetail } from '../plan/garmin-detail'
import { DEFAULT_SHARE, type SharePrefs } from '@core/community/share'
import type { ProfilePush } from '@cloud/community'
import { db } from '../db/db'
import { decodeStreams } from '../db/backup'
import { publishCommunity } from './publish'

const now = new Date(2026, 11, 10, 12).getTime()
const ride = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: `Ride ${id}`, kind: 'free', simulated: false, startedAt: now - 86_400_000, endedAt: now, movingS: 3600, elapsedS: 3600, distanceM: 30_000, elevationGainM: 120, kj: 700, tss: 60, avgPower: 200, np: 210, intensityFactor: 0.84, wkg: 2.5, avgHr: 140, maxHr: 170, hrZonesS: [1, 2], powerZonesS: [3, 4], mmp: [{ durationS: 5, watts: 600 }], laps: [{ index: 0, avgHr: 141, maxHr: 160, avgPower: 200 }], athlete: { ftpW: 250, weightKg: 80, maxHr: 190 }, notes: 'legs ok', rpe: 6, debrief: 'Solid.', fit: { fileName: 'a.fit', path: '/Users/ray/a.fit', bytes: 1 }, uploads: { strava: { status: 'done' } }, workoutJson: '{}', createdAt: 1, updatedAt: 1, ...extra,
})
const records = (n: number): RideRecord[] => Array.from({ length: n }, (_, t) => ({ t, ts: t * 1000, power: 100 + (t % 2) * 100, cadence: 90, hr: 140, speed: 9, distance: t * 9, altitude: null, grade: null, targetW: null, lrBalance: null, coreTemp: null, skinTemp: null, smo2: null, lap: 0, rr: [0.43], lat: 51.5, lon: -0.1 }))

const profile: ProfilePush = { displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: true, status: null, card: null }

function fakes() {
  const published = new Map<string, ActivityPush>()
  const sports = new Map<string, SportSharePush>()
  const blobs = new Map<string, Uint8Array>()
  /** Garmin ids the database won't write any more (an activity it no longer holds), as its guard skips them. */
  const refused = new Set<string>()
  return {
    published,
    sports,
    blobs,
    refused,
    client: {
      saveProfile: vi.fn(async (p: ProfilePush) => ({ ...p, userId: 'me', friendCode: 'ABCDEFGH' })),
      // as Postgres does: an upsert that hits one row twice in a statement is refused, and nothing in it goes up; `keep`
      // goes up only where nothing is, `refresh` only over the same kind of row
      publish: vi.fn(async (acts: ActivityPush[], how: PublishHow = 'upsert') => {
        if (new Set(acts.map((a) => a.rideId)).size < acts.length) throw new Error('21000: ON CONFLICT DO UPDATE command cannot affect row a second time')
        const written: string[] = []
        acts.forEach((a) => {
          const had = published.get(a.rideId)
          if ((how === 'keep' && had) || (how === 'refresh' && had?.kind !== a.kind) || refused.has(a.rideId)) return
          published.set(a.rideId, a)
          written.push(a.rideId)
        })
        return written
      }),
      unpublish: vi.fn(async (ids: string[]) => void ids.forEach((id) => published.delete(id))),
      // never Garmin's totals, which answer to Activities from Garmin
      unpublishSynced: vi.fn(async () => void [...published].forEach(([id, a]) => a.kind === 'synced' && !id.startsWith('garmin-') && published.delete(id))),
      // as the client does: every Garmin row, full or totals, and every other sport, with the copies they name
      unpublishGarmin: vi.fn(async () => {
        for (const [id, a] of [...published]) {
          if ((a.kind === 'synced' || a.kind === 'garmin') && id.startsWith('garmin-')) {
            if (a.streamsPath) blobs.delete(a.streamsPath)
            published.delete(id)
          }
        }
        for (const [id, x] of [...sports]) {
          if (!id.startsWith('garmin-')) continue
          if (x.path) blobs.delete(x.path)
          sports.delete(id)
        }
      }),
      publishSports: vi.fn(async (rows: SportSharePush[]) => {
        const written = rows.filter((r) => !refused.has(r.shareId))
        written.forEach((r) => sports.set(r.shareId, r))
        return written.map((r) => r.shareId)
      }),
      unpublishSessions: vi.fn(async () => void [...sports.keys()].forEach((id) => id.startsWith('own-') && sports.delete(id))),
      unpublishSports: vi.fn(async (ids: string[]) => void ids.forEach((id) => sports.delete(id))),
      // as the client does: the rider's Garmin rows still showing something, with what they were made under
      garminRows: vi.fn(async () => [
        ...[...published.values()].filter((a) => a.kind === 'garmin' && (a.streamsPath || a.avgHr !== null)).map((a) => ({ id: a.rideId, shape: a.garminShape ?? null, copy: !!a.streamsPath, hr: a.avgHr !== null })),
        ...[...sports.values()].filter((x) => x.path).map((x) => ({ id: x.shareId, shape: x.shape ?? null, copy: true, hr: false })),
      ]),
      // rows left as their cards under the shape now, then the copies go; nothing put up
      dropGarminCopies: vi.fn(async (ids: string[], shape: number, noHr: boolean) => {
        const orphans: string[] = []
        for (const id of ids) {
          const a = published.get(id)
          const x = sports.get(id)
          // a row the database won't change any more goes altogether
          if (refused.has(id)) {
            if (a?.kind === 'garmin' && published.delete(id)) orphans.push(id)
            if (x && sports.delete(id)) orphans.push(id)
          } else {
            if (a?.kind === 'garmin') published.set(id, { ...a, streamsPath: null, garminShape: shape, ...(noHr ? { avgHr: null } : {}) })
            if (x) sports.set(id, { ...x, path: null, shape })
          }
          blobs.delete(`community/${id}.json.gz`)
        }
        return orphans
      }),
    },
    store: {
      put: vi.fn(async (path: string, bytes: Uint8Array) => void blobs.set(path, bytes)),
      remove: vi.fn(async (paths: string[]) => void paths.forEach((p) => blobs.delete(p))),
    },
  }
}

/** `joinedAt`: when the rider made their account (by default today: a rider new to Community). */
const run = (f: ReturnType<typeof fakes>, prefs: SharePrefs = DEFAULT_SHARE, p: ProfilePush = profile, syncedRides = true, joinedAt: number | null = now) =>
  publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => p, prefs: () => prefs, syncedRides: () => syncedRides, joinedAt: async () => joinedAt, now: () => now })

const chartsOf = (f: ReturnType<typeof fakes>, rideId: string) => decodeStreams(JSON.parse(strFromU8(gunzipSync(f.blobs.get(`community/${rideId}.json.gz`)!))))

beforeEach(async () => {
  await db().delete()
  await db().open()
})

describe('publishing to the feed', () => {
  it('by default sends the whole ride page and its charts, never file paths, uploads or positions', async () => {
    await db().rides.bulkPut([ride('a'), ride('sim', { simulated: true }), ride('old', { startedAt: now - 120 * 86_400_000 })] as never)
    await db().rideStreams.put(recordsToStreams('a', records(600)))
    const f = fakes()
    expect(await run(f)).toEqual({ published: 1, removed: 0 })
    expect(f.client.saveProfile).toHaveBeenCalledWith(profile)
    const a = f.published.get('a')!
    expect(a).toEqual(expect.objectContaining({ name: 'Ride a', avgPower: 200, avgHr: 140, climbM: 120, streamsPath: 'community/a.json.gz' }))
    expect(a.powerTrace).toHaveLength(60)
    expect(a.detail).toEqual(expect.objectContaining({ laps: [expect.objectContaining({ avgHr: 141 })], mmp: [{ durationS: 5, watts: 600 }], notes: 'legs ok', rpe: 6, debrief: 'Solid.', intensityFactor: 0.84 }))
    for (const k of ['id', 'fit', 'uploads', 'workoutJson', 'createdAt', 'simulated']) expect(a.detail).not.toHaveProperty(k)
    const charts = chartsOf(f, 'a')
    expect(charts.length).toBe(600)
    expect(Array.from(charts.power.slice(0, 2))).toEqual([100, 200])
    expect(Array.from(charts.hr.slice(0, 1))).toEqual([140])
    expect(charts.lat).toBeUndefined()
    expect(charts.rr).toHaveLength(0)
  })

  it('leaves out what the rider turned off', async () => {
    await db().rides.put(ride('a') as never)
    await db().rideStreams.put(recordsToStreams('a', records(60)))
    const f = fakes()
    await run(f, { details: true, charts: true, heartRate: false, ftpWeight: false, notes: false })
    const a = f.published.get('a')!
    expect(a).toEqual(expect.objectContaining({ avgHr: null, ftpW: null, weightKg: null }))
    expect(a.detail).toEqual(expect.objectContaining({ avgHr: null, maxHr: null, hrZonesS: [], wkg: null, intensityFactor: null, athlete: { ftpW: 0, weightKg: 0 }, laps: [expect.objectContaining({ avgHr: null })] }))
    expect(a.detail).not.toHaveProperty('notes')
    expect(a.detail).not.toHaveProperty('debrief')
    expect(chartsOf(f, 'a').hr).toHaveLength(0)

    // charts and details off: the feed card only, and the copy of the charts goes
    await run(f, { details: false, charts: false, heartRate: false, ftpWeight: false, notes: false })
    expect(f.published.get('a')).toEqual(expect.objectContaining({ detail: null, streamsPath: null }))
    expect(f.blobs.size).toBe(0)
  })

  it('puts rides synced from intervals.icu up as totals only, under their kind of ride, never in the feed', async () => {
    const synced = (id: string, extra: Record<string, unknown> = {}) => ({ id, startedAt: now - 2 * 86_400_000, sport: 'GravelRide', subSport: null, name: 'Loop round Little Elm', movingS: 5400, distanceM: 48_000.4, avgHr: 150, maxHr: 175, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals', group: 'ride', icuLoad: 90, externalId: id, climbM: 512.6, avgW: 190, npW: 220, eftpW: 270, indoor: false, ...extra })
    await db().activities.bulkPut([
      synced('icu-1'),
      // a run, a manual entry, and one too old: not rides synced from intervals.icu, or out of the window
      synced('icu-run', { sport: 'Run', group: 'run' }),
      synced('man-1', { source: 'manual' }),
      synced('icu-old', { startedAt: now - 120 * 86_400_000 }),
    ] as never)
    const f = fakes()
    expect(await run(f)).toEqual({ published: 1, removed: 0 })
    // under an id that is its start, never intervals.icu's own (that opens the activity there)
    const id = `synced-${now - 2 * 86_400_000}`
    expect(f.published.get(id)).toEqual({
      rideId: id,
      startedAt: now - 2 * 86_400_000,
      name: 'Gravel ride',
      kind: 'synced',
      movingS: 5400,
      distanceM: 48_000,
      climbM: 513,
      kj: 0,
      tss: null,
      avgPower: null,
      np: null,
      avgHr: null,
      ftpW: null,
      weightKg: null,
      powerTrace: null,
      detail: null,
      streamsPath: null,
      extras: null,
    })
    // nothing again while it's the same; gone here (or kept back), gone there
    expect(await run(f)).toEqual({ published: 0, removed: 0 })
    await run(f, DEFAULT_SHARE, profile, false)
    expect(f.published.has(id)).toBe(false)
    await run(f)
    expect(f.published.has(id)).toBe(true)
    await db().activities.delete('icu-1')
    expect(await run(f)).toEqual({ published: 0, removed: 1 })
    expect(f.published.size).toBe(0)
  })

  it('puts up one of two synced rides that started the same second, the longer, and everything else with it', async () => {
    const at = now - 2 * 86_400_000
    const one = (id: string, movingS: number) => ({ id, startedAt: at, sport: 'Ride', subSport: null, name: 'Ride', movingS, distanceM: 30_000, avgHr: null, maxHr: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals', group: 'ride', externalId: id })
    await db().activities.bulkPut([one('icu-a', 3600), one('icu-b', 5400)] as never)
    await db().rides.put(ride('r') as never)
    const f = fakes()
    expect(await run(f)).toEqual({ published: 2, removed: 0 })
    expect(f.published.get(`synced-${at}`)?.movingS).toBe(5400)
    expect(f.published.has('r')).toBe(true)
    // and nothing again next time
    expect(await run(f)).toEqual({ published: 0, removed: 0 })
  })

  it('takes every synced ride down when kept back, even ones another device put up, once each time', async () => {
    const f = fakes()
    // another device put two up; this one (a cleared web app, say) never published any
    for (const t of [1, 2]) f.published.set(`synced-${t}`, { rideId: `synced-${t}`, kind: 'synced' } as ActivityPush)
    await db().rides.put(ride('a') as never)
    await run(f, DEFAULT_SHARE, profile, false)
    expect(f.client.unpublishSynced).toHaveBeenCalledTimes(1)
    expect([...f.published.keys()]).toEqual(['a'])
    // once: the next pass while it's still off asks nothing more of the server
    await run(f, DEFAULT_SHARE, profile, false)
    expect(f.client.unpublishSynced).toHaveBeenCalledTimes(1)
    // on and off again takes them down again
    await run(f)
    await run(f, DEFAULT_SHARE, profile, false)
    expect(f.client.unpublishSynced).toHaveBeenCalledTimes(2)
  })

  it('takes every Garmin total down when Rides from Garmin goes off, even ones another device put up, and leaves intervals.icu’s', async () => {
    const f = fakes()
    f.published.set('garmin-1', { rideId: 'garmin-1', kind: 'synced', name: 'Ride · Garmin Edge 840' } as ActivityPush)
    f.published.set('synced-2', { rideId: 'synced-2', kind: 'synced', name: 'Gravel ride' } as ActivityPush)
    const garminOff = () => publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, syncedRides: () => true, garminRides: () => false, joinedAt: async () => now, now: () => now })
    await garminOff()
    expect(f.client.unpublishGarmin).toHaveBeenCalledTimes(1)
    expect(f.client.unpublishSynced).not.toHaveBeenCalled()
    expect([...f.published.keys()]).toEqual(['synced-2'])
    await garminOff()
    expect(f.client.unpublishGarmin).toHaveBeenCalledTimes(1)
  })

  it('puts rides too old for the feed up as totals only, for the crew race hours, never over a ride up in full', async () => {
    const day = 86_400_000
    await db().rides.bulkPut([
      ride('recent'),
      ride('older', { startedAt: now - 50 * day }),
      // simulated, too short, or past the hours' reach: not at all
      ride('older-sim', { startedAt: now - 50 * day, simulated: true }),
      ride('older-short', { startedAt: now - 50 * day, movingS: 30 }),
      ride('ancient', { startedAt: now - 120 * day }),
    ] as never)
    const f = fakes()
    expect(await run(f)).toEqual({ published: 2, removed: 0 })
    expect([...f.published.keys()].sort()).toEqual(['older', 'recent'])
    expect(f.published.get('older')).toEqual({
      rideId: 'older',
      startedAt: now - 50 * day,
      name: 'Ride',
      kind: 'older',
      movingS: 3600,
      distanceM: 30_000,
      climbM: 120,
      kj: 0,
      tss: null,
      avgPower: null,
      np: null,
      avgHr: null,
      ftpW: null,
      weightKg: null,
      powerTrace: null,
      detail: null,
      streamsPath: null,
      extras: null,
    })
    expect(f.client.publish).toHaveBeenCalledWith([expect.objectContaining({ rideId: 'older' })], 'keep')
    expect(f.blobs.has('community/older.json.gz')).toBe(false)
    // nothing again while it's the same; deleted here, gone there
    expect(await run(f)).toEqual({ published: 0, removed: 0 })
    await db().rides.delete('older')
    expect(await run(f)).toEqual({ published: 0, removed: 1 })
    expect(f.published.has('older')).toBe(false)
  })

  it('keeps an existing rider to the feed’s five weeks but for rides from before they made their account, synced ones too', async () => {
    const day = 86_400_000
    await db().rides.bulkPut([ride('before', { startedAt: now - 50 * day }), ride('after', { startedAt: now - 38 * day })] as never)
    const synced = (id: string, startedAt: number) => ({ id, startedAt, sport: 'Ride', subSport: null, name: 'Out and back', movingS: 3600, distanceM: 30_000, source: 'intervals', group: 'ride', externalId: id, climbM: 200 })
    await db().activities.bulkPut([synced('icu-before', now - 50 * day), synced('icu-after', now - 38 * day), synced('icu-recent', now - 3 * day)] as never)
    const f = fakes()
    // an account made six weeks ago: a duel or challenge since then never sees a ride that wasn't up before
    await run(f, DEFAULT_SHARE, profile, true, now - 42 * day)
    expect([...f.published.keys()].sort()).toEqual(['before', `synced-${now - 50 * day}`, `synced-${now - 3 * day}`])
    // not known (a blip): the feed's five weeks only
    const g = fakes()
    await db().syncState.clear()
    await run(g, DEFAULT_SHARE, profile, true, null)
    expect([...g.published.keys()]).toEqual([`synced-${now - 3 * day}`])
  })

  it('sends an older ride’s totals again when they change, only over its own totals row', async () => {
    const day = 86_400_000
    await db().rides.put(ride('older', { startedAt: now - 50 * day }) as never)
    const f = fakes()
    await run(f)
    await db().rides.update('older', { movingS: 4000 })
    f.client.publish.mockClear()
    expect(await run(f)).toEqual({ published: 1, removed: 0 })
    expect(f.client.publish).toHaveBeenCalledWith([expect.objectContaining({ rideId: 'older', movingS: 4000 })], 'refresh')
    expect(f.published.get('older')?.movingS).toBe(4000)
    // a full ride another device put up under it stays as it is
    f.published.set('older', { ...f.published.get('older')!, kind: 'free', name: 'Ride older', avgPower: 200 })
    await db().rides.update('older', { movingS: 4100 })
    await run(f)
    expect(f.published.get('older')).toEqual(expect.objectContaining({ kind: 'free', avgPower: 200, movingS: 4000 }))
  })

  it('leaves a ride that went up in full as it is once it’s too old for the feed, from this device or a new one', async () => {
    const day = 86_400_000
    await db().rides.put(ride('a', { startedAt: now - 2 * day }) as never)
    const f = fakes()
    // an account made the day after the ride: it went up in full as a recent ride
    const joinedAt = async () => now - day
    await run(f)
    expect(f.published.get('a')?.kind).toBe('free')
    // seven weeks on, on this device: it went up in full from here, so nothing goes
    f.client.publish.mockClear()
    await publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, joinedAt, now: () => now + 47 * day })
    expect(f.client.publish).not.toHaveBeenCalled()
    // a device with no record of it (a new Mac, the iPhone) offers its totals, which never take the full ride's place
    await db().syncState.clear()
    await publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, joinedAt, now: () => now + 47 * day })
    expect(f.client.publish).toHaveBeenCalledWith([expect.objectContaining({ rideId: 'a', kind: 'older' })], 'keep')
    expect(f.published.get('a')).toEqual(expect.objectContaining({ kind: 'free', name: 'Ride a', avgPower: 200 }))
  })

  it('sends nothing the second time, then only what changed, and takes deleted rides off', async () => {
    await db().rides.bulkPut([ride('a'), ride('b')] as never)
    await db().rideStreams.put(recordsToStreams('b', records(60)))
    const f = fakes()
    await run(f)
    f.client.publish.mockClear()
    f.client.saveProfile.mockClear()
    expect(await run(f)).toEqual({ published: 0, removed: 0 })
    expect(f.client.saveProfile).not.toHaveBeenCalled()

    await db().rides.update('a', { name: 'Renamed' })
    await db().rides.delete('b')
    expect(await run(f, DEFAULT_SHARE, { ...profile, shareRides: false })).toEqual({ published: 1, removed: 1 })
    expect(f.published.get('a')?.name).toBe('Renamed')
    expect(f.published.has('b')).toBe(false)
    expect(f.blobs.has('community/b.json.gz')).toBe(false)
    expect(f.client.saveProfile).toHaveBeenCalledWith(expect.objectContaining({ shareRides: false }))
  })

  it('puts the rides up even when the cloud refuses the profile card, and tries the card again next time', async () => {
    await db().rides.put(ride('a') as never)
    const f = fakes()
    const card = { v: 1 } as unknown as NonNullable<ProfilePush['card']>
    f.client.saveProfile.mockImplementation(async (p: ProfilePush) => {
      if (p.card) throw new Error('profile card too big')
      return { ...p, userId: 'me', friendCode: 'ABCDEFGH' }
    })
    expect(await run(f, DEFAULT_SHARE, { ...profile, card })).toEqual({ published: 1, removed: 0 })
    // the second try leaves the card out, so the one already up stays
    expect(f.client.saveProfile).toHaveBeenLastCalledWith(expect.objectContaining({ displayName: 'Ray', card: undefined }))
    expect(f.published.has('a')).toBe(true)
    f.client.saveProfile.mockClear()
    await run(f, DEFAULT_SHARE, { ...profile, card })
    expect(f.client.saveProfile).toHaveBeenCalledWith(expect.objectContaining({ card }))

    // without a card to blame, a failure still stops the publish
    f.client.saveProfile.mockRejectedValue(new Error('offline'))
    await expect(run(f, DEFAULT_SHARE, { ...profile, shareRides: false })).rejects.toThrow('offline')
  })

  it('on a database without avatars, still puts the card up (or takes it down) without the avatar, once', async () => {
    const f = fakes()
    const avatar = { v: 1, outfit: {}, sex: 'male', skin: 'peach', hair: 'brown' } as unknown as NonNullable<ProfilePush['avatar']>
    const card = { v: 1 } as unknown as NonNullable<ProfilePush['card']>
    f.client.saveProfile.mockImplementation(async (p: ProfilePush) => {
      if (p.avatar !== undefined) throw new Error('column "avatar" does not exist')
      return { ...p, userId: 'me', friendCode: 'ABCDEFGH' }
    })
    await run(f, DEFAULT_SHARE, { ...profile, card, avatar })
    expect(f.client.saveProfile).toHaveBeenLastCalledWith(expect.objectContaining({ card, avatar: undefined }))
    // awards turned off: the card still comes down
    f.client.saveProfile.mockClear()
    await run(f, DEFAULT_SHARE, { ...profile, card: null, avatar })
    expect(f.client.saveProfile).toHaveBeenLastCalledWith(expect.objectContaining({ card: null, avatar: undefined }))
    // and nothing changed, nothing is sent again
    f.client.saveProfile.mockClear()
    await run(f, DEFAULT_SHARE, { ...profile, card: null, avatar })
    expect(f.client.saveProfile).not.toHaveBeenCalled()
  })

  it('after a blip, sends the whole profile again next time, avatar and all', async () => {
    const f = fakes()
    const avatar = { v: 1, outfit: { jersey: 'jersey.flames' }, sex: 'male', skin: 'peach', hair: 'brown' } as unknown as NonNullable<ProfilePush['avatar']>
    const card = { v: 1 } as unknown as NonNullable<ProfilePush['card']>
    f.client.saveProfile.mockImplementationOnce(async () => {
      throw new Error('fetch failed')
    })
    await run(f, DEFAULT_SHARE, { ...profile, card, avatar })
    // the second try left the card out, never the avatar
    expect(f.client.saveProfile).toHaveBeenLastCalledWith(expect.objectContaining({ card: undefined, avatar }))
    f.client.saveProfile.mockClear()
    await run(f, DEFAULT_SHARE, { ...profile, card, avatar })
    expect(f.client.saveProfile).toHaveBeenCalledWith(expect.objectContaining({ card, avatar }))
  })
})

describe('Garmin activities for friends', () => {
  const day = 86_400_000
  const start = now - 2 * day
  /** A run (or a ride) Garmin Connect brought in, its files on the server. */
  const garmin = (id: string, extra: Record<string, unknown> = {}) => ({
    id: `garmin-${id}`, startedAt: start, sport: 'Run', subSport: null, name: 'Little Elm Running', movingS: 600, distanceM: 3000, avgHr: 140, maxHr: 165, hrLoad: 20,
    trainingEffect: { aerobic: 3, anaerobic: 1 }, garminLoad: 80, device: 'Forerunner 265', source: 'garmin', group: 'run', garminId: id, climbM: 5, elapsedS: 620, avgW: null, npW: null,
    garmin: { offsetS: -21_600, kcal: 250, hrHist: { lo: 130, s: [300, 300] }, files: { streams: 1, fit: 1 }, rpe: 5 }, ...extra,
  })
  /** Ten minutes north at 5 m/s from somewhere. */
  const detail = (): GarminDetail => {
    const n = 601
    const col = (f: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => f(i))
    return {
      problem: null,
      fit: null,
      streams: { start: start / 1000, t: col((i) => i), length: n, hr: col(() => 140), power: col(() => 210), speed: col(() => 5), bikeCadence: null, runCadence: col(() => 85), swimCadence: null, elevation: col(() => 12), distance: col((i) => i * 5), temperature: null, lat: col((i) => 33.17 + (i * 5) / 111_195), lon: col(() => -96.94), moving: col((i) => i), laps: [] },
    }
  }
  const copyOf = (f: ReturnType<typeof fakes>, id: string) => readGarminShare(JSON.parse(strFromU8(gunzipSync(f.blobs.get(`community/garmin-${id}.json.gz`)!))))
  const points = (c: Float64Array | null | undefined) => (c ? Array.from(c).filter((x) => !Number.isNaN(x)).length : 0)

  const go = (f: ReturnType<typeof fakes>, o: { prefs?: SharePrefs; routes?: { routes: boolean; hideEnds: boolean }; garminOn?: boolean; read?: () => Promise<GarminDetail>; at?: number } = {}) =>
    publishCommunity({
      db: db(),
      client: f.client,
      blobs: f.store,
      profile: async () => profile,
      prefs: () => o.prefs ?? DEFAULT_SHARE,
      syncedRides: () => true,
      garminRides: () => o.garminOn ?? true,
      garminRoutes: () => o.routes ?? { routes: true, hideEnds: true },
      zones: async () => [93, 111, 130, 148, 167],
      garminDetail: o.read ?? (async () => detail()),
      joinedAt: async () => now - 365 * day,
      now: () => o.at ?? now,
    })

  it('puts a ride up as a feed card with its page, and a run on the profile, each credited to Garmin and the device', async () => {
    await db().activities.bulkPut([garmin('1', { sport: 'Ride', group: 'ride', avgW: 205, npW: 215 }), garmin('2', { startedAt: start + 3600_000 })] as never)
    const f = fakes()
    await go(f)
    const ride = f.published.get(`garmin-${start}`)!
    expect(ride).toEqual(expect.objectContaining({ kind: 'garmin', name: 'Ride · Garmin Forerunner 265', avgPower: 205, avgHr: 140, kj: 0, tss: null, streamsPath: `community/garmin-${start}.json.gz` }))
    expect(ride.powerTrace).toHaveLength(60)
    const run = f.sports.get(`garmin-${start + 3600_000}`)!
    expect(run).toEqual(expect.objectContaining({ name: 'Run · Garmin Forerunner 265', sport: 'run', movingS: 600, path: `community/garmin-${start + 3600_000}.json.gz` }))
    // never in activities, where every row counts as a ride
    expect(f.published.has(`garmin-${start + 3600_000}`)).toBe(false)
    const copy = copyOf(f, `${start + 3600_000}`)!
    expect(copy.a).toEqual(expect.objectContaining({ device: 'Forerunner 265', avgHr: 140 }))
    expect(copy.a.garmin).toEqual({ kcal: 250, hrHist: { lo: 130, s: [300, 300] }, rpe: 5 })
    expect(copy.zones).toEqual([93, 111, 130, 148, 167])
    // Hide where I start and finish, on here: 3 km less the ends
    expect(copy.hidden).toBe(500)
    expect(points(copy.streams!.lat)).toBeGreaterThan(300)
    expect(points(copy.streams!.lat)).toBeLessThan(400)
  })

  it('takes the place of a Garmin ride’s totals from before, under the same id, without taking it down', async () => {
    await db().activities.put(garmin('1', { sport: 'Ride', group: 'ride' }) as never)
    const id = `garmin-${start}`
    await db().syncState.put({ id: `#community|synced:${id}`, kind: '#community', key: `synced:${id}`, hash: 'old', rev: 0 })
    const f = fakes()
    f.published.set(id, { rideId: id, kind: 'synced', name: 'Ride · Garmin Forerunner 265' } as ActivityPush)
    await go(f)
    expect(f.published.get(id)?.kind).toBe('garmin')
    expect(f.client.unpublish).not.toHaveBeenCalled()
    expect(await db().syncState.get(`#community|synced:${id}`)).toBeUndefined()
    expect(await db().syncState.get(`#community|garmin:${id}`)).toBeDefined()
  })

  it('sends nothing the second time, then again what a switch changes', async () => {
    await db().activities.put(garmin('1') as never)
    const f = fakes()
    const read = vi.fn(async () => detail())
    await go(f, { read })
    expect(read).toHaveBeenCalledTimes(1)
    f.store.put.mockClear()
    await go(f, { read })
    expect(f.store.put).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledTimes(1)
    // heart rate off: none anywhere
    await go(f, { read, prefs: { ...DEFAULT_SHARE, heartRate: false } })
    const copy = copyOf(f, `${start}`)!
    expect([copy.a.avgHr, copy.a.maxHr, copy.a.garmin.hrHist, copy.zones, copy.streams!.hr]).toEqual([null, null, undefined, null, null])
    expect(f.sports.get(`garmin-${start}`)?.path).toBe(`community/garmin-${start}.json.gz`)
    // charts off: the route alone
    await go(f, { read, prefs: { ...DEFAULT_SHARE, charts: false } })
    expect(copyOf(f, `${start}`)!.streams).toEqual(expect.objectContaining({ hr: null, speed: null, power: null }))
    // a point every 25 m of what's left once the ends are cut
    expect(points(copyOf(f, `${start}`)!.streams!.lat)).toBeGreaterThan(50)
    // notes off: the watch's question goes
    await go(f, { read, prefs: { ...DEFAULT_SHARE, notes: false } })
    expect(copyOf(f, `${start}`)!.a.garmin.rpe).toBeUndefined()
  })

  it('the route switch off takes the routes down and nothing else; Hide where I start and finish off sends the whole track', async () => {
    await db().activities.put(garmin('1') as never)
    const f = fakes()
    await go(f, { routes: { routes: true, hideEnds: false } })
    expect(points(copyOf(f, `${start}`)!.streams!.lat)).toBe(601)
    expect(copyOf(f, `${start}`)!.hidden).toBeNull()
    await go(f, { routes: { routes: false, hideEnds: false } })
    const copy = copyOf(f, `${start}`)!
    expect(copy.streams!.lat).toBeNull()
    expect(copy.streams!.lon).toBeNull()
    expect(copy.streams!.hr).not.toBeNull()
    expect(f.sports.get(`garmin-${start}`)?.path).toBe(`community/garmin-${start}.json.gz`)
  })

  it('the whole page off: the card alone, and the copy comes down', async () => {
    await db().activities.put(garmin('1', { sport: 'Ride', group: 'ride' }) as never)
    const f = fakes()
    await go(f)
    expect(f.blobs.size).toBe(1)
    await go(f, { prefs: { ...DEFAULT_SHARE, details: false } })
    expect(f.published.get(`garmin-${start}`)).toEqual(expect.objectContaining({ kind: 'garmin', streamsPath: null }))
    expect(f.blobs.size).toBe(0)
  })

  it('Activities from Garmin off takes every one down, rows and copies, from any device, once', async () => {
    await db().activities.bulkPut([garmin('1', { sport: 'Ride', group: 'ride' }), garmin('2', { startedAt: start + 3600_000 })] as never)
    const f = fakes()
    await go(f)
    expect(f.published.size + f.sports.size).toBe(2)
    expect(f.blobs.size).toBe(2)
    await go(f, { garminOn: false })
    expect(f.client.unpublishGarmin).toHaveBeenCalledTimes(1)
    expect([f.published.size, f.sports.size, f.blobs.size]).toEqual([0, 0, 0])
    await go(f, { garminOn: false })
    expect(f.client.unpublishGarmin).toHaveBeenCalledTimes(1)
    // and back on, they go up again
    await go(f)
    expect(f.published.size + f.sports.size).toBe(2)
  })

  it('intervals.icu’s and Garmin’s turned off together: both come down', async () => {
    await db().activities.bulkPut([garmin('1', { sport: 'Ride', group: 'ride' }), garmin('2', { startedAt: start + 3600_000 })] as never)
    const f = fakes()
    await go(f)
    await publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, syncedRides: () => false, garminRides: () => false, garminDetail: async () => detail(), joinedAt: async () => now, now: () => now })
    expect(f.client.unpublishSynced).toHaveBeenCalledTimes(1)
    expect(f.client.unpublishGarmin).toHaveBeenCalledTimes(1)
    expect([f.published.size, f.sports.size, f.blobs.size]).toEqual([0, 0, 0])
  })

  it('one gone here (deleted, a CrankHog ride’s twin, Garmin disconnected) comes down, row and copy', async () => {
    await db().activities.bulkPut([garmin('1', { sport: 'Ride', group: 'ride' }), garmin('2', { startedAt: start + 3600_000 })] as never)
    const f = fakes()
    await go(f)
    await db().activities.bulkDelete(['garmin-1', 'garmin-2'])
    const r = await go(f)
    expect(r.removed).toBe(2)
    expect(f.client.unpublish).toHaveBeenCalledWith([`garmin-${start}`, `garmin-${start + 3600_000}`])
    expect(f.client.unpublishSports).toHaveBeenCalledWith([`garmin-${start}`, `garmin-${start + 3600_000}`])
    expect([f.published.size, f.sports.size, f.blobs.size]).toEqual([0, 0, 0])
  })

  it('a copy whose files couldn’t be read goes up with what could, never more than allowed, and is tried again the next day', async () => {
    await db().activities.put(garmin('1') as never)
    const f = fakes()
    const read = vi.fn(async (): Promise<GarminDetail> => ({ streams: null, fit: null, problem: 'offline' }))
    await go(f, { read })
    const copy = copyOf(f, `${start}`)!
    expect(copy.streams).toBeNull()
    expect(copy.a.garmin.kcal).toBe(250)
    await go(f, { read })
    expect(read).toHaveBeenCalledTimes(1)
    read.mockImplementation(async () => detail())
    await go(f, { read, at: now + day })
    expect(read).toHaveBeenCalledTimes(2)
    expect(points(copyOf(f, `${start}`)!.streams!.lat)).toBeGreaterThan(300)
  })

  it('one already up stays up past the feed’s five weeks, its copy as it was, and turns into the card alone when a switch changes', async () => {
    const at = now - 20 * day
    await db().activities.bulkPut([garmin('1', { startedAt: at, sport: 'Ride', group: 'ride' }), garmin('2', { startedAt: at + 3600_000 })] as never)
    const f = fakes()
    await go(f, { at: now - 19 * day + 3600_000 * 2 })
    expect([f.published.size, f.sports.size, f.blobs.size]).toEqual([1, 1, 2])
    // 40 days old: nothing comes down, nothing is read again
    f.client.unpublish.mockClear()
    f.client.unpublishSports.mockClear()
    const read = vi.fn(async () => detail())
    await go(f, { at: now + 20 * day, read })
    expect(f.client.unpublish).not.toHaveBeenCalled()
    expect(f.client.unpublishSports).not.toHaveBeenCalled()
    expect([f.published.size, f.sports.size, f.blobs.size]).toEqual([1, 1, 2])
    expect(read).not.toHaveBeenCalled()
    // the routes turned off: the card alone, its copy out, never read again; still up and counting
    await go(f, { at: now + 20 * day, read, routes: { routes: false, hideEnds: false } })
    expect(read).not.toHaveBeenCalled()
    expect(f.published.get(`garmin-${at}`)).toEqual(expect.objectContaining({ kind: 'garmin', streamsPath: null }))
    expect(f.sports.get(`garmin-${at + 3600_000}`)?.path).toBeNull()
    expect(f.blobs.size).toBe(0)
    f.client.publish.mockClear()
    await go(f, { at: now + 20 * day, read, routes: { routes: false, hideEnds: false } })
    expect(f.client.publish).not.toHaveBeenCalled()
    // deleted here later: comes down
    await db().activities.bulkDelete(['garmin-1', 'garmin-2'])
    await go(f, { at: now + 20 * day })
    expect([f.published.size, f.sports.size]).toEqual([0, 0])
  })

  it('a ride from before the rider made their account, inside the hours’ reach, goes up as its totals', async () => {
    const at = now - 60 * day
    await db().activities.put(garmin('old', { startedAt: at, sport: 'Ride', group: 'ride' }) as never)
    const f = fakes()
    await publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, garminRides: () => true, garminDetail: async () => detail(), joinedAt: async () => now - 10 * day, now: () => now })
    expect(f.client.publish).toHaveBeenCalledWith([expect.objectContaining({ rideId: `garmin-${at}`, kind: 'synced', name: 'Ride · Garmin Forerunner 265', avgHr: null, avgPower: null })], 'keep')
    expect(f.blobs.size).toBe(0)
  })

  it('a Garmin ride’s totals from before, past the feed’s weeks, stay up, and come down when it’s gone here', async () => {
    const at = now - 50 * day
    const id = `garmin-${at}`
    await db().activities.put(garmin('1', { startedAt: at, sport: 'Ride', group: 'ride' }) as never)
    await db().syncState.put({ id: `#community|synced:${id}`, kind: '#community', key: `synced:${id}`, hash: 'old', rev: 0 })
    const f = fakes()
    f.published.set(id, { rideId: id, kind: 'synced', name: 'Ride · Garmin Forerunner 265' } as ActivityPush)
    await go(f)
    expect(f.client.unpublish).not.toHaveBeenCalled()
    expect(f.published.get(id)?.kind).toBe('synced')
    expect((await db().syncState.get(`#community|garmin:${id}`))?.hash).toBe('legacy')
    expect(await db().syncState.get(`#community|synced:${id}`)).toBeUndefined()
    await db().activities.delete('garmin-1')
    await go(f)
    expect(f.published.has(id)).toBe(false)
  })

  it('an older copy put up by another device comes down too when a switch changes, its row left as its card', async () => {
    const at = now - 20 * day
    await db().activities.bulkPut([garmin('1', { startedAt: at, sport: 'Ride', group: 'ride' }), garmin('2', { startedAt: at + 3600_000 })] as never)
    const f = fakes()
    await go(f, { at: now - 19 * day + 3600_000 * 2 })
    expect(f.client.dropGarminCopies).not.toHaveBeenCalled()
    // 40 days on, on a device that never put them up (a cleared web app, a new Mac)
    await db().syncState.clear()
    const read = vi.fn(async () => detail())
    await go(f, { at: now + 20 * day, read })
    expect([f.published.get(`garmin-${at}`)?.streamsPath, f.sports.get(`garmin-${at + 3600_000}`)?.path, f.blobs.size]).toEqual([`community/garmin-${at}.json.gz`, `community/garmin-${at + 3600_000}.json.gz`, 2])
    expect(f.client.dropGarminCopies).not.toHaveBeenCalled()
    // the routes turned off there: every old copy goes, from whichever device, with nothing read and nothing new put up
    f.client.publish.mockClear()
    await go(f, { at: now + 20 * day, read, routes: { routes: false, hideEnds: false } })
    expect(read).not.toHaveBeenCalled()
    expect(f.client.dropGarminCopies).toHaveBeenCalledWith([`garmin-${at}`, `garmin-${at + 3600_000}`], expect.any(Number), false)
    expect([f.published.get(`garmin-${at}`)?.streamsPath, f.sports.get(`garmin-${at + 3600_000}`)?.path, f.blobs.size]).toEqual([null, null, 0])
    expect(f.client.publish).not.toHaveBeenCalled()
    // once: the rows now say they were left under these settings
    f.client.dropGarminCopies.mockClear()
    await go(f, { at: now + 20 * day, read, routes: { routes: false, hideEnds: false } })
    expect(f.client.dropGarminCopies).not.toHaveBeenCalled()
  })

  it('a copy made after the switch went off, by a device that hadn’t heard, comes down at the next pass anywhere', async () => {
    const at = now - 20 * day
    await db().activities.put(garmin('2', { startedAt: at }) as never)
    const f = fakes()
    await go(f, { at: now - 19 * day })
    // the routes turned off; then a late device puts the copy up again under the wide settings
    await go(f, { at: now - 19 * day, routes: { routes: false, hideEnds: false } })
    const wide = garminShapeOf({ share: DEFAULT_SHARE, routes: true, hideEnds: false })
    f.sports.set(`garmin-${at}`, { ...f.sports.get(`garmin-${at}`)!, path: `community/garmin-${at}.json.gz`, shape: wide })
    f.blobs.set(`community/garmin-${at}.json.gz`, new Uint8Array([1]))
    // 40 days on, here, whose own record matches its narrow settings: the row says otherwise, so it goes
    await go(f, { at: now + 20 * day, routes: { routes: false, hideEnds: false } })
    expect(f.sports.get(`garmin-${at}`)?.path).toBeNull()
    expect(f.blobs.size).toBe(0)
  })

  it('inside the five weeks, a copy someone else made wider is made again under the settings now, not dropped', async () => {
    await db().activities.put(garmin('1') as never)
    const f = fakes()
    await go(f, { routes: { routes: false, hideEnds: false } })
    const wide = garminShapeOf({ share: DEFAULT_SHARE, routes: true, hideEnds: false })
    f.sports.set(`garmin-${start}`, { ...f.sports.get(`garmin-${start}`)!, shape: wide })
    const read = vi.fn(async () => detail())
    await go(f, { routes: { routes: false, hideEnds: false }, read })
    expect(read).toHaveBeenCalledTimes(1)
    expect(f.sports.get(`garmin-${start}`)?.path).toBe(`community/garmin-${start}.json.gz`)
    expect(f.sports.get(`garmin-${start}`)?.shape).toBe(garminShapeOf({ share: DEFAULT_SHARE, routes: false, hideEnds: false }))
    expect(copyOf(f, `${start}`)!.streams!.lat).toBeNull()
  })

  it('turning something on drops nothing: older copies stay as they were', async () => {
    const at = now - 20 * day
    await db().activities.put(garmin('2', { startedAt: at }) as never)
    const f = fakes()
    await go(f, { at: now - 19 * day, routes: { routes: false, hideEnds: false } })
    await go(f, { at: now + 20 * day, routes: { routes: true, hideEnds: false } })
    expect(f.client.dropGarminCopies).not.toHaveBeenCalled()
    expect(f.sports.get(`garmin-${at}`)?.path).toBe(`community/garmin-${at}.json.gz`)
  })

  it('a copy from another layout comes down, as does one that says nothing of how it was made', async () => {
    const at = now - 20 * day
    await db().activities.bulkPut([garmin('2', { startedAt: at }), garmin('3', { startedAt: at + 3600_000 })] as never)
    const f = fakes()
    await go(f, { at: now - 19 * day + 7200_000 })
    const shape = garminShapeOf({ share: DEFAULT_SHARE, routes: true, hideEnds: true })
    f.sports.set(`garmin-${at}`, { ...f.sports.get(`garmin-${at}`)!, shape: shape + (1 << 8) })
    f.sports.set(`garmin-${at + 3600_000}`, { ...f.sports.get(`garmin-${at + 3600_000}`)!, shape: null })
    await go(f, { at: now + 20 * day })
    expect([f.sports.get(`garmin-${at}`)?.path, f.sports.get(`garmin-${at + 3600_000}`)?.path]).toEqual([null, null])
  })

  it('heart rate turned off takes the average off older Garmin cards too', async () => {
    const at = now - 20 * day
    await db().activities.put(garmin('1', { startedAt: at, sport: 'Ride', group: 'ride' }) as never)
    const f = fakes()
    await go(f, { at: now - 19 * day })
    expect(f.published.get(`garmin-${at}`)?.avgHr).toBe(140)
    await go(f, { at: now + 20 * day, prefs: { ...DEFAULT_SHARE, heartRate: false } })
    expect(f.client.dropGarminCopies).toHaveBeenCalledWith([`garmin-${at}`], expect.any(Number), true)
    expect(f.published.get(`garmin-${at}`)).toEqual(expect.objectContaining({ avgHr: null, streamsPath: null, kind: 'garmin' }))
  })

  it('a row the database no longer stands behind goes altogether, never keeping what a switch took back nor coming round again', async () => {
    const at = now - 20 * day
    await db().activities.put(garmin('1', { startedAt: at, sport: 'Ride', group: 'ride' }) as never)
    const f = fakes()
    await go(f, { at: now - 19 * day })
    // its start edited in Garmin Connect: the server no longer holds an activity at that id
    f.refused.add(`garmin-${at}`)
    await go(f, { at: now + 20 * day, prefs: { ...DEFAULT_SHARE, heartRate: false } })
    expect(f.published.has(`garmin-${at}`)).toBe(false)
    expect(f.blobs.size).toBe(0)
    f.client.dropGarminCopies.mockClear()
    await go(f, { at: now + 20 * day, prefs: { ...DEFAULT_SHARE, heartRate: false } })
    expect(f.client.dropGarminCopies).not.toHaveBeenCalled()
  })

  it('one made again inside the five weeks that the database won’t take comes down, copy and all, and isn’t made every pass', async () => {
    await db().activities.put(garmin('1') as never)
    const f = fakes()
    f.refused.add(`garmin-${start}`)
    const read = vi.fn(async () => detail())
    await go(f, { read })
    expect(f.sports.has(`garmin-${start}`)).toBe(false)
    expect(f.client.unpublishSports).toHaveBeenCalledWith([`garmin-${start}`])
    expect(f.blobs.size).toBe(0)
    await go(f, { read })
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('a ride’s card keeps its power trace with the whole page kept back, as a CrankHog ride’s does', async () => {
    await db().activities.put(garmin('1', { sport: 'Ride', group: 'ride' }) as never)
    const f = fakes()
    await go(f, { prefs: { ...DEFAULT_SHARE, details: false } })
    expect(f.published.get(`garmin-${start}`)).toEqual(expect.objectContaining({ streamsPath: null }))
    expect(f.published.get(`garmin-${start}`)?.powerTrace).toHaveLength(60)
    expect(f.blobs.size).toBe(0)
  })

  it('a ride’s totals whose sport changed in Garmin Connect come down, from before the account too', async () => {
    const old = now - 60 * day
    const id = `garmin-${old}`
    await db().activities.put(garmin('old', { startedAt: old, sport: 'Ride', group: 'ride' }) as never)
    const f = fakes()
    const run = (at = now) => publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, garminRides: () => true, garminDetail: async () => detail(), joinedAt: async () => now - 10 * day, now: () => at })
    await run()
    expect(f.published.get(id)?.kind).toBe('synced')
    await db().activities.update('garmin-old', { sport: 'Run', group: 'run' })
    await run()
    expect(f.published.has(id)).toBe(false)
  })

  it('puts a ride’s totals back once a day where an older build took them down', async () => {
    const old = now - 50 * day
    const id = `garmin-${old}`
    await db().activities.put(garmin('1', { startedAt: old, sport: 'Ride', group: 'ride' }) as never)
    await db().syncState.put({ id: `#community|garmin:${id}`, kind: '#community', key: `garmin:${id}`, hash: 'legacy', rev: 0 })
    const f = fakes()
    // 2.3.3 turning intervals.icu off took it down
    await go(f)
    expect(f.published.get(id)).toEqual(expect.objectContaining({ kind: 'synced' }))
    f.published.delete(id)
    await go(f)
    expect(f.published.has(id)).toBe(false)
    await go(f, { at: now + day })
    expect(f.published.get(id)).toEqual(expect.objectContaining({ kind: 'synced', name: 'Ride · Garmin Forerunner 265' }))
  })

  it('the whole page turned off takes older copies down from any device the same way', async () => {
    const at = now - 20 * day
    await db().activities.put(garmin('2', { startedAt: at }) as never)
    const f = fakes()
    await go(f, { at: now - 19 * day })
    await db().syncState.clear()
    await go(f, { at: now + 20 * day, prefs: { ...DEFAULT_SHARE, details: false } })
    expect(f.sports.get(`garmin-${at}`)?.path).toBeNull()
    expect(f.blobs.size).toBe(0)
  })

  it('a copy inside the five weeks is made again, never dropped, when a switch changes', async () => {
    await db().activities.put(garmin('1') as never)
    const f = fakes()
    await go(f)
    await go(f, { routes: { routes: false, hideEnds: false } })
    expect(f.client.dropGarminCopies).not.toHaveBeenCalled()
    expect(f.sports.get(`garmin-${start}`)?.path).toBe(`community/garmin-${start}.json.gz`)
    expect(copyOf(f, `${start}`)!.streams!.lat).toBeNull()
  })

  it('Rides from intervals.icu turned off leaves Garmin’s totals up, from before and from before the account', async () => {
    const old = now - 50 * day
    const id = `garmin-${old}`
    await db().activities.put(garmin('1', { startedAt: old, sport: 'Ride', group: 'ride' }) as never)
    await db().syncState.put({ id: `#community|synced:${id}`, kind: '#community', key: `synced:${id}`, hash: 'old', rev: 0 })
    const f = fakes()
    f.published.set(id, { rideId: id, kind: 'synced', name: 'Ride · Garmin Forerunner 265' } as ActivityPush)
    f.published.set('synced-9', { rideId: 'synced-9', kind: 'synced', name: 'Gravel ride' } as ActivityPush)
    await publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, syncedRides: () => false, garminRides: () => true, garminDetail: async () => detail(), joinedAt: async () => now - 365 * day, now: () => now })
    expect(f.client.unpublishSynced).toHaveBeenCalledTimes(1)
    expect([...f.published.keys()]).toEqual([id])
    // its record survives, so it still comes down when it's gone here
    expect((await db().syncState.get(`#community|garmin:${id}`))?.hash).toBe('legacy')
  })

  it('a ride’s totals from before whose sport changed in Garmin Connect come down', async () => {
    const old = now - 50 * day
    const id = `garmin-${old}`
    await db().activities.put(garmin('1', { startedAt: old, sport: 'Run', group: 'run' }) as never)
    await db().syncState.put({ id: `#community|garmin:${id}`, kind: '#community', key: `garmin:${id}`, hash: 'legacy', rev: 0 })
    const f = fakes()
    f.published.set(id, { rideId: id, kind: 'synced', name: 'Ride · Garmin Forerunner 265' } as ActivityPush)
    await go(f)
    expect(f.published.has(id)).toBe(false)
    expect(await db().syncState.get(`#community|garmin:${id}`)).toBeUndefined()
  })

  it('an activity from before the feed’s five weeks, or too short, doesn’t go', async () => {
    await db().activities.bulkPut([garmin('old', { startedAt: now - 40 * day }), garmin('short', { startedAt: start + 7200_000, movingS: 40 })] as never)
    const f = fakes()
    await go(f)
    expect([f.published.size, f.sports.size]).toEqual([0, 0])
  })
})

describe('sessions the rider logged themselves', () => {
  const day = 86_400_000
  const act = (id: string, over: Record<string, unknown> = {}) => ({ id, startedAt: now - day, sport: 'Workout', subSport: null, name: 'My rubbish leg day with Dave', label: 'My rubbish leg day with Dave', group: 'other', source: 'manual', movingS: 2700, distanceM: null, avgHr: 140, maxHr: 170, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, notes: 'knee sore', effort: 'hard', ...over })
  const go = (f: ReturnType<typeof fakes>, on: boolean, at = now) => publishCommunity({ db: db(), client: f.client, blobs: f.store, profile: async () => profile, prefs: () => DEFAULT_SHARE, sessions: () => on, now: () => at })

  it('stay here until they turn it on, then go up as their totals under a plain name', async () => {
    const f = fakes()
    await db().activities.bulkPut([act('gym1'), act('icu', { source: 'intervals' }), act('bike', { group: 'ride' }), act('old', { startedAt: now - 60 * day }), act('fit1', { source: 'fit', group: 'run', sport: 'Run', distanceM: 5000 })] as never)
    await go(f, false)
    expect([...f.sports.keys()]).toEqual([])
    await go(f, true)
    expect([...f.sports.keys()].sort()).toEqual(['own-fit1', 'own-gym1'])
    expect(f.sports.get('own-gym1')).toEqual({ shareId: 'own-gym1', startedAt: now - day, name: 'Strength training', sport: 'other', movingS: 2700, distanceM: 0, climbM: null, path: null, shape: null })
    expect(JSON.stringify([...f.sports.values()])).not.toMatch(/Dave|knee|hard|140/)
    // nothing changed: nothing sent
    f.client.publishSports.mockClear()
    await go(f, true)
    expect(f.client.publishSports).not.toHaveBeenCalled()
  })

  it('come down when deleted here, stay as they age, and all come down with the switch', async () => {
    const f = fakes()
    await db().activities.bulkPut([act('a'), act('b')] as never)
    await go(f, true)
    await db().activities.delete('a')
    await go(f, true, now + 50 * day)
    expect([...f.sports.keys()]).toEqual(['own-b'])
    // one another device put up goes too
    f.sports.set('own-elsewhere', f.sports.get('own-b')!)
    await go(f, false)
    expect(f.sports.size).toBe(0)
    await db().activities.put(act('c') as never)
    await go(f, true)
    expect([...f.sports.keys()].sort()).toEqual(['own-b', 'own-c'])
  })

  it('hold nothing else back on a database that won’t take them, and go up once it does', async () => {
    const f = fakes()
    await db().rides.put(ride('r1') as never)
    await db().activities.put(act('a') as never)
    f.client.publishSports.mockRejectedValueOnce(new Error('23514: sport_shares_share_id_check'))
    await go(f, true)
    expect(f.published.has('r1')).toBe(true)
    expect(f.sports.size).toBe(0)
    await go(f, true)
    expect(f.sports.has('own-a')).toBe(true)
  })
})
