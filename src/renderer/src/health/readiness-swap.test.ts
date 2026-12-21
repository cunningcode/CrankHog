import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ScheduledWorkout } from '@core/workout/schedule'
import { db } from '../db/db'
import { hardToday, keepPlan, keptToday, SwapChanged, swapMade, swapToday, undoSwap } from './readiness-swap'

const day = new Date().toLocaleDateString('en-CA')
const at = (h: number) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`).getTime()
const NOW = at(7)
const hard = (id: string, extra: Partial<ScheduledWorkout> = {}): ScheduledWorkout => ({
  id,
  date: day,
  workoutId: null,
  workout: { id: `w-${id}`, name: 'VO2 max', tags: [], sportType: 'bike', source: 'user', segments: [{ kind: 'steady', durationS: 3600, power: { unit: 'ftp', value: 1 } }] },
  name: `Hard ${id}`,
  source: 'manual',
  createdAt: 1,
  ...extra,
})

beforeEach(async () => {
  await db().delete()
  await db().open()
  await db().ftpHistory.add({ date: 0, ftpW: 250, source: 'manual' } as never)
})

describe('keeping the plan', () => {
  it('holds for the day it was said, and not the next', async () => {
    const now = new Date(2026, 11, 20, 7).getTime()
    expect(await keptToday(now)).toBe(false)
    await keepPlan(now)
    expect(await keptToday(now + 3_600_000)).toBe(true)
    expect(await keptToday(now + 86_400_000)).toBe(false)
  })
})

describe('the readiness swap', () => {
  // the review: it took the first hard entry in database order, an intervals.icu import (which coach cards refuse) or one done
  it('picks today’s first hard session still to do, never one imported from intervals.icu or done already', async () => {
    await db().schedule.bulkPut([hard('icu', { source: 'intervals', createdAt: 1 }), hard('ridden', { createdAt: 2 }), hard('next', { createdAt: 3 })])
    // the second was ridden this morning (a ride of its workout)
    await db().rides.put({ id: 'r1', startedAt: at(6), workoutId: 'w-ridden', simulated: false, kind: 'workout', name: 'x', createdAt: 0, updatedAt: 0 } as never)
    await db().schedule.update('ridden', { workoutId: 'w-ridden', workout: null })
    await db().workouts.put({ id: 'w-ridden', name: 'VO2 max', tags: [], sportType: 'bike', source: 'user', segments: [{ kind: 'steady', durationS: 3600, power: { unit: 'ftp', value: 1 } }] } as never)
    expect((await hardToday('rest', NOW))?.name).toBe('Hard next')
    expect(await hardToday('ready', NOW)).toBeNull()
  })

  it('swaps it, and the Undo is still there later (after leaving Home), and puts it back', async () => {
    await db().schedule.put(hard('a'))
    const offer = (await hardToday('rest', NOW))!
    const done = await swapToday(offer, NOW)
    expect(done.to).toMatch(/easy spin/i)
    expect((await db().schedule.toArray()).map((e) => e.name)).not.toContain('Hard a')
    // a fresh look, as Home coming back would have
    expect((await swapMade(NOW))?.name).toBe('Hard a')
    await undoSwap()
    expect((await db().schedule.toArray()).map((e) => e.name)).toEqual(['Hard a'])
    expect(await swapMade(NOW)).toBeNull()
  })

  // the review: Undo put the pre-swap snapshot back whatever happened since
  it('never reverts an edit made since, or brings back a session deleted since', async () => {
    await db().schedule.put(hard('a'))
    await swapToday((await hardToday('rest', NOW))!, NOW)
    // what a send to Garmin or intervals.icu writes back isn't an edit
    await db().schedule.update('a', { garminWorkoutId: 7, garminSentHash: 'h', pushedEventId: 'e' })
    expect(await swapMade(NOW)).not.toBeNull()
    // the rider renames it in the calendar
    await db().schedule.update('a', { name: 'My own spin' })
    await expect(undoSwap()).rejects.toBeInstanceOf(SwapChanged)
    expect((await db().schedule.get('a'))?.name).toBe('My own spin')
    expect(await swapMade(NOW)).toBeNull()

    await db().schedule.clear()
    await db().kv.clear()
    await db().schedule.put(hard('b'))
    await swapToday((await hardToday('rest', NOW))!, NOW)
    await db().schedule.delete('b')
    // Home coming back offers no Undo for it, and the record goes
    expect(await swapMade(NOW)).toBeNull()
    expect(await db().kv.get('readiness.swap')).toBeUndefined()
    await undoSwap()
    expect(await db().schedule.count()).toBe(0)
  })

  it('keeps the swap to try again when Undo fails', async () => {
    await db().kv.put({ key: 'readiness.swap', value: { day, name: 'Hard a', to: 'an easy spin', undo: [{ do: 'put-entry', entry: {} }] } })
    await expect(undoSwap()).rejects.toThrow()
    expect(await swapMade(NOW)).not.toBeNull()
  })
})
