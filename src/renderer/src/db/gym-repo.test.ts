import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CloudRecord } from '@core/cloud/records'
import { dateKey } from '@core/workout/schedule'
import { readWorkout } from '../../../../supabase/functions/workouts/handler'
import { coachContext } from '../ai/client'
import { DataSync, type DataCloud } from '../cloud/data-sync'
import { addManualActivity, removeActivity } from '../plan/activities-repo'
import { planSessionWorkout } from '../workouts/sessions-repo'
import { saveSessionWorkout } from '../workouts/sessions-repo'
import { sessionFromFile } from '@core/multisport/build'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { db } from './db'
import { countOnce, finishGym, gymLogOf, gymNow, gymSessions, keepGymNow, lastTimes, openGym, plannedLegClashes, saveRoutine, watchTwin } from './gym-repo'

const NOW = new Date(2026, 11, 22, 18, 0).getTime()
const DAY = 86_400_000
const LEGS = `sport: other
kind: strength
name: Legs

Back squat 3x
- 8 reps Back squat @80kg
- 2m rest

Romanian deadlift 3x
- 10 reps Romanian deadlift @60kg
- 90s rest
`
const library = async (text = LEGS) => saveSessionWorkout({ ...sessionFromFile('x.txt', text, {}, NOW).workout!, id: 'legs' })

beforeEach(async () => {
  localStorage.clear()
  await db().delete()
  await db().open()
})

describe('a gym session', () => {
  it('starts from the library, and ends as an activity with its sets, which go when it does', async () => {
    await library()
    const g = await openGym('legs', NOW - 3_600_000)
    expect(g).toMatchObject({ name: 'Legs', kind: 'strength', routineId: 'legs' })
    keepGymNow(g)
    expect(gymNow()).toEqual(g)
    g.exercises[0]!.sets.forEach((s) => (s.done = true))
    const a = (await finishGym(g, { durationS: 3000, effort: 'hard' }))!
    expect(a).toMatchObject({ source: 'manual', group: 'other', label: 'Legs', startedAt: NOW - 3_600_000, manualLoad: 66.7 })
    expect(await gymLogOf(a.id)).toMatchObject({ routine: { id: 'legs', name: 'Legs' }, exercises: [{ name: 'Back squat' }, { name: 'Romanian deadlift', sets: [{ skipped: true }, { skipped: true }, { skipped: true }] }] })
    const last = lastTimes(await gymSessions())
    expect(last.get('back squat')!.sets).toHaveLength(3)
    expect(last.has('romanian deadlift')).toBe(false)
    await removeActivity(a)
    expect(await gymLogOf(a.id)).toBeNull()
  })

  it('saves nothing when nothing was done', async () => {
    await library()
    expect(await finishGym(await openGym('legs', NOW), { durationS: 60, effort: 'easy' })).toBeNull()
    expect(await db().activities.count()).toBe(0)
  })

  it('puts a change back in the routine and on the days ahead, and leaves today’s alone', async () => {
    const w = await library()
    const today = await planSessionWorkout(dateKey(NOW), w)
    const next = await planSessionWorkout(dateKey(NOW + 7 * DAY), w)
    const g = await openGym('legs', NOW)
    g.exercises[0]!.sets.forEach((s) => Object.assign(s, { weightKg: 85, done: true }))
    const r = await saveRoutine({ id: 'legs', name: 'Legs', exercises: g.exercises, unit: 'kg' }, NOW)
    expect(r).toMatchObject({ ok: true, days: 1, workout: { id: 'legs', kind: 'strength' } })
    expect((await db().sessionWorkouts.get('legs'))!.text).toContain('- 8 reps Back squat @85kg')
    expect((await db().schedule.get(next.id))!.session!.text).toContain('@85kg')
    expect((await db().schedule.get(today.id))!.session!.text).toContain('@80kg')
    const copy = await saveRoutine({ name: 'Legs B', exercises: g.exercises, unit: 'kg' }, NOW)
    expect(copy.ok && copy.workout.id).not.toBe('legs')
    expect(await db().sessionWorkouts.count()).toBe(2)
  })

  it('counts a session a watch recorded too once, when the rider says so', async () => {
    const a = await addManualActivity({ date: dateKey(NOW), startedAt: NOW, group: 'other', label: 'Legs', durationS: 3600, effort: 'hard' })
    expect(await watchTwin(a.id)).toBeNull()
    await db().activities.put({ ...a, id: 'g', source: 'garmin', manualLoad: null, hrLoad: 40, startedAt: NOW + 120_000, name: 'Strength' })
    expect((await watchTwin(a.id))?.id).toBe('g')
    await countOnce(a.id)
    expect(await watchTwin(a.id)).toBeNull()
  })
})

