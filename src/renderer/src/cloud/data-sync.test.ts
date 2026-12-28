import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hashValue } from '@core/cloud/hash'
import { recordId, type CloudRecord, type RecordPush } from '@core/cloud/records'
import { recordsToStreams } from '@core/ride/streams'
import type { RideRecord } from '@core/ride/recorder'
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings, type AppSettingsPatch } from '@shared/settings'
import { recordSettings, RIDER_SETTINGS_VERSION } from '@shared/settings-sync'
import { CrankHogDb } from '../db/db'
import { DataSync, forgetGarminHere, LOCAL_ONLY_TABLES, SYNCED_TABLES, type DataCloud } from './data-sync'

vi.mock('@game/merges', () => ({ GAME_MERGES: { 'test.union': (a: unknown, b: unknown) => [...new Set([...(a as string[]), ...(b as string[])])] } }))

/** The server's rules in memory (*_sync_server_clock.sql): one counter, an older change never overwrites a newer one unless it was made on it, and none is later than now. */
class FakeCloud implements DataCloud {
  records = new Map<string, CloudRecord>()
  blobs = new Map<string, Uint8Array>()
  private rev = 0
  /** The server's clock; left out of it until a test sets one. */
  time = Infinity
  async push(rs: RecordPush[]) {
    const out = new Map<string, number>()
    for (const { baseRev, ...r } of rs) {
      const id = recordId(r.kind, r.key)
      const cur = this.records.get(id)
      r.changedAt = Math.min(r.changedAt, this.time)
      if (cur && r.changedAt < cur.changedAt) {
        if (baseRev !== cur.rev) continue
        r.changedAt = cur.changedAt
      }
      const rec = structuredClone({ ...r, rev: ++this.rev })
      this.records.set(id, rec)
      out.set(id, rec.rev)
    }
    return out
  }
  async pull(since: number, limit: number) {
    return [...this.records.values()].filter((r) => r.scope === 'data' && r.rev > since).sort((a, b) => a.rev - b.rev).slice(0, limit).map((r) => structuredClone(r))
  }
  async fetch(kind: string, keys: string[]) {
    return keys.map((k) => this.records.get(recordId(kind, k))).filter((r): r is CloudRecord => !!r).map((r) => structuredClone(r))
  }
  async putBlob(path: string, bytes: Uint8Array) {
    this.blobs.set(path, new Uint8Array(bytes))
  }
  async getBlob(path: string) {
    const b = this.blobs.get(path)
    if (!b) throw new Error(`no blob ${path}`)
    return new Uint8Array(b)
  }
  async removeBlobs(paths: string[]) {
    for (const p of paths) this.blobs.delete(p)
  }
}

type Loose = Record<string, unknown>

/**
 * Another CrankHog version: the shape of rider settings it sends, and what its schema doesn't know (`drop` takes
 * that out of its settings, and out of any patch it's sent).
 */
interface Version {
  version?: number
  drop?: (o: Loose) => void
}

/** A version from before the wardrobe. */
const noWardrobe = (o: Loose) => {
  delete o.wardrobe
}
/** A later version that dropped a rider setting (say). */
const noRecap = (o: Loose) => {
  if (o.community) delete (o.community as Loose).recapSeen
}

class Device {
  db: CrankHogDb
  settings: AppSettings
  sync: DataSync
  clock = 1_000_000
  constructor(
    readonly name: string,
    cloud: DataCloud,
    as: Version = {},
  ) {
    this.db = new CrankHogDb(`sync-test-${name}-${Math.random()}`)
    this.settings = mergeSettings(DEFAULT_SETTINGS, { cloud: { deviceId: name } })
    const without = <T>(o: T): T => {
      if (!as.drop) return o
      const c = structuredClone(o) as Loose
      as.drop(c)
      return c as T
    }
    const access = {
      get: () => without(this.settings),
      patch: async (p: AppSettingsPatch) => {
        this.settings = mergeSettings(this.settings, without(p))
      },
    }
    this.sync = new DataSync(this.db, cloud, access, () => name, () => this.clock, as.version)
  }
}

const rideRow = (id: string, extra: Record<string, unknown> = {}) => ({ id, startedAt: 1, kind: 'free', simulated: false, workoutId: null, name: `Ride ${id}`, createdAt: 10, updatedAt: 10, ...extra })

const records = (n: number): RideRecord[] =>
  Array.from({ length: n }, (_, t) => ({
    t,
    ts: 1000 + t * 1000,
    power: t % 7 === 0 ? null : 200 + (t % 30),
    cadence: 90,
    hr: 140,
    speed: 9.5,
    distance: t * 9.5,
    altitude: null,
    grade: null,
    targetW: 210,
    lrBalance: null,
    coreTemp: null,
    skinTemp: null,
    smo2: null,
    lap: 0,
    rr: t % 2 ? [0.41, 0.42] : [0.43],
  }))

