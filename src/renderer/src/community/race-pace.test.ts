import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, type OtherActivity } from '../db/db'
import { fetchRacePace, PaceHiccup, PaceRefused, paceFrom, paceKey, savedPaces } from './race-pace'

const h = vi.hoisted(() => ({ asked: [] as string[], reply: 'ok' as string, blobs: new Set<string>() }))

/** A made-up bike leg: 20 km flat at 10 m/s, then 2 km at 6 % at 5 m/s. */
function legRecords() {
  const t0 = Date.UTC(2026, 11, 6, 16)
  const out: { timestamp: Date; distance: number; altitude: number; speed: number }[] = []
  let d = 0
  let a = 20
  for (let i = 0; i < 2400; i++) {
    const v = i < 2000 ? 10 : 5
    d += v
    if (i >= 2000) a += v * 0.06
    out.push({ timestamp: new Date(t0 + i * 1000), distance: d, altitude: a, speed: v })
  }
  return out
}

vi.mock('../platform/bridge', () => ({
  bridge: () => ({
    invoke: async (channel: string, req: { id: string; path?: string }) => {
      if (channel === 'cloud.getBlob') {
        h.asked.push(`blob:${req.path}`)
        if (h.reply === 'network') return { ok: false, code: 'offline', error: 'No network' }
        return h.blobs.has(req.path!) ? { ok: true, bytes: new Uint8Array([1, 2, 3]) } : { ok: false, code: 'missing', error: 'Not found' }
      }
      h.asked.push(`${channel}:${req.id}`)
      if (h.reply === 'refuse') throw new Error("Error invoking remote method 'intervals.activityFit': Error: intervals.icu won’t pass this ride’s file on (one it got from Strava, or from Garmin, which it may not share).")
      if (h.reply === 'network') throw new Error("Error invoking remote method 'intervals.activityFit': Error: Network error calling intervals.icu: fetch failed")
      if (h.reply === 'busy') throw new Error("Error invoking remote method 'intervals.activityFit': Error: intervals.icu is busy with too many requests just now: try again in a few minutes.")
      if (h.reply === 'big') throw new Error("Error invoking remote method 'intervals.activityFit': Error: intervals.icu sent more than 30000000 bytes")
      if (h.reply === 'timeout') throw new Error("Error invoking remote method 'intervals.activityFit': Error: Network error calling intervals.icu: The operation was aborted due to timeout")
      if (h.reply === 'failing') throw new Error("Error invoking remote method 'intervals.activityFit': Error: intervals.icu returned 500")
      return { bytes: new Uint8Array([1, 2, 3]) }
    },
  }),
}))
vi.mock('fit-file-parser', () => ({
  default: class {
    async parseAsync() {
      return { records: legRecords(), sessions: [{ sport: 'cycling', sub_sport: 'road', start_time: new Date(Date.UTC(2026, 11, 6, 16)) }] }
    }
  },
}))

const activity = (id: string, externalId: string | null, source = 'intervals'): OtherActivity =>
  ({ id, startedAt: Date.UTC(2026, 11, 6, 16), sport: 'Ride', subSport: null, name: 'La Quinta Road Cycling', movingS: 2400, distanceM: 22_000, avgHr: 150, maxHr: 164, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source, group: 'ride', icuLoad: 150, externalId, climbM: 158 }) as OtherActivity

beforeEach(async () => {
  h.asked = []
  h.reply = 'ok'
  h.blobs.clear()
  await db().delete()
  await db().open()
})

