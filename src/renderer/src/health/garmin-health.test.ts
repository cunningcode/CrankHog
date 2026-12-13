import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { currentProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { followGarminWeight, forgetGarminHealth, WEIGH_IN_APPLIED_KEY } from './garmin-health'
import { GARMIN_WEIGHT_KEY, setGarminConsent } from '../plan/garmin-consent'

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
