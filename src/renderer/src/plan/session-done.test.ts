import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, dateKey, dateKeyToMs, type ScheduledWorkout } from '@core/workout/schedule'
import { db, type OtherActivity } from '../db/db'
import { removeActivity } from './activities-repo'
import { countAs, foldConfirmed, markDone, plannedFor, recordedFor, uncount } from './session-done'

const today = dateKey(Date.now())
const yesterday = addDays(today, -1)
const at = (h: number) => dateKeyToMs(yesterday) + h * 3_600_000
const swim = (over: Partial<ScheduledWorkout> = {}): ScheduledWorkout => ({ id: 'e1', date: yesterday, workoutId: null, workout: null, name: 'Easy technique swim', source: 'manual', sport: 'swim', session: { durationS: 1800, distanceM: 1100 }, createdAt: 0, ...over })
const recorded = (over: Partial<OtherActivity> = {}): OtherActivity => ({ id: 'garmin-9', startedAt: at(7), sport: 'LAP_SWIMMING', subSport: null, name: 'Pool Swim', movingS: 1900, distanceM: 1120, avgHr: 130, maxHr: 150, hrLoad: 25, trainingEffect: null, garminLoad: null, device: 'Forerunner 965', source: 'garmin', group: 'swim', garminId: '9', ...over })

beforeEach(async () => {
  await db().delete()
  await db().open()
})

describe('marking a session done by hand', () => {
  it('puts how it went on its day, tied to it, and removing that opens it again', async () => {
    await db().schedule.put(swim())
    const a = await markDone('e1', { group: 'swim', label: 'Easy technique swim', durationS: 1800, distanceM: 1100, effort: 'easy' })
    expect(dateKey(a.startedAt)).toBe(yesterday)
    expect(await db().schedule.get('e1')).toMatchObject({ doneBy: a.id })
    expect((await plannedFor(a))?.entry.id).toBe('e1')
    await removeActivity(a)
    expect(await db().schedule.get('e1')).not.toHaveProperty('doneBy')
  })

  it('refuses a day that hasn’t come', async () => {
    await db().schedule.put(swim({ date: addDays(today, 2) }))
    await expect(markDone('e1', { group: 'swim', durationS: 1800 })).rejects.toThrow(/hasn’t come yet/)
    expect(await db().activities.count()).toBe(0)
  })

  it('gives way to the watch’s recording, which keeps what the rider wrote', async () => {
    await db().schedule.put(swim())
    const a = await markDone('e1', { group: 'swim', label: 'Technique', durationS: 1800, notes: 'Left shoulder fine' })
    await db().kv.put({ key: `fuel.${a.id}`, value: { x: 1 } })
    expect(await foldConfirmed()).toBe(0)
    await db().activities.put(recorded())
    expect(await foldConfirmed()).toBe(1)
    expect((await db().activities.toArray()).map((x) => [x.id, x.label, x.notes])).toEqual([['garmin-9', 'Technique', 'Left shoulder fine']])
    expect(await db().schedule.get('e1')).toMatchObject({ doneBy: 'garmin-9', byHand: true })
    expect((await db().kv.toArray()).map((r) => r.key)).toEqual(['fuel.garmin-9'])
    expect(await foldConfirmed()).toBe(0)
  })
})

describe('saying which recording it was', () => {
  it('ticks off a bike workout ridden elsewhere, and can be taken back', async () => {
    await db().schedule.put(swim({ workoutId: 'sst', sport: undefined, session: undefined, name: 'Sweet spot' }))
    const ride = recorded({ group: 'ride', sport: 'ROAD_BIKING', name: 'Road ride' })
    await db().activities.put(ride)
    expect((await recordedFor({ date: yesterday })).map((r) => r.name)).toEqual(['Road ride'])
    expect(await plannedFor(ride)).toBeNull()
    await countAs('e1', ride.id)
    expect(await plannedFor(ride)).toMatchObject({ entry: { id: 'e1' }, said: true })
    expect(await recordedFor({ date: yesterday })).toEqual([])
    await uncount('e1')
    expect(await plannedFor(ride)).toBeNull()
  })
})