describe('what the coach gets', () => {
  it('has the sets, the week and a leg day in the way, but never in a note friends read', async () => {
    const w = await library()
    const g = await openGym('legs', NOW - 3_600_000)
    g.exercises.forEach((e) => e.sets.forEach((s) => (s.done = true)))
    g.exercises[0]!.sets[2] = { ...g.exercises[0]!.sets[2]!, reps: 6, left: 0 }
    await finishGym(g, { durationS: 3000, effort: 'hard' })
    // Christmas Day's legs are the day before a two-hour run
    const legs = await planSessionWorkout('2026-12-25', w)
    await db().schedule.put({ id: 'run', date: '2026-12-26', workoutId: null, workout: null, name: 'Long run', source: 'manual', sport: 'run', session: { durationS: 7200 }, createdAt: 1 })
    const ctx = JSON.parse(await coachContext(NOW)) as { otherActivities: { sets?: unknown }[]; gym: unknown }
    expect(ctx.otherActivities[0]!.sets).toMatchObject({ routine: 'Legs', exercises: ['Back squat 8, 8, 6 @ 80 kg (0 left)', 'Romanian deadlift 3 × 10 @ 60 kg'] })
    expect(ctx.gym).toMatchObject({ hardSetsLast7Days: { glutes: 6, hamstrings: 3, quads: 3 }, lastLegDay: { legSets: 6, name: 'Legs' }, legDaysToMove: ['Legs on Friday is the day before Long run (120 min).'] })
    expect((await plannedLegClashes(async (id) => (id === 'run' ? { durationS: 7200, load: null } : { durationS: 3000, load: 40 }), NOW)).map((c) => [c.id, c.better])).toEqual([[legs.id, '2026-12-24']])
    expect(await coachContext(NOW, undefined, 6000, { gym: false })).not.toMatch(/"sets"|"gym"|(0 left)/)
  })
})

describe('a workout another app sent', () => {
  it('comes down the ordinary sync as an activity with its sets, and goes when it’s taken back', async () => {
    const row = readWorkout({ id: '7', name: 'Push-ups', startedAt: NOW - 3_600_000, durationS: 600, effort: 'hard', exercises: [{ name: 'Pushups', sets: [{ reps: 20 }, { reps: 31, kind: 'max' }] }] }, { name: 'Pushup Pro', slug: 'pushup-pro' }, NOW)
    if (typeof row === 'string') throw new Error(row)
    // as workouts_write puts them: no hash, and the device id 'workouts'
    let rev = 0
    const rec = (kind: string, key: string, data: unknown): CloudRecord => ({ scope: 'data', kind, key, data, blobPath: null, deleted: data === null, hash: null, changedAt: NOW + rev, deviceId: 'workouts', rev: ++rev })
    let records = [rec('db:activities', row.id, row.activity), rec('db:kv', `gym.log.${row.id}`, { key: `gym.log.${row.id}`, value: row.sets })]
    const pushed: string[] = []
    const cloud: DataCloud = {
      pull: async (since) => records.filter((r) => r.rev > since),
      push: async (rs) => (pushed.push(...rs.filter((r) => r.kind !== 'settings' && r.kind !== 'device').map((r) => r.key)), new Map()),
      fetch: async () => [],
      putBlob: async () => undefined,
      getBlob: async () => new Uint8Array(),
      removeBlobs: async () => undefined,
    } as DataCloud
    const sync = new DataSync(db(), cloud, { get: () => DEFAULT_SETTINGS, patch: async () => undefined } as never, () => 'phone', () => NOW)
    await sync.pass()
    expect(await db().activities.get(row.id)).toMatchObject({ label: 'Push-ups', manualLoad: 13.3 })
    expect(await gymLogOf(row.id)).toEqual({ app: 'Pushup Pro', exercises: [{ name: 'Push-up', sets: [{ reps: 20 }, { reps: 31, kind: 'max' }] }] })
    // it isn't sent straight back up as this device's own change
    expect(pushed).toEqual([])
    records = [rec('db:activities', row.id, null), rec('db:kv', `gym.log.${row.id}`, null)]
    await sync.pass()
    expect(await db().activities.count()).toBe(0)
    expect(await gymLogOf(row.id)).toBeNull()
  })
})