describe('cloud data sync between two devices', () => {
  let cloud: FakeCloud
  let mac: Device
  let phone: Device

  beforeEach(async () => {
    cloud = new FakeCloud()
    mac = new Device('mac', cloud)
    phone = new Device('phone', cloud)
    await mac.sync.ensureAccount('ray@example.test')
    await phone.sync.ensureAccount('ray@example.test')
  })

  afterEach(async () => {
    await mac.db.delete()
    await phone.db.delete()
  })

  it('syncs every table the database has', () => {
    const local: readonly string[] = LOCAL_ONLY_TABLES
    const tables = mac.db.tables.map((t) => t.name).filter((n) => !local.includes(n))
    expect([...SYNCED_TABLES].sort()).toEqual(tables.sort())
  })

  it('carries a ride and its streams to the other device, byte for byte', async () => {
    const streams = recordsToStreams('r1', records(3600))
    await mac.db.rides.put(rideRow('r1') as never)
    await mac.db.rideStreams.put(streams)
    await mac.sync.pass()
    expect([...cloud.blobs.keys()]).toHaveLength(1) // streams go to Storage
    await phone.sync.pass()
    expect(await phone.db.rides.get('r1')).toEqual(rideRow('r1'))
    const got = (await phone.db.rideStreams.get('r1'))!
    expect(got.length).toBe(3600)
    expect(new Uint8Array(got.power.buffer)).toEqual(new Uint8Array(streams.power.buffer))
    expect(Array.from(got.rr)).toEqual(Array.from(streams.rr))
    expect(Array.from(got.rrOffsets)).toEqual(Array.from(streams.rrOffsets))
  })

  it('sends nothing on a pass where nothing changed', async () => {
    await mac.db.rides.put(rideRow('r1') as never)
    expect((await mac.sync.pass()).pushed).toBeGreaterThan(0)
    expect((await mac.sync.pass()).pushed).toBe(0)
    await phone.sync.pass()
    expect((await phone.sync.pass()).pushed).toBe(0) // what it pulled doesn't bounce back
  })

  it('takes the later change when both devices edit the same row', async () => {
    await mac.db.plans.put({ id: 'p1', name: 'Base', updatedAt: 10 } as never)
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.db.plans.put({ id: 'p1', name: 'Base (Mac)', updatedAt: 20 } as never)
    await phone.db.plans.put({ id: 'p1', name: 'Base (phone)', updatedAt: 30 } as never)
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.sync.pass()
    expect((await mac.db.plans.get('p1'))?.name).toBe('Base (phone)')
    expect((await phone.db.plans.get('p1'))?.name).toBe('Base (phone)')
  })

  it('puts two devices’ changes to one of the game’s records together, so neither loses its own', async () => {
    const both = async (d: Device) => ((await d.db.kv.get('test.union'))!.value as string[]).slice().sort()
    await mac.db.kv.put({ key: 'test.union', value: ['start'] })
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.db.kv.put({ key: 'test.union', value: ['start', 'mac'] })
    await phone.db.kv.put({ key: 'test.union', value: ['start', 'phone'] })
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.sync.pass()
    expect(await both(phone)).toEqual(['mac', 'phone', 'start'])
    expect(await both(mac)).toEqual(['mac', 'phone', 'start'])
  })

  // a build without Hoggeymon (src/game-absent) on one of the rider's devices must never harm what the game saved on another
  it('carries a game’s save it knows nothing about as it is, and never sends it back changed', async () => {
    const save = { pets: [{ uid: 'a', from: 'a newer build', deep: { n: [1, null, 'x'] } }], unknown: true }
    await mac.db.kv.put({ key: 'battles.pen', value: save })
    await mac.sync.pass()
    await phone.sync.pass()
    expect((await phone.db.kv.get('battles.pen'))?.value).toEqual(save)
    await phone.db.kv.put({ key: 'something.else', value: 1 })
    await phone.sync.pass()
    const next = { ...save, pets: [...save.pets, { uid: 'b' }] }
    await mac.db.kv.put({ key: 'battles.pen', value: next })
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.sync.pass()
    expect((await mac.db.kv.get('battles.pen'))?.value).toEqual(next)
    expect((await phone.db.kv.get('battles.pen'))?.value).toEqual(next)
  })

  // Garmin's agreement: no build from before Garmin may hand Garmin data to its coach or to Claude, so Garmin's rows go
  // up as a kind of their own, which an older build leaves out
  it('carries Garmin rows as a kind of their own, which an older build never applies', async () => {
    const garmin = { id: 'garmin-1', startedAt: 5, sport: 'Run', name: 'Run', movingS: 600, source: 'garmin', garminId: '1' }
    const icu = { id: 'icu-1', startedAt: 9, sport: 'Run', name: 'Run', movingS: 600, source: 'intervals', externalId: 'i1' }
    await mac.db.activities.bulkPut([garmin, icu] as never)
    await mac.sync.pass()
    expect(cloud.records.get(recordId('db:garminActivities', 'garmin-1'))).toBeDefined()
    expect(cloud.records.get(recordId('db:activities', 'garmin-1'))).toBeUndefined()
    expect(cloud.records.get(recordId('db:activities', 'icu-1'))).toBeDefined()
    await phone.sync.pass()
    expect((await phone.db.activities.get('garmin-1'))?.source).toBe('garmin')
    // a build that only knows db:activities: what it would apply
    const old = [...cloud.records.values()].filter((r) => r.kind === 'db:activities').map((r) => r.key)
    expect(old).toEqual(['icu-1'])
    // and a delete on either side goes across in its own kind
    await phone.db.activities.delete('garmin-1')
    await phone.sync.pass()
    await mac.sync.pass()
    expect(await mac.db.activities.get('garmin-1')).toBeUndefined()
    expect(await mac.db.activities.get('icu-1')).toBeDefined()
  })

  // a row that changes kinds goes up as a put in its new kind and a delete in its old one: the delete never takes it
  it('keeps a row that moved from Garmin’s kind to another, whichever order the two records arrive in', async () => {
    const row = { id: 'act-1', startedAt: 5, sport: 'Run', name: 'Run', movingS: 600, source: 'garmin', garminId: '1' }
    await mac.db.activities.put(row as never)
    await mac.sync.pass()
    await phone.sync.pass()
    // the same id, now an entry by hand (the kinds are worked out from the row)
    await mac.db.activities.put({ ...row, source: 'manual', garminId: undefined } as never)
    await mac.sync.pass()
    expect(cloud.records.get(recordId('db:garminActivities', 'act-1'))?.deleted).toBe(true)
    expect(cloud.records.get(recordId('db:activities', 'act-1'))?.deleted).toBe(false)
    await phone.sync.pass()
    expect((await phone.db.activities.get('act-1'))?.source).toBe('manual')
  })

  it('carries a delete across', async () => {
    await mac.db.dayMarks.put({ id: 'm1', date: '2026-12-01', kind: 'rest' } as never)
    await mac.sync.pass()
    await phone.sync.pass()
    expect(await phone.db.dayMarks.get('m1')).toBeDefined()
    await phone.db.dayMarks.delete('m1')
    await phone.sync.pass()
    await mac.sync.pass()
    expect(await mac.db.dayMarks.get('m1')).toBeUndefined()
  })

  it("keeps each device's numbered FTP entries apart, and merges ones that are the same", async () => {
    await mac.db.ftpHistory.add({ date: 1, ftpW: 250, source: 'manual' })
    await mac.db.ftpHistory.add({ date: 2, ftpW: 260, source: 'test-ramp' })
    await phone.db.ftpHistory.add({ date: 1, ftpW: 250, source: 'manual' }) // the same entry, made on the phone too
    await phone.db.ftpHistory.add({ date: 3, ftpW: 270, source: 'manual' }) // id 2 on the phone, a different entry
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.sync.pass()
    const byDate = async (d: Device) => (await d.db.ftpHistory.toArray()).map((e) => `${e.date}:${e.ftpW}`).sort()
    expect(await byDate(mac)).toEqual(['1:250', '2:260', '3:270'])
    expect(await byDate(phone)).toEqual(['1:250', '2:260', '3:270'])
    // and they stay that way
    await phone.sync.pass()
    await mac.sync.pass()
    expect(await byDate(mac)).toEqual(['1:250', '2:260', '3:270'])
  })

  it('edits an FTP entry on the other device in place', async () => {
    const id = await mac.db.ftpHistory.add({ date: 1, ftpW: 250, source: 'manual' })
    await mac.sync.pass()
    await phone.sync.pass()
    await mac.db.ftpHistory.update(id, { ftpW: 255 })
    await mac.sync.pass()
    await phone.sync.pass()
    expect((await phone.db.ftpHistory.toArray()).map((e) => e.ftpW)).toEqual([255])
  })

  it('a wiped device gets everything back and deletes nothing', async () => {
    await mac.db.rides.bulkPut([rideRow('a'), rideRow('b')] as never)
    await mac.sync.pass()
    await mac.db.delete()
    const fresh = new Device('mac', cloud)
    await fresh.sync.ensureAccount('ray@example.test')
    await fresh.sync.pass()
    expect((await fresh.db.rides.toArray()).map((r) => r.id).sort()).toEqual(['a', 'b'])
    expect([...cloud.records.values()].filter((r) => r.deleted)).toEqual([])
    await fresh.db.delete()
  })

  it('holds back a mass delete, then lets it through or brings the rows back', async () => {
    await mac.db.workouts.bulkPut(Array.from({ length: 40 }, (_, i) => ({ id: `w${i}`, name: `W${i}`, updatedAt: 1 })) as never)
    await mac.sync.pass()
    await mac.db.workouts.clear()
    const held = await mac.sync.pass()
    expect(held.held).toEqual([expect.objectContaining({ kind: 'db:workouts', count: 40, of: 40 })])
    expect([...cloud.records.values()].filter((r) => r.deleted)).toEqual([])

    await mac.sync.restore('db:workouts', held.held[0]!.keys)
    expect(await mac.db.workouts.count()).toBe(40)
    expect((await mac.sync.pass()).held).toEqual([])

    await mac.db.workouts.clear()
    await mac.sync.pass({ allowMassDelete: new Set(['db:workouts']) })
    await phone.sync.pass()
    expect(await phone.db.workouts.count()).toBe(0)
  })

  it('picks up a backup restore like any other change', async () => {
    await mac.sync.pass()
    await mac.db.transaction('rw', mac.db.rides, mac.db.kv, async () => {
      await mac.db.rides.bulkPut([rideRow('x'), rideRow('y')] as never)
      await mac.db.kv.put({ key: 'coach.custom', value: [{ id: 'c1', name: 'Coach', photo: `data:image/jpeg;base64,${'A'.repeat(300_000)}` }] })
    })
    await mac.sync.pass()
    await phone.sync.pass()
    expect(await phone.db.rides.count()).toBe(2)
    const coach = (await phone.db.kv.get('coach.custom'))?.value as { photo: string }[]
    expect(coach[0]!.photo.length).toBe(300_000 + 'data:image/jpeg;base64,'.length) // big rows go through Storage
  })

  it("brings the rider's settings across and leaves each device's own", async () => {
    mac.settings = mergeSettings(mac.settings, { units: 'metric', coach: { personaId: 'zen', voiceName: 'Samantha' }, exportDir: '/Users/ray/Rides' })
    await mac.sync.touchSettings(500)
    phone.settings = mergeSettings(phone.settings, { coach: { voiceName: 'Daniel' } })
    await mac.sync.pass()
    await phone.sync.pass()
    expect(phone.settings.units).toBe('metric')
    expect(phone.settings.coach.personaId).toBe('zen')
    expect(phone.settings.coach.voiceName).toBe('Daniel')
    expect(phone.settings.exportDir).toBeNull()
    expect(phone.settings.cloud.deviceId).toBe('phone')
    // each device's own settings are in the cloud too, under its id
    expect(cloud.records.get(recordId('device', 'mac'))?.data).toEqual(expect.objectContaining({ exportDir: '/Users/ray/Rides' }))
  })

  it("keeps a Mac's choices when it signs in after a fresh device put the defaults up", async () => {
    // the phone never changed a thing, but its first pass still puts its settings up
    await phone.sync.pass()
    expect(cloud.records.get(recordId('settings', 'rider'))?.data).toEqual(expect.objectContaining({ intervalsSync: { activities: false } }))
    // the Mac's choices are older than cloud sync, so nothing says when they were made
    mac.settings = mergeSettings(mac.settings, { intervalsSync: { activities: true }, autoUpload: { strava: false }, coach: { personaId: 'dj-khaled' } })
    mac.clock = 2_000_000
    await mac.sync.pass()
    expect(mac.settings.intervalsSync.activities).toBe(true)
    expect(mac.settings.autoUpload.strava).toBe(false)
    expect(mac.settings.coach.personaId).toBe('dj-khaled')
    // and the phone gets them
    await phone.sync.pass()
    expect(phone.settings.intervalsSync.activities).toBe(true)
    expect(phone.settings.autoUpload.strava).toBe(false)
    expect(phone.settings.coach.personaId).toBe('dj-khaled')
    // settled: nothing more goes either way
    expect((await mac.sync.pass()).pushed).toBe(0)
    expect((await phone.sync.pass()).pushed).toBe(0)
  })

  it("takes the account's choice where both devices made one, and the joining device's where only it did", async () => {
    phone.settings = mergeSettings(phone.settings, { units: 'metric', coach: { personaId: 'zen' } })
    await phone.sync.touchSettings(500)
    await phone.sync.pass()
    mac.settings = mergeSettings(mac.settings, { coach: { personaId: 'dj-khaled' }, intervalsSync: { activities: true } })
    await mac.sync.pass()
    expect(mac.settings.units).toBe('metric')
    expect(mac.settings.coach.personaId).toBe('zen')
    expect(mac.settings.intervalsSync.activities).toBe(true)
    await phone.sync.pass()
    expect(phone.settings.intervalsSync.activities).toBe(true)
    expect(phone.settings.coach.personaId).toBe('zen')
  })

  it('still lets a later change win once both devices have synced', async () => {
    await phone.sync.pass()
    await mac.sync.pass()
    // after both joined, the rider turns the activity sync on on the phone, then off again
    phone.settings = mergeSettings(phone.settings, { intervalsSync: { activities: true } })
    phone.clock = 3_000_000
    await phone.sync.touchSettings(3_000_000)
    await phone.sync.pass()
    await mac.sync.pass()
    expect(mac.settings.intervalsSync.activities).toBe(true)
    phone.settings = mergeSettings(phone.settings, { intervalsSync: { activities: false } })
    await phone.sync.touchSettings(3_000_001)
    await phone.sync.pass()
    await mac.sync.pass()
    expect(mac.settings.intervalsSync.activities).toBe(false)
  })

  const riderId = recordId('settings', 'rider')
  const outfit = { helmet: 'helmet.aero', jersey: 'jersey.hoops', pants: 'pants.tights', bike: 'bike.track' }

  it("puts back a setting a CrankHog from before the wardrobe left out of the account's copy, once", async () => {
    mac.settings = mergeSettings(mac.settings, { wardrobe: { outfit } })
    await mac.sync.touchSettings(500)
    await mac.sync.pass()
    await phone.sync.pass()
    // the phone runs 1.8: its copy says no shape, its schema drops the wardrobe, and it pushes a change
    const older: Loose = { ...recordSettings(cloud.records.get(riderId)!.data), units: 'metric' }
    delete older.wardrobe
    await cloud.push([{ scope: 'data', kind: 'settings', key: 'rider', data: older, blobPath: null, deleted: false, hash: hashValue(older), changedAt: 2_000_000, deviceId: 'phone' }])
    // the Mac takes the change, keeps its outfit, and sends the merge straight back, stamped just after the copy
    mac.clock = 3_000_000
    expect((await mac.sync.pass()).pushed).toBe(1)
    expect(mac.settings.units).toBe('metric')
    expect(mac.settings.wardrobe.outfit).toEqual(outfit)
    const account = cloud.records.get(riderId)!
    expect(account.data).toEqual(expect.objectContaining({ units: 'metric', wardrobe: expect.objectContaining({ outfit }) }))
    expect(account.changedAt).toBe(2_000_001)
    // a new device gets the outfit, and nothing more goes either way
    const ipad = new Device('ipad', cloud)
    await ipad.sync.ensureAccount('ray@example.test')
    await ipad.sync.pass()
    expect(ipad.settings.wardrobe.outfit).toEqual(outfit)
    expect((await mac.sync.pass()).pushed).toBe(0)
    expect((await phone.sync.pass()).pushed).toBe(0)
    await ipad.db.delete()
  })

  it('keeps rides from intervals.icu kept back when a version that doesn’t know the switch pushes its settings', async () => {
    mac.settings = mergeSettings(mac.settings, { community: { shareSyncedRides: false } })
    await mac.sync.touchSettings(500)
    await mac.sync.pass()
    // a 2.2.5 Mac (shape 7) changes its units: its schema dropped the switch, so its copy goes up without it
    const older: Loose = { ...(cloud.records.get(riderId)!.data as Loose), '#version': 7, units: 'metric' }
    const community = { ...(older.community as Loose) }
    delete community.shareSyncedRides
    older.community = community
    await cloud.push([{ scope: 'data', kind: 'settings', key: 'rider', data: older, blobPath: null, deleted: false, hash: hashValue(older), changedAt: 2_000_000, deviceId: 'old-mac' }])
    // this Mac takes the units, keeps the switch off, and puts it back in the account's copy
    mac.clock = 3_000_000
    expect((await mac.sync.pass()).pushed).toBe(1)
    expect(mac.settings.units).toBe('metric')
    expect(mac.settings.community.shareSyncedRides).toBe(false)
    expect((cloud.records.get(riderId)!.data as Loose).community).toEqual(expect.objectContaining({ shareSyncedRides: false }))
    // so a device that joins later keeps them back too
    const ipad = new Device('ipad', cloud)
    await ipad.sync.ensureAccount('ray@example.test')
    await ipad.sync.pass()
    expect(ipad.settings.community.shareSyncedRides).toBe(false)
    await ipad.db.delete()
  })

  it('never puts the merge back over an edit the older device made since', async () => {
    const old = new Device('old-phone', cloud, { version: 0, drop: noWardrobe })
    await old.sync.ensureAccount('ray@example.test')
    mac.settings = mergeSettings(mac.settings, { wardrobe: { outfit } })
    await mac.sync.touchSettings(500)
    await mac.sync.pass()
    await old.sync.pass()
    // the older phone changes one thing and syncs, then another offline
    old.settings = mergeSettings(old.settings, { units: 'metric' })
    old.clock = 2_000_000
    await old.sync.touchSettings(2_000_000)
    await old.sync.pass()
    old.settings = mergeSettings(old.settings, { speedUnit: 'kmh' })
    await old.sync.touchSettings(2_500_000)
    // the Mac, its clock past both, puts the outfit back over the first change
    mac.clock = 3_000_000
    expect((await mac.sync.pass()).pushed).toBe(1)
    // the phone's later change still wins when it comes up, and the Mac puts the outfit back over that too
    old.clock = 3_100_000
    await old.sync.pass()
    expect(old.settings.speedUnit).toBe('kmh')
    expect((await mac.sync.pass()).pushed).toBe(1)
    expect(mac.settings.speedUnit).toBe('kmh')
    expect(cloud.records.get(riderId)!.data).toEqual(expect.objectContaining({ units: 'metric', speedUnit: 'kmh', wardrobe: expect.objectContaining({ outfit }) }))
    // settled
    expect((await old.sync.pass()).pushed).toBe(0)
    expect((await mac.sync.pass()).pushed).toBe(0)
    expect(old.settings.speedUnit).toBe('kmh')
    await old.db.delete()
  })

  it('goes quiet between two versions that each hold a setting the other drops', async () => {
    // a newer version dropped a rider setting and has the wardrobe; an older one has that setting and no wardrobe
    const newer = new Device('newer', cloud, { version: 2, drop: noRecap })
    const older = new Device('older', cloud, { version: 1, drop: noWardrobe })
    await newer.sync.ensureAccount('ray@example.test')
    await older.sync.ensureAccount('ray@example.test')
    newer.settings = mergeSettings(newer.settings, { units: 'metric', wardrobe: { outfit } })
    await newer.sync.touchSettings(1_000_000)
    await newer.sync.pass()
    await older.sync.pass()
    // the older one makes a change, which goes up without the wardrobe
    older.settings = mergeSettings(older.settings, { speedUnit: 'kmh' })
    await older.sync.touchSettings(1_500_000)
    expect((await older.sync.pass()).pushed).toBe(1)
    const pushes: number[] = []
    for (let i = 0; i < 6; i++) {
      newer.clock += 60_000
      older.clock += 60_000
      pushes.push((await newer.sync.pass()).pushed, (await older.sync.pass()).pushed)
    }
    // the newer one puts the wardrobe back once; the older one never pushes over the newer copy
    expect(pushes).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(cloud.records.get(riderId)!.data).toEqual(expect.objectContaining({ speedUnit: 'kmh', wardrobe: expect.objectContaining({ outfit }) }))
    expect(older.settings.speedUnit).toBe('kmh')
    await newer.db.delete()
    await older.db.delete()
  })

  it("never pushes back over a newer version's copy", async () => {
    mac.settings = mergeSettings(mac.settings, { wardrobe: { outfit } })
    await mac.sync.touchSettings(500)
    await mac.sync.pass()
    // a later version that moved the wardrobe off the account's copy (say) makes a change
    const later = new Device('later', cloud, { version: RIDER_SETTINGS_VERSION + 1, drop: noWardrobe })
    await later.sync.ensureAccount('ray@example.test')
    await later.sync.pass()
    later.settings = mergeSettings(later.settings, { units: 'metric' })
    await later.sync.touchSettings(2_000_000)
    await later.sync.pass()
    mac.clock = 3_000_000
    expect((await mac.sync.pass()).pushed).toBe(0)
    expect(mac.settings.units).toBe('metric')
    expect(mac.settings.wardrobe.outfit).toEqual(outfit)
    expect((cloud.records.get(riderId)!.data as Loose).wardrobe).toBeUndefined()
    await later.db.delete()
  })

  it("sends nothing back for a change that holds everything this device has, or more", async () => {
    await mac.sync.pass()
    await phone.sync.pass()
    // a change from an up-to-date device
    phone.settings = mergeSettings(phone.settings, { units: 'metric' })
    await phone.sync.touchSettings(3_000_000)
    expect((await phone.sync.pass()).pushed).toBe(1)
    expect((await mac.sync.pass()).pushed).toBe(0)
    expect(mac.settings.units).toBe('metric')
    // a copy with a setting this one doesn't know: taken, never pushed back without it
    const newer = { ...(cloud.records.get(riderId)!.data as Record<string, unknown>), speedUnit: 'kmh', hologram: { on: true } }
    await cloud.push([{ scope: 'data', kind: 'settings', key: 'rider', data: newer, blobPath: null, deleted: false, hash: hashValue(newer), changedAt: 4_000_000, deviceId: 'phone' }])
    expect((await mac.sync.pass()).pushed).toBe(0)
    expect(mac.settings.speedUnit).toBe('kmh')
    expect(cloud.records.get(riderId)!.data).toEqual(expect.objectContaining({ hologram: { on: true } }))
  })

  it('starts over for a different account', async () => {
    await mac.db.rides.put(rideRow('r1') as never)
    await mac.sync.pass()
    const other = new FakeCloud()
    const sync = new DataSync(mac.db, other, { get: () => mac.settings, patch: async () => undefined }, () => 'mac')
    await sync.ensureAccount('someone-else@example.test')
    await sync.pass()
    expect(other.records.get(recordId('db:rides', 'r1'))).toBeDefined()
  })

  it('never carries one rider’s OK for their AI provider into a different account', async () => {
    await mac.db.kv.bulkPut([
      { key: 'ai.consent.anthropic', value: { user: 'user-ray', at: 1 } },
      { key: 'ai.consent.openai', value: false },
    ])
    await mac.sync.pass()
    const other = new FakeCloud()
    const sync = new DataSync(mac.db, other, { get: () => mac.settings, patch: async () => undefined }, () => 'mac')
    await sync.ensureAccount('someone-else@example.test')
    await sync.pass()
    expect(await mac.db.kv.get('ai.consent.anthropic')).toBeUndefined()
    expect(await mac.db.kv.get('ai.consent.openai')).toBeUndefined()
    expect([...other.records.keys()].some((k) => k.includes('ai.consent'))).toBe(false)
  })

  it('never carries Garmin rows into a different account, and gives intervals.icu back what Garmin covered', async () => {
    await mac.db.activities.put({ id: 'garmin-1', startedAt: 5, sport: 'Run', name: 'Run', movingS: 600, source: 'garmin', garminId: '1' } as never)
    await mac.db.kv.bulkPut([
      { key: 'intervals.activities.hidden', value: ['i1', 'i2'] },
      { key: 'garmin.activities.covers', value: ['i1'] },
      { key: 'garmin.activities.cursor', value: 9 },
    ])
    await mac.sync.pass()
    const other = new FakeCloud()
    const sync = new DataSync(mac.db, other, { get: () => mac.settings, patch: async () => undefined }, () => 'mac')
    await sync.ensureAccount('someone-else@example.test')
    await sync.pass()
    expect(await mac.db.activities.get('garmin-1')).toBeUndefined()
    expect([...other.records.keys()].some((k) => k.includes('garmin-1'))).toBe(false)
    expect((await mac.db.kv.get('intervals.activities.hidden'))?.value).toEqual(['i2'])
    expect(await mac.db.kv.get('garmin.activities.cursor')).toBeUndefined()
  })
})

