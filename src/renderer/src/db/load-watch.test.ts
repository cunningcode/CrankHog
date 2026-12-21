import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, dateKey, dateKeyToMs } from '@core/workout/schedule'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { db } from './db'
import { currentLoadWarnings, dismissLoadWarnings, unseenLoadWarnings } from './load-watch'

const NOW = new Date(2026, 11, 20, 9).getTime()
const TODAY = dateKey(NOW)
const at = (daysAgo: number) => dateKeyToMs(addDays(TODAY, -daysAgo)) + 8 * 3_600_000

const run = (id: string, daysAgo: number, movingS: number, more: Record<string, unknown> = {}) =>
  db().activities.put({ id, startedAt: at(daysAgo), sport: 'running', subSport: null, name: 'Run', movingS, distanceM: null, avgHr: null, maxHr: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'fit', group: 'run', ...more } as never)
const plan = (id: string, inDays: number, durationS: number) =>
  db().schedule.put({ id, date: addDays(TODAY, inDays), workoutId: null, workout: null, name: 'Long run', source: 'manual', sport: 'run', session: { durationS }, createdAt: 0 } as never)

beforeEach(async () => {
  await db().delete()
  await db().open()
  window.crankhog = { invoke: async () => ({ ok: true, data: { connected: false, permissions: [] } }), on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  await run('r1', 5, 3600)
})

describe('load warnings from the rider’s own data', () => {
  it('compares the runs planned this week with the ones done, walks left out', async () => {
    await run('w1', 6, 3 * 3600, { sport: 'hiking' })
    await plan('p1', 3, 5400)
    expect((await currentLoadWarnings(NOW)).map((w) => w.kind)).toEqual(['long-run'])
  })

  it('stops warning about today’s run once a run is in', async () => {
    await plan('p1', 0, 5400)
    expect(await currentLoadWarnings(NOW)).toHaveLength(1)
    await run('r2', 0, 5400)
    expect(await currentLoadWarnings(NOW)).toEqual([])
  })

  it('leaves Garmin’s runs out where the caller may not use them', async () => {
    await run('g1', 4, 7200, { source: 'garmin' })
    await plan('p1', 3, 5400)
    expect(await currentLoadWarnings(NOW)).toEqual([])
    expect(await currentLoadWarnings(NOW, { garmin: false })).toHaveLength(1)
  })

  it('stays away for a week after Got it, that kind alone', async () => {
    await plan('p1', 3, 5400)
    const [w] = await unseenLoadWarnings(NOW)
    await dismissLoadWarnings([w!.kind], NOW)
    expect(await unseenLoadWarnings(NOW)).toEqual([])
    // eight days on, another long run well past the last
    const later = NOW + 8 * 86_400_000
    await db().schedule.clear()
    await plan('p2', 10, 7200)
    expect(await unseenLoadWarnings(later)).toHaveLength(1)
  })
})
