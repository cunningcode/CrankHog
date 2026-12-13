import 'fake-indexeddb/auto'
import { gunzipSync, strFromU8 } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordsToStreams } from '@core/ride/streams'
import type { RideRecord } from '@core/ride/recorder'
import type { ActivityPush, PublishHow } from '@core/community/activity'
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
  const blobs = new Map<string, Uint8Array>()
  return {
    published,
    blobs,
    client: {
      saveProfile: vi.fn(async (p: ProfilePush) => ({ ...p, userId: 'me', friendCode: 'ABCDEFGH' })),
      // as Postgres does: an upsert that hits one row twice in a statement is refused, and nothing in it goes up; `keep`
      // goes up only where nothing is, `refresh` only over the same kind of row
      publish: vi.fn(async (acts: ActivityPush[], how: PublishHow = 'upsert') => {
        if (new Set(acts.map((a) => a.rideId)).size < acts.length) throw new Error('21000: ON CONFLICT DO UPDATE command cannot affect row a second time')
        acts.forEach((a) => {
          const had = published.get(a.rideId)
          if ((how === 'keep' && had) || (how === 'refresh' && had?.kind !== a.kind)) return
          published.set(a.rideId, a)
        })
      }),
      unpublish: vi.fn(async (ids: string[]) => void ids.forEach((id) => published.delete(id))),
      unpublishSynced: vi.fn(async () => void [...published].forEach(([id, a]) => a.kind === 'synced' && published.delete(id))),
      unpublishGarmin: vi.fn(async () => void [...published].forEach(([id, a]) => a.kind === 'synced' && id.startsWith('garmin-') && published.delete(id))),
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
