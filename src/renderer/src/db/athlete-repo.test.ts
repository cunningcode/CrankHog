import 'fake-indexeddb/auto'
import { liveQuery } from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { athleteSnapshot, currentFtp, currentProfile, hrZonesChoiceNow, hrZonesNow, recordFtp, saveMaxHr, updateProfile } from './athlete-repo'
import { GARMIN_EDGES_KEY, GARMIN_ZONES_KEY, OWN_MAX_FIRST_KEY, SEEN_KEY, WHOOP_MAX_KEY, rememberWhoopMax, chooseZoneSource } from './hr-zones'

beforeEach(async () => {
  await db().delete()
  await db().open()
})

describe('athlete repo', () => {
  it('falls back to defaults with no data', async () => {
    expect(await athleteSnapshot()).toMatchObject({ ftpW: 200, weightKg: 75 })
  })

  it('freezes the rider’s heart-rate zones into each ride: Garmin’s five, from the best source', async () => {
    // nothing known: a guess
    expect((await athleteSnapshot()).hrZones).toEqual({ maxHr: 185, bottoms: [93, 111, 130, 148, 167], source: 'guess' })
    await updateProfile({ maxHr: 190, lthr: 168 })
    const snap = await athleteSnapshot()
    // the LTHR plays no part in the zones; it stays in the snapshot for heart-rate load
    expect(snap).toMatchObject({ lthr: 168, maxHr: 190, hrZones: { maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set' } })
    expect(await hrZonesNow()).toEqual(snap.hrZones)
    // never under a max the strap has seen on two rides
    const now = Date.now()
    await db().kv.put({ key: SEEN_KEY, value: [{ rideId: 'a', at: now - 1000, maxHr: 196 }, { rideId: 'b', at: now - 500, maxHr: 195 }] })
    expect(await hrZonesNow(now)).toMatchObject({ maxHr: 196, source: 'set', floored: true })
  })

  it('starts a ride whatever a synced zones record holds: junk rows are left out, never thrown over', async () => {
    await updateProfile({ maxHr: 190 })
    const now = Date.now()
    await db().kv.put({ key: SEEN_KEY, value: [null, 5, { rideId: 'x', at: now - 1000, maxHr: 'high' }, { rideId: 'y' }, { rideId: 'a', at: now - 1000, maxHr: 196 }, { rideId: 'b', at: now - 500, maxHr: 195 }] })
    expect((await athleteSnapshot(now)).hrZones).toMatchObject({ maxHr: 196, source: 'set', floored: true })
    // not even a list
    await db().kv.put({ key: SEEN_KEY, value: { not: 'rows' } })
    const snap = await athleteSnapshot(now)
    expect(snap).toMatchObject({ ftpW: 200, maxHr: 190 })
    expect(snap.hrZones).toMatchObject({ maxHr: 190, source: 'set' })
  })

  it('a max HR typed over the rider’s Garmin’s zones overrules them; cleared, Garmin’s are first again', async () => {
    const kv = async () => (await db().kv.get(OWN_MAX_FIRST_KEY))?.value
    // typed with no Garmin numbers: nothing to overrule, nothing written
    await saveMaxHr(188)
    expect(await kv()).toBeUndefined()
    // the Garmin's arrive later: they come first over the max typed before them
    await db().kv.put({ key: GARMIN_ZONES_KEY, value: { lthr: null, maxHr: 199, bottoms: null, at: 1 } })
    await db().kv.put({ key: GARMIN_EDGES_KEY, value: { maxHr: 199, bottoms: [102, 120, 140, 164, 180], at: 1 } })
    expect(await hrZonesChoiceNow()).toMatchObject({ zones: { source: 'garmin', own: true, maxHr: 199 }, options: [{ source: 'garmin' }, { source: 'set', maxHr: 188 }] })
    // typing a max now overrules them, on every device (synced kv), Hogbucks' pay pin included
    await saveMaxHr(190)
    expect(await kv()).toBe(true)
    expect(await hrZonesNow()).toEqual({ maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set' })
    expect((await athleteSnapshot()).hrZones).toMatchObject({ source: 'set', maxHr: 190 })
    expect(await hrZonesChoiceNow()).toMatchObject({ zones: { source: 'set' }, options: [{ source: 'garmin', maxHr: 199 }, { source: 'set', maxHr: 190 }] })
    // back to the Garmin's, by choice
    await chooseZoneSource(null)
    expect(await hrZonesNow()).toMatchObject({ source: 'garmin', own: true })
    await chooseZoneSource('set')
    // clearing the max puts the Garmin's first again
    await saveMaxHr(null)
    expect(await kv()).toBe(false)
    expect(await hrZonesChoiceNow()).toMatchObject({ zones: { source: 'garmin' }, options: [{ source: 'garmin' }] })
  })

  it('goes by the max the rider’s WHOOP has, until they type their own over it', async () => {
    await saveMaxHr(180)
    await rememberWhoopMax(193)
    expect(await hrZonesChoiceNow()).toMatchObject({ zones: { source: 'whoop', maxHr: 193 }, options: [{ source: 'whoop' }, { source: 'set' }] })
    // left out where the rider hasn't let WHOOP's numbers go
    expect(await hrZonesNow(Date.now(), { whoop: false })).toMatchObject({ source: 'set', maxHr: 180 })
    await saveMaxHr(188)
    expect(await hrZonesNow()).toMatchObject({ source: 'set', maxHr: 188 })
    await saveMaxHr(null)
    expect(await hrZonesNow()).toMatchObject({ source: 'whoop' })
    // disconnected: the record itself goes
    await rememberWhoopMax(null)
    expect(await db().kv.get(WHOOP_MAX_KEY)).toBeUndefined()
    expect(await hrZonesNow()).toMatchObject({ source: 'guess' })
  })

  it('returns the FTP effective at a given date', async () => {
    await recordFtp({ date: Date.UTC(2026, 0, 1), ftpW: 240, source: 'manual' })
    await recordFtp({ date: Date.UTC(2026, 5, 1), ftpW: 262, source: 'test-20min' })
    expect((await currentFtp(Date.UTC(2026, 2, 1)))?.ftpW).toBe(240)
    expect((await currentFtp(Date.UTC(2026, 8, 1)))?.ftpW).toBe(262)
    expect(await currentFtp(Date.UTC(2025, 0, 1))).toBeNull()
  })

  it('profile updates are effective-dated and merge with the previous entry', async () => {
    await updateProfile({ weightKg: 78, lthr: 168 })
    await new Promise((r) => setTimeout(r, 2))
    await updateProfile({ weightKg: 76.5 })
    const snap = await athleteSnapshot()
    expect(snap).toMatchObject({ weightKg: 76.5, lthr: 168 })
  })

  it('a live query of the current profile and FTP sees edits saved after it started (the Settings fields)', async () => {
    await updateProfile({ weightKg: 78, lthr: 160 })
    const seen: (number | undefined)[] = []
    const ftps: (number | undefined)[] = []
    const a = liveQuery(() => currentProfile()).subscribe({ next: (p) => seen.push(p?.lthr) })
    const b = liveQuery(() => currentFtp()).subscribe({ next: (f) => ftps.push(f?.ftpW) })
    await new Promise((r) => setTimeout(r, 20))
    await updateProfile({ lthr: 171 })
    await recordFtp({ date: Date.now(), ftpW: 255, source: 'manual' })
    await new Promise((r) => setTimeout(r, 50))
    a.unsubscribe()
    b.unsubscribe()
    expect(seen.at(-1)).toBe(171)
    expect(ftps.at(-1)).toBe(255)
  })

  it('two edits in the same millisecond keep the later one', async () => {
    await updateProfile({ maxHr: 191 })
    await updateProfile({ maxHr: 192 })
    expect((await currentProfile())?.maxHr).toBe(192)
  })

  it('edits started together all land', async () => {
    await Promise.all([updateProfile({ maxHr: 188 }), updateProfile({ weightKg: 72.5 }), updateProfile({ lthr: 165 })])
    expect(await currentProfile()).toMatchObject({ maxHr: 188, weightKg: 72.5, lthr: 165 })
  })
})
