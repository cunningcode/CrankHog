import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { currentProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { followGarminHeartRate, followGarminWeight, forgetGarminHealth, withoutGarminHeartRate, WEIGH_IN_APPLIED_KEY } from './garmin-health'
import { GARMIN_HEART_KEY, GARMIN_WEIGHT_KEY, setGarminConsent } from '../plan/garmin-consent'

const invoke = vi.fn()
const NOW = new Date(2026, 11, 12, 9).getTime()

function account(days: { day: string; data: Record<string, unknown> }[], permissions = ['ACTIVITY_EXPORT', 'HEALTH_EXPORT']) {
  invoke.mockImplementation(async (_channel: string, req: { op: string }) => {
    if (req.op === 'status') return { ok: true, data: { connected: true, permissions, connectedAt: 0 } }
    if (req.op === 'health') return { ok: true, data: days }
    return { ok: false, error: 'no' }
  })
}

beforeEach(async () => {
  await db().delete()
  await db().open()
  invoke.mockReset()
  forgetGarminHealth()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})

describe('Use my weight from Garmin Connect', () => {
  const on = () => setGarminConsent(GARMIN_WEIGHT_KEY, true)
  const weight = async () => (await currentProfile(Date.now() + 1))?.weightKg

  it('changes nothing while it’s off, the default', async () => {
    await db().profile.add({ from: 0, weightKg: 78 } as never)
    account([{ day: '2026-12-11', data: { weightKg: 75.45 } }])
    expect(await followGarminWeight(NOW)).toBe(false)
    expect(await weight()).toBe(78)
    expect(await db().profile.count()).toBe(1)
  })

  it('makes each new weigh-in the rider’s weight, once', async () => {
    await on()
    await db().profile.add({ from: 0, weightKg: 78 } as never)
    account([{ day: '2026-12-10', data: { weightKg: 76.2 } }, { day: '2026-12-11', data: { weightKg: 75.45 } }])
    expect(await followGarminWeight(NOW)).toBe(true)
    expect(await weight()).toBe(75.5)
    // asked again (another sync, another device's read): not applied twice
    forgetGarminHealth()
    expect(await followGarminWeight(NOW + 60_000)).toBe(false)
    expect(await db().profile.count()).toBe(2)
    // the next morning's weigh-in follows, even with another field of the profile edited since
    await db().profile.add({ from: Date.now(), weightKg: 75.5, maxHr: 190 } as never)
    account([{ day: '2026-12-12', data: { weightKg: 75.1 } }])
    forgetGarminHealth()
    expect(await followGarminWeight(Date.now() + 1000)).toBe(true)
    expect(await weight()).toBe(75.1)
  })

  // the review: a weigh-in applied the day after it was taken stood in the way of the next one, taken that day
  it('lets a weigh-in follow one applied on its own day', async () => {
    await on()
    await db().profile.add({ from: 0, weightKg: 78 } as never)
    account([{ day: '2026-12-11', data: { weightKg: 77 } }])
    expect(await followGarminWeight(NOW)).toBe(true)
    account([{ day: '2026-12-12', data: { weightKg: 76.5 } }])
    forgetGarminHealth()
    expect(await followGarminWeight(NOW + 3_600_000)).toBe(true)
    expect(await weight()).toBe(76.5)
  })

  it('never sets a first weight, and never goes over a weight typed on the weigh-in’s day or later', async () => {
    await on()
    account([{ day: '2026-12-11', data: { weightKg: 75 } }])
    expect(await followGarminWeight(NOW)).toBe(false)
    expect(await db().profile.count()).toBe(0)
    // typed on the evening of the 11th: it stands over that morning's weigh-in
    await db().profile.add({ from: new Date(2026, 11, 11, 20).getTime(), weightKg: 80 } as never)
    forgetGarminHealth()
    expect(await followGarminWeight(NOW)).toBe(false)
    expect(await weight()).toBe(80)
    // typed on the 10th: the 11th's weigh-in is newer
    await db().profile.clear()
    await db().profile.add({ from: new Date(2026, 11, 10, 20).getTime(), weightKg: 80 } as never)
    forgetGarminHealth()
    expect(await followGarminWeight(NOW)).toBe(true)
    expect(await weight()).toBe(75)
  })

  it('never brings back a weigh-in older than the last one applied', async () => {
    await on()
    await db().profile.add({ from: 0, weightKg: 78 } as never)
    await db().kv.put({ key: WEIGH_IN_APPLIED_KEY, value: { day: '2026-12-12', from: 0 } })
    account([{ day: '2026-12-11', data: { weightKg: 75 } }])
    expect(await followGarminWeight(NOW)).toBe(false)
    expect(await weight()).toBe(78)
  })

  it('stops when it’s turned off, and the weight stays as it is', async () => {
    await on()
    await db().profile.add({ from: 0, weightKg: 78 } as never)
    account([{ day: '2026-12-11', data: { weightKg: 76 } }])
    expect(await followGarminWeight(NOW)).toBe(true)
    await setGarminConsent(GARMIN_WEIGHT_KEY, false)
    account([{ day: '2026-12-12', data: { weightKg: 74 } }])
    forgetGarminHealth()
    expect(await followGarminWeight(NOW + 3_600_000)).toBe(false)
    expect(await weight()).toBe(76)
  })

  it('reads nothing without Health shared', async () => {
    await on()
    await db().profile.add({ from: 0, weightKg: 78 } as never)
    account([{ day: '2026-12-11', data: { weightKg: 75 } }], ['ACTIVITY_EXPORT'])
    expect(await followGarminWeight(NOW)).toBe(false)
    expect(await weight()).toBe(78)
  })
})

describe('Use my heart rate from Garmin Connect', () => {
  const on = () => setGarminConsent(GARMIN_HEART_KEY, true)
  const at = (day: number, hour = 8) => new Date(2026, 11, day, hour).getTime()
  const profile = async () => currentProfile(Date.now() + 1)
  /** Resting HR by day, the 12th last: [6th … 12th]. */
  const week = (bpm: number[], last = 12) => bpm.map((restingHr, i) => ({ day: `2026-12-${String(last - bpm.length + 1 + i).padStart(2, '0')}`, data: { restingHr } }))
  const ride = (id: string, startedAt: number, maxHr: number) =>
    db().activities.put({ id, startedAt, sport: 'Ride', subSport: null, name: 'Ride', movingS: 3600, distanceM: null, avgHr: null, maxHr, hrLoad: null, trainingEffect: null, garminLoad: null, device: 'Edge 840', source: 'garmin' })
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

  beforeEach(() => {
    // the profile rows it writes are dated by the clock, so the clock is the test's
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('changes nothing once the rider has turned it off', async () => {
    await setGarminConsent(GARMIN_HEART_KEY, false)
    await db().profile.add({ from: 0, restHr: 52, maxHr: 182 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    await ride('garmin-1', at(10), 186)
    await ride('garmin-2', at(5), 184)
    expect(await followGarminHeartRate(NOW)).toBe(false)
    expect(await profile()).toMatchObject({ restHr: 52, maxHr: 182 })
    expect(await db().profile.count()).toBe(1)
  })

  it('makes resting HR the middle of Garmin’s last seven days, once, and moves it only 2 bpm or more', async () => {
    await on()
    await db().profile.add({ from: 0, restHr: 52, lthr: 165, weightKg: 70 } as never)
    // last night's 58 is outvoted by the week
    account(week([48, 47, 46, 47, 49, 47, 58]))
    expect(await followGarminHeartRate(NOW)).toBe(true)
    // threshold HR is never touched: Garmin doesn't share it
    expect(await profile()).toMatchObject({ restHr: 47, lthr: 165, weightKg: 70 })
    // asked again (another sync, another device's read): not applied twice
    forgetGarminHealth()
    later(60_000)
    expect(await followGarminHeartRate(Date.now())).toBe(false)
    expect(await db().profile.count()).toBe(2)
    // the next day: a bpm off is a wobble, not a change
    vi.setSystemTime(at(13, 9))
    account(week([47, 46, 47, 49, 47, 58, 48], 13))
    forgetGarminHealth()
    expect(await followGarminHeartRate(Date.now())).toBe(false)
    // the day after, 2 bpm down follows
    vi.setSystemTime(at(14, 9))
    account(week([45, 44, 45, 46, 44, 45, 45], 14))
    forgetGarminHealth()
    expect(await followGarminHeartRate(Date.now())).toBe(true)
    expect((await profile())?.restHr).toBe(45)
  })

  it('raises max HR to the highest a Garmin activity saw, never for a spike and never down', async () => {
    await on()
    await db().profile.add({ from: 0, maxHr: 182 } as never)
    account([])
    await ride('garmin-spike', at(11), 214)
    await ride('garmin-1', at(10), 186)
    await ride('garmin-2', at(5), 184)
    expect(await followGarminHeartRate(NOW)).toBe(true)
    expect((await profile())?.maxHr).toBe(186)
    // a max the rider types higher stays: Garmin never lowers it
    later(1000)
    await db().profile.add({ from: Date.now(), maxHr: 195 } as never)
    later(1000)
    expect(await followGarminHeartRate(Date.now())).toBe(false)
    expect((await profile())?.maxHr).toBe(195)
  })

  it('never fills an empty field', async () => {
    await on()
    await db().profile.add({ from: 0, weightKg: 75 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    await ride('garmin-1', at(10), 186)
    await ride('garmin-2', at(5), 184)
    expect(await followGarminHeartRate(NOW)).toBe(false)
    const p = await profile()
    expect(p?.restHr).toBeUndefined()
    expect(p?.maxHr).toBeUndefined()
    expect(await db().profile.count()).toBe(1)
  })

  it('never goes over numbers typed on the day of Garmin’s figure or later', async () => {
    await on()
    // typed this morning, after the 10th's ride and on the day of the newest resting HR
    await db().profile.add({ from: at(12, 7), restHr: 55, maxHr: 180 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    await ride('garmin-1', at(10), 186)
    await ride('garmin-2', at(5), 184)
    expect(await followGarminHeartRate(NOW)).toBe(false)
    expect(await profile()).toMatchObject({ restHr: 55, maxHr: 180 })
    // the next day brings a new figure and a new ride: they count, the 10th's 186 still doesn't
    vi.setSystemTime(at(13, 19))
    account(week([47, 47, 47, 47, 47, 47, 47], 13))
    await ride('garmin-3', at(13, 17), 183)
    forgetGarminHealth()
    expect(await followGarminHeartRate(Date.now())).toBe(true)
    expect(await profile()).toMatchObject({ restHr: 47, maxHr: 183 })
  })

  it('stops when it’s turned off, and the numbers stay as they are', async () => {
    await on()
    await db().profile.add({ from: 0, restHr: 52, maxHr: 182 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    await ride('garmin-1', at(10), 186)
    await ride('garmin-2', at(5), 184)
    expect(await followGarminHeartRate(NOW)).toBe(true)
    await setGarminConsent(GARMIN_HEART_KEY, false)
    vi.setSystemTime(at(13, 9))
    account(week([43, 43, 43, 43, 43, 43, 43], 13))
    await ride('garmin-3', at(13), 190)
    forgetGarminHealth()
    expect(await followGarminHeartRate(Date.now())).toBe(false)
    expect(await profile()).toMatchObject({ restHr: 47, maxHr: 186 })
  })

  it('reads resting HR only with Health shared; max HR comes from the activities', async () => {
    await on()
    await db().profile.add({ from: 0, restHr: 52, maxHr: 182 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]), ['ACTIVITY_EXPORT'])
    await ride('garmin-1', at(10), 186)
    await ride('garmin-2', at(5), 184)
    expect(await followGarminHeartRate(NOW)).toBe(true)
    expect(await profile()).toMatchObject({ restHr: 52, maxHr: 186 })
  })

  it('is on for a rider who never touched the switch', async () => {
    await db().profile.add({ from: 0, restHr: 52 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    expect(await followGarminHeartRate(NOW)).toBe(true)
    expect(await profile()).toMatchObject({ restHr: 47 })
  })

  it('tells Garmin’s numbers from typed ones for an AI without the say-so', async () => {
    await db().profile.add({ from: 0, restHr: 52, maxHr: 182, lthr: 165 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    await followGarminHeartRate(NOW)
    // resting came from Garmin, max and threshold were typed
    expect(await withoutGarminHeartRate(await profile(), Date.now() + 1)).toMatchObject({ maxHr: 182, lthr: 165 })
    expect((await withoutGarminHeartRate(await profile(), Date.now() + 1))?.restHr).toBeUndefined()
    // typed again: the rider's own
    later(1000)
    await db().profile.add({ from: Date.now(), restHr: 50, maxHr: 182 } as never)
    expect((await withoutGarminHeartRate(await profile(), Date.now() + 1))?.restHr).toBe(50)
  })

  it('keeps a typed resting HR the rider’s own when Garmin’s is as good as the same', async () => {
    await db().profile.add({ from: 0, restHr: 48 } as never)
    account(week([47, 47, 47, 47, 47, 47, 47]))
    expect(await followGarminHeartRate(NOW)).toBe(false)
    expect((await withoutGarminHeartRate(await profile(), Date.now() + 1))?.restHr).toBe(48)
  })
})
