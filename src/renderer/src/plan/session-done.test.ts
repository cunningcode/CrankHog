import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, dateKey, dateKeyToMs, type ScheduledWorkout } from '@core/workout/schedule'
import { db, type OtherActivity } from '../db/db'
import { actionWorld } from '../ai/coach-actions'
import { coachContext } from '../ai/client'
import { handCopies, restoreHandCopies } from '../db/hand-copies'
import { gymSessions, saveGymLog } from '../db/gym-repo'
import { otherActivities } from '../db/fitness'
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
    expect(await db().schedule.get('e1')).toMatchObject({ doneBy: 'garmin-9' })
    expect((await db().kv.toArray()).map((r) => r.key).sort()).toEqual(['fuel.garmin-9', 'handCopy.garmin-9'])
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

describe('a gym session typed in, then recorded by the watch', () => {
  const doneIn = async (garmin: boolean) => (await actionWorld(Date.now(), { garmin })).entries.map((e) => e.done === true)
  const fold = async () => {
    await db().schedule.put(swim({ name: 'Legs', sport: 'other', session: { durationS: 2700 } }))
    const a = await markDone('e1', { group: 'other', label: 'Legs', durationS: 2700, effort: 'hard', notes: 'Knee held up' })
    await saveGymLog(a.id, { exercises: [{ name: 'Back squat', sets: [{ reps: 8, weightKg: 100 }] }] })
    await db().activities.put(recorded({ group: 'other', sport: 'STRENGTH_TRAINING', name: 'Strength', movingS: 2800, distanceM: 0 }))
    expect(await foldConfirmed()).toBe(1)
    return a
  }

  it('is still theirs, sets and notes, for a reader Garmin’s data never reaches', async () => {
    const a = await fold()
    expect(await doneIn(false)).toEqual([true])
    expect(await doneIn(true)).toEqual([true])
    expect((await otherActivities(0, { garmin: false, copies: true })).map((x) => x.id)).toEqual([a.id])
    expect((await gymSessions({ own: true })).map((g) => [g.activity.id, g.log.exercises[0]!.name])).toEqual([[a.id, 'Back squat']])
    const claude = await coachContext()
    expect(claude).toMatch(/Back squat/)
    expect(claude).toMatch(/Knee held up/)
    expect(claude).not.toMatch(/Forerunner|garmin-9/)
    // and once, as Garmin's, for the rider and a coach who may see it
    expect((await otherActivities(0)).map((x) => x.id)).toEqual(['garmin-9'])
    expect((await gymSessions()).map((g) => g.activity.id)).toEqual(['garmin-9'])
  })

  it('goes by what the rider has changed on the recording since', async () => {
    await fold()
    await db().activities.update('garmin-9', { notes: 'Knee sore after all' })
    expect((await handCopies())[0]!.entry.notes).toBe('Knee sore after all')
  })

  it('doesn’t tick off another session of the day for that reader', async () => {
    await fold()
    await db().schedule.put(swim({ id: 'e2', name: 'Yoga', sport: 'other', createdAt: -1 }))
    expect((await actionWorld()).entries.map((e) => [e.name, e.done === true]).sort()).toEqual([['Legs', true], ['Yoga', false]])
  })

  it('comes back with its sets when Garmin’s recording goes, and not when the rider removes it', async () => {
    const a = await fold()
    await db().activities.delete('garmin-9')
    expect(await restoreHandCopies()).toBe(1)
    expect((await gymSessions()).map((g) => g.activity.id)).toEqual([a.id])
    expect(await db().schedule.get('e1')).toMatchObject({ doneBy: a.id })
    await db().activities.put(recorded({ group: 'other', movingS: 2800 }))
    expect(await foldConfirmed()).toBe(1)
    await removeActivity((await db().activities.get('garmin-9'))!)
    expect(await restoreHandCopies()).toBe(0)
    expect(await db().activities.count()).toBe(0)
    expect(await doneIn(false)).toEqual([false])
  })
})