/** What CloudApi does for a device whose clock is `ahead` of the server's: its times go up by the server's clock and come down by its own. */
const through = (cloud: FakeCloud, ahead: number): DataCloud => ({
  push: (rs) => cloud.push(rs.map((r) => ({ ...r, changedAt: r.changedAt - ahead }))),
  pull: async (since, limit) => (await cloud.pull(since, limit)).map((r) => ({ ...r, changedAt: r.changedAt + ahead })),
  fetch: async (kind, keys) => (await cloud.fetch(kind, keys)).map((r) => ({ ...r, changedAt: r.changedAt + ahead })),
  putBlob: (path, bytes) => cloud.putBlob(path, bytes),
  getBlob: (path) => cloud.getBlob(path),
  removeBlobs: (paths) => cloud.removeBlobs(paths),
})
/** An app from before the server's clock: its own times, and no word of what a change was made on. */
const before = (cloud: FakeCloud): DataCloud => ({
  ...through(cloud, 0),
  push: (rs) => cloud.push(rs.map(({ baseRev: _, ...r }) => r)),
})

describe('devices whose clocks are wrong', () => {
  const DAY = 24 * 3600_000
  const NOON = 1_000 * DAY
  let cloud: FakeCloud

  beforeEach(() => {
    cloud = new FakeCloud()
  })
  /** `ahead`: how far out its clock is. */
  const device = async (name: string, ahead: number, old = false) => {
    const d = new Device(name, old ? before(cloud) : through(cloud, ahead))
    await d.sync.ensureAccount('ray@example.test')
    return { ...d, db: d.db, sync: d.sync, at: (t: number) => ((cloud.time = t), (d.clock = t + ahead)), kv: async () => (await d.db.kv.get('k'))?.value }
  }

  for (const [what, ahead, old] of [
    ['a day ahead', DAY, false],
    ['a day behind', -DAY, false],
    ['a day ahead, on an app from before', DAY, true],
  ] as const) {
    it(`takes turns with one ${what}, every change reaching the other`, async () => {
      const wrong = await device('wrong', ahead, old)
      const right = await device('right', 0)
      let t = NOON
      for (const [d, other, value] of [
        [wrong, right, 1],
        [right, wrong, 2],
        [wrong, right, 3],
        [right, wrong, 4],
      ] as const) {
        d.at((t += 60_000))
        await d.db.kv.put({ key: 'k', value })
        await d.sync.pass()
        other.at((t += 60_000))
        await other.sync.pass()
        expect(await other.kv()).toBe(value)
      }
    })

    if (old) continue
    it(`settles a workout changed offline on both by when it really was, with one ${what}`, async () => {
      for (const [offline, online] of [
        [NOON + 1 * 3600_000, NOON + 2 * 3600_000],
        [NOON + 2 * 3600_000, NOON + 1 * 3600_000],
      ] as const) {
        cloud = new FakeCloud()
        const wrong = await device('wrong', ahead)
        const right = await device('right', 0)
        const save = (d: typeof wrong, t: number, name: string) => d.db.workouts.put({ id: 'w', name, updatedAt: d.at(t) } as never)
        await save(right, NOON, 'first')
        await right.sync.pass()
        wrong.at(NOON)
        await wrong.sync.pass()

        await save(wrong, offline, 'offline')
        await save(right, online, 'online')
        await right.sync.pass()
        wrong.at(NOON + 5 * 3600_000)
        await wrong.sync.pass()
        right.at(NOON + 6 * 3600_000)
        await right.sync.pass()
        const last = offline > online ? 'offline' : 'online'
        expect((await wrong.db.workouts.get('w'))?.name).toBe(last)
        expect((await right.db.workouts.get('w'))?.name).toBe(last)
      }
    })
  }

  it('takes the newer row at once when the server refuses its own, rather than keep them apart', async () => {
    const a = await device('a', 0)
    const b = await device('b', 0)
    a.at(NOON)
    await a.db.workouts.put({ id: 'w', name: 'first', updatedAt: NOON } as never)
    await a.sync.pass()
    await b.sync.pass()
    // b saves a newer one between a's pull and a's push
    await a.db.workouts.put({ id: 'w', name: 'older', updatedAt: NOON + 1 } as never)
    const pull = cloud.pull.bind(cloud)
    let raced = false
    cloud.pull = async (since, limit) => {
      const page = await pull(since, limit)
      if (!raced && page.length === 0) {
        raced = true
        b.at(NOON + 1000)
        await b.db.workouts.put({ id: 'w', name: 'newer', updatedAt: NOON + 1000 } as never)
        await b.sync.pass()
      }
      return page
    }
    await a.sync.pass()
    expect((await a.db.workouts.get('w'))?.name).toBe('newer')
  })
})

describe('forgetGarminHere', () => {
  it('drops the last rider’s Garmin say-so as another account signs in, Use my weight and heart rate from Garmin Connect included', async () => {
    const d = new CrankHogDb(`forget-garmin-${Math.random()}`)
    await d.open()
    await d.kv.bulkPut([
      { key: 'garmin.consent.weight', value: true },
      { key: 'garmin.weighIn.applied', value: { day: '2026-12-11', from: 0 } },
      { key: 'garmin.consent.heartRate', value: true },
      { key: 'garmin.restingHr.applied', value: { day: '2026-12-11', from: 0 } },
      { key: 'garmin.maxHr.applied', value: { id: 'garmin-1', from: 0 } },
      { key: 'garmin.consent.coach', value: true },
      { key: 'whoop.consent.coach', value: true },
      { key: 'hrZones.whoop', value: { maxHr: 193 } },
      { key: 'calendar.planAround', value: true },
      { key: 'someone.else', value: 1 },
    ])
    await forgetGarminHere(d)
    expect((await d.kv.toArray()).map((r) => r.key)).toEqual(['someone.else'])
    await d.delete()
  })
})
