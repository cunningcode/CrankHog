import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { db, type OtherActivity } from '../db/db'
import { GARMIN_HIDDEN_KEY, removeActivity } from './activities-repo'
import { GARMIN_CURSOR_KEY, syncGarminActivities } from './garmin-activities'

const invoke = vi.fn()
const at = (h: number) => new Date(2026, 11, 12, h).getTime()

const summary = (activityId: string, startedAt: number, extra: Record<string, unknown> = {}) => ({
  activityId,
  type: 'RUNNING',
  name: 'Norfolk Running',
  start: startedAt / 1000,
  durationS: 2500,
  movingS: 2400,
  distanceM: 8000,
  avgHr: 150,
  device: 'Forerunner 965',
  ...extra,
})

/** The account as a stand-in: connected or not, and the rows Garmin pushed, each with its counter. */
function account(connected: boolean, rows: { activityId: string; data: unknown; seq: number }[] = []) {
  invoke.mockImplementation(async (channel: string, req: { op: string; since?: number }) => {
    if (channel !== 'garmin') throw new Error(channel)
    if (req.op === 'status') return { ok: true, data: { connected, permissions: ['ACTIVITY_EXPORT'], connectedAt: at(0) } }
    if (req.op === 'activities') return { ok: true, data: rows.filter((r) => r.seq > (req.since ?? 0)) }
    return { ok: false, error: 'no' }
  })
}

const icuRow = (extra: Partial<OtherActivity> = {}): OtherActivity => ({
  id: 'icu-i1',
  startedAt: at(7) + 3_000,
  sport: 'Run',
  subSport: null,
  name: 'Morning Run',
  movingS: 2400,
  distanceM: 8000,
  avgHr: 150,
  maxHr: 170,
  hrLoad: null,
  trainingEffect: null,
  garminLoad: null,
  device: null,
  source: 'intervals',
  group: 'run',
  externalId: 'i1',
  icuLoad: 58,
  notes: 'felt good',
  ...extra,
})

beforeEach(async () => {
  await db().delete()
  await db().open()
  invoke.mockReset()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})

describe('syncGarminActivities', () => {
  it('adds what Garmin pushed and remembers how far it read', async () => {
    account(true, [
      { activityId: '1', data: summary('1', at(7)), seq: 4 },
      { activityId: '2', data: summary('2', at(12), { type: 'LAP_SWIMMING', distanceM: 1500 }), seq: 9 },
    ])
    const r = await syncGarminActivities()
    expect(r).toMatchObject({ connected: true, added: 2 })
    const rows = await db().activities.toArray()
    expect(rows.map((a) => [a.id, a.source, a.group, a.device])).toEqual([
      ['garmin-1', 'garmin', 'run', 'Forerunner 965'],
      ['garmin-2', 'garmin', 'swim', 'Forerunner 965'],
    ])
    expect((await db().kv.get(GARMIN_CURSOR_KEY))?.value).toBe(9)
    // the next read asks only for what's newer
    invoke.mockClear()
    await syncGarminActivities()
    expect(invoke.mock.calls.find(([, req]) => (req as { op: string }).op === 'activities')![1]).toEqual({ op: 'activities', since: 9 })
  })

  it('takes the place of intervals.icu’s copy, keeping its load and the rider’s notes', async () => {
    await db().activities.put(icuRow())
    account(true, [{ activityId: '1', data: summary('1', at(7)), seq: 1 }])
    const r = await syncGarminActivities()
    expect(r).toMatchObject({ replaced: 1 })
    const rows = await db().activities.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'garmin-1', source: 'garmin', icuLoad: 58, hrLoad: null, notes: 'felt good' })
    // saved for the twin's return at once: a disconnect done in Garmin Connect deletes the rows before any device can
    expect((await db().kv.get('garmin.activities.carry'))?.value).toEqual({ i1: { notes: 'felt good' } })
  })

  it('leaves out one the rider removed here', async () => {
    account(true, [{ activityId: '1', data: summary('1', at(7)), seq: 1 }])
    await syncGarminActivities()
    const [row] = await db().activities.toArray()
    await removeActivity(row!)
    expect((await db().kv.get(GARMIN_HIDDEN_KEY))?.value).toEqual(['1'])
    await db().kv.delete(GARMIN_CURSOR_KEY)
    await syncGarminActivities()
    expect(await db().activities.count()).toBe(0)
  })

  it('drops this device’s Garmin rows once the account says it isn’t connected, and nothing else', async () => {
    account(true, [{ activityId: '1', data: summary('1', at(7)), seq: 1 }])
    await syncGarminActivities()
    await db().activities.put(icuRow({ id: 'icu-i2', startedAt: at(15), externalId: 'i2' }))
    await db().kv.bulkPut([
      { key: 'garmin.workouts.removeLater.42', value: { workoutId: 42, at: 0, tries: 0, lastAt: 0 } },
      { key: 'garmin.workouts.sendLater.e1', value: { entryId: 'e1', at: 0, tries: 0, lastAt: 0 } },
    ])
    account(false)
    const r = await syncGarminActivities()
    expect(r).toMatchObject({ connected: false, removed: 1 })
    expect((await db().activities.toArray()).map((a) => a.id)).toEqual(['icu-i2'])
    expect(await db().kv.get(GARMIN_CURSOR_KEY)).toBeUndefined()
    // Garmin workouts waiting to be removed or sent again are given up: nothing can reach them now
    expect(await db().kv.where('key').startsWith('garmin.workouts.').count()).toBe(0)
  })

  it('changes nothing when the account can’t be read (signed out, offline)', async () => {
    await db().activities.put({ ...icuRow(), id: 'garmin-9', source: 'garmin', garminId: '9' })
    invoke.mockResolvedValue({ ok: false, error: 'Signed out of the cloud.' })
    await expect(syncGarminActivities()).rejects.toThrow('Signed out')
    expect(await db().activities.count()).toBe(1)
  })
})