describe('a past race’s pace by grade on this device', () => {
  it('knows where a race’s ride comes from: intervals.icu, a FIT file in the history, or nowhere', async () => {
    await db().activities.put(activity('icu-i9', 'i9'))
    expect(await paceFrom({ id: 'icu-i9', from: 'found' })).toEqual({ kind: 'intervals', activityId: 'i9' })
    // a FIT import matched to intervals.icu reads from there too
    await db().activities.put(activity('fit-x', 'i10', 'fit'))
    expect(await paceFrom({ id: 'fit-x', from: 'found' })).toEqual({ kind: 'intervals', activityId: 'i10' })
    await db().rideStreams.put({ rideId: 'fit-abc', distance: new Float32Array([0, 10]), altitude: new Float32Array([5, 5]) } as never)
    expect(await paceFrom({ id: 'fit-abc', from: 'found' })).toEqual({ kind: 'fit', rideId: 'fit-abc' })
    expect(await paceFrom({ id: 'added-1', from: 'added' })).toEqual({ kind: 'none' })
    expect(await paceFrom({ id: 'gone', from: 'found' })).toEqual({ kind: 'none' })
  })

  it('reads a Garmin race from Garmin’s file while it’s kept, then from intervals.icu’s copy', async () => {
    const at = Date.UTC(2026, 11, 6, 16)
    const leg = { ...activity('garmin-222', 'i9', 'garmin'), garminId: '222', garminParentId: '111' } as OtherActivity
    await db().activities.put(leg)
    expect(await paceFrom({ id: 'garmin-222', from: 'found' }, at + 86_400_000)).toEqual({ kind: 'garmin', activityId: '222', parentId: '111' })
    // past the server's 30 days, the intervals.icu copy it replaced (its id kept on the row)
    expect(await paceFrom({ id: 'garmin-222', from: 'found' }, at + 31 * 86_400_000)).toEqual({ kind: 'intervals', activityId: 'i9' })
  })

  it('reads the leg’s own file, else its multisport parent’s', async () => {
    const at = Date.UTC(2026, 11, 6, 16)
    await db().activities.put({ ...activity('garmin-222', null, 'garmin'), garminId: '222', garminParentId: '111' } as OtherActivity)
    h.blobs.add('garmin/111.fit')
    const p = await fetchRacePace({ id: 'garmin-222', from: 'found', distanceM: 22_000 }, at + 86_400_000)
    expect(h.asked).toEqual(['blob:garmin/222.fit', 'blob:garmin/111.fit'])
    expect(p.source).toBe('fit')
  })

  it('waits hours, not a week, for the file of a race Garmin sent only just now', async () => {
    const at = Date.UTC(2026, 11, 6, 16)
    await db().activities.put({ ...activity('garmin-222', null, 'garmin'), garminId: '222' } as OtherActivity)
    const fresh = fetchRacePace({ id: 'garmin-222', from: 'found', distanceM: 22_000 }, at + 3_600_000)
    await expect(fresh).rejects.toThrow(/hasn’t sent this ride’s file yet/)
    await expect(fresh).rejects.not.toBeInstanceOf(PaceRefused)
    await expect(fetchRacePace({ id: 'garmin-222', from: 'found', distanceM: 22_000 }, at + 5 * 86_400_000)).rejects.toBeInstanceOf(PaceRefused)
    // one that replaced an intervals.icu copy reads that copy's file instead
    await db().activities.put({ ...activity('garmin-223', 'i9', 'garmin'), garminId: '223' } as OtherActivity)
    expect((await fetchRacePace({ id: 'garmin-223', from: 'found', distanceM: 22_000 }, at + 5 * 86_400_000)).source).toBe('intervals')
    expect(h.asked).toContain('intervals.activityFit:i9')
    h.reply = 'network'
    await expect(fetchRacePace({ id: 'garmin-222', from: 'found', distanceM: 22_000 }, at + 5 * 86_400_000)).rejects.toBeInstanceOf(PaceHiccup)
  })

  it('reads a race’s ride from intervals.icu’s FIT file and keeps only its summary by grade', async () => {
    await db().activities.put(activity('icu-i9', 'i9'))
    const p = await fetchRacePace({ id: 'icu-i9', from: 'found', distanceM: 22_000 }, 123)
    expect(h.asked).toEqual(['intervals.activityFit:i9'])
    expect(p.source).toBe('intervals')
    expect(p.at).toBe(123)
    expect(p.distanceM).toBeGreaterThan(20_000)
    const kept = await savedPaces(['icu-i9', 'other'])
    expect(kept.get('icu-i9')).toEqual(p)
    expect(kept.has('other')).toBe(false)
    expect((await db().kv.get(paceKey('icu-i9')))!.value).toEqual(p)
  })

  it('reads one imported as a FIT file from its streams in the history', async () => {
    const recs = legRecords()
    await db().rideStreams.put({ rideId: 'fit-abc', distance: Float32Array.from(recs, (r) => r.distance), altitude: Float32Array.from(recs, (r) => r.altitude) } as never)
    const p = await fetchRacePace({ id: 'fit-abc', from: 'found', distanceM: 22_000 })
    expect(p.source).toBe('fit')
    expect(h.asked).toEqual([])
    expect(p.bins.some(([k]) => k * 0.25 > 5)).toBe(true)
  })

  it('keeps nothing for a file that doesn’t match its race', async () => {
    await db().activities.put(activity('icu-i9', 'i9'))
    await expect(fetchRacePace({ id: 'icu-i9', from: 'found', distanceM: 90_000 })).rejects.toThrow(/doesn’t match the race/)
    expect(await savedPaces(['icu-i9'])).toEqual(new Map())
  })

  it('tells a refusal (worth asking much later) from a hiccup (worth asking next time), in main’s own words', async () => {
    await db().activities.put(activity('icu-i9', 'i9'))
    h.reply = 'refuse'
    const refused = await fetchRacePace({ id: 'icu-i9', from: 'found', distanceM: 22_000 }).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(PaceRefused)
    expect((refused as Error).message).toMatch(/^intervals\.icu won’t pass/)
    h.reply = 'network'
    const hiccup = await fetchRacePace({ id: 'icu-i9', from: 'found', distanceM: 22_000 }).catch((e: unknown) => e)
    expect(hiccup).toBeInstanceOf(PaceHiccup)
    expect((hiccup as Error).message).toMatch(/^Network error calling intervals\.icu/)
  })

  it('refuses a file too big to read, and tells a hiccup from a failure that’s this ride’s', async () => {
    await db().activities.put(activity('icu-i9', 'i9'))
    const tried = async (reply: string) => {
      h.reply = reply
      return fetchRacePace({ id: 'icu-i9', from: 'found', distanceM: 22_000 }).then(
        () => new Error('read'),
        (e: unknown) => e as Error,
      )
    }
    const big = await tried('big')
    expect(big).toBeInstanceOf(PaceRefused)
    expect(big.message).toBe('This ride’s file is too big to read (over 30 MB).')
    expect(await tried('busy')).toBeInstanceOf(PaceHiccup)
    // a download that timed out (a big file on a slow link) or intervals.icu failing on it: this ride's, not a hiccup
    for (const reply of ['timeout', 'failing']) {
      const e = await tried(reply)
      expect(e).not.toBeInstanceOf(PaceHiccup)
      expect(e).not.toBeInstanceOf(PaceRefused)
    }
  })

  it('says why when there’s no ride to read', async () => {
    await expect(fetchRacePace({ id: 'added-1', from: 'added', distanceM: 90_000 })).rejects.toThrow(/added by hand/)
    await expect(fetchRacePace({ id: 'lost', from: 'found', distanceM: 90_000 })).rejects.toThrow(/isn’t anywhere CrankHog can read it/)
    await expect(fetchRacePace({ id: 'added-1', from: 'added', distanceM: 90_000 })).rejects.toBeInstanceOf(PaceRefused)
  })
})
