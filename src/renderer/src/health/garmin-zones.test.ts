import 'fake-indexeddb/auto'
import { gzipSync, strToU8 } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { hrZonesNow, saveMaxHr, updateProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { connectZones, rememberGarminZones } from '../db/hr-zones'
import { GARMIN_HEART_KEY, garminConsent, setGarminConsent } from '../plan/garmin-consent'
import { forgetGarminDetail } from '../plan/garmin-detail'
import { followGarminZones, forgetGarminZones } from './garmin-zones'

const NOW = new Date(2026, 11, 22, 12).getTime()
const DAY = 86_400_000
const invoke = vi.fn()
let status: Record<string, unknown>
/** Each activity's zone tops in its FIT detail file, or null for a file without zones. */
let files: Record<string, number[] | null>

const TOPS = [97, 116, 136, 155, 175, 194]
const ZONES = { maxHr: 194, bottoms: [98, 117, 137, 156, 176] }

const activity = (id: string, daysAgo: number, sport = 'Ride') =>
  db().activities.put({ id: `garmin-${id}`, garminId: id, garmin: { files: { fit: true } }, startedAt: NOW - daysAgo * DAY, sport, subSport: null, name: sport, movingS: 3600, distanceM: null, avgHr: null, maxHr: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'garmin' } as never)

beforeEach(async () => {
  await db().delete()
  await db().open()
  await forgetGarminZones()
  forgetGarminDetail()
  status = { connected: true, permissions: ['ACTIVITY_EXPORT'], connectedAt: 0 }
  files = {}
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string, req: { op?: string; path?: string }) => {
    if (channel === 'garmin' && req.op === 'status') return { ok: true, data: status }
    const id = /garmin\/detail\/(\w+)\.fit/.exec(req.path ?? '')?.[1]
    if (channel !== 'cloud.getBlob' || !id || files[id] === undefined) return { ok: false, code: 'offline' }
    const start = Math.round(NOW / 1000)
    const zones = files[id] ? [{ session: 0, hrS: [0, 60, 60, 60, 60, 60], hrTop: files[id] }] : []
    return { ok: true, bytes: gzipSync(strToU8(JSON.stringify({ v: 1, start, sessions: [{ start: 0, sport: 'cycling' }], zones }))) }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})

describe('zones from Garmin Connect', () => {
  it('become the rider’s with the switch never touched, over a max typed before, and a max typed after overrules them', async () => {
    await updateProfile({ maxHr: 180 })
    await activity('1', 1)
    files['1'] = TOPS
    expect(await garminConsent(GARMIN_HEART_KEY)).toBe(true)
    expect(await followGarminZones(NOW)).toBe(true)
    expect(await hrZonesNow()).toEqual({ ...ZONES, source: 'garmin', own: true })
    // the same activity isn't read twice
    expect(await followGarminZones(NOW)).toBe(false)
    await saveMaxHr(188)
    expect(await hrZonesNow()).toMatchObject({ source: 'set', maxHr: 188 })
  })

  it('leaves a rider who turned the switch off alone, and turning it off puts their zones back', async () => {
    await activity('1', 1)
    files['1'] = TOPS
    await setGarminConsent(GARMIN_HEART_KEY, false)
    expect(await followGarminZones(NOW)).toBe(false)
    expect(invoke).not.toHaveBeenCalled()
    expect(await connectZones()).toBeNull()
    await setGarminConsent(GARMIN_HEART_KEY, true)
    expect(await followGarminZones(NOW)).toBe(true)
    await setGarminConsent(GARMIN_HEART_KEY, false)
    expect(await hrZonesNow()).toMatchObject({ source: 'guess' })
  })

  it('reads a ride’s before a newer run’s, and passes over a file with none', async () => {
    await activity('run', 1, 'Run')
    await activity('bare', 2)
    await activity('ride', 3)
    files = { run: [100, 120, 140, 160, 180, 200], bare: null, ride: TOPS }
    expect(await followGarminZones(NOW)).toBe(true)
    expect(await connectZones()).toMatchObject({ activityId: 'garmin-ride', ...ZONES })
  })

  it('tries again after a file that wouldn’t come', async () => {
    await activity('1', 1)
    expect(await followGarminZones(NOW)).toBe(false)
    files['1'] = TOPS
    expect(await followGarminZones(NOW)).toBe(true)
  })

  it('takes the newer of these and a FIT file imported by hand', async () => {
    await activity('1', 5)
    files['1'] = TOPS
    await followGarminZones(NOW)
    await rememberGarminZones({ lthr: null, maxHr: 190, bottoms: null, at: NOW - 9 * DAY })
    expect(await hrZonesNow()).toMatchObject({ maxHr: 194 })
    await rememberGarminZones({ lthr: null, maxHr: 191, bottoms: null, at: NOW - DAY })
    expect(await hrZonesNow()).toMatchObject({ maxHr: 191 })
  })

  it('go with the connection or its activities permission, and the imported ones stay', async () => {
    await activity('1', 1)
    files['1'] = TOPS
    await rememberGarminZones({ lthr: null, maxHr: 190, bottoms: null, at: NOW - 9 * DAY })
    await followGarminZones(NOW)
    status = { connected: true, permissions: ['HEALTH_EXPORT'] }
    await followGarminZones(NOW)
    expect(await connectZones()).toBeNull()
    expect(await hrZonesNow()).toMatchObject({ source: 'garmin', maxHr: 190 })
  })
})
