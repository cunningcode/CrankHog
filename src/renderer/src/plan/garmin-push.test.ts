import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { dateKey, type ScheduledWorkout } from '@core/workout/schedule'
import { hashValue } from '@core/cloud/hash'
import { db } from '../db/db'
import { cloudStore } from '../cloud/runtime'
import { autoSendSkips, autoSendWeek, startGarminAutoSend, followGarmin, followGarminEdits, garminDayParts, retryRemovals, retrySends, sendDayToGarmin, sendToGarmin } from './garmin-push'
import { addLater, LATER_MOST_TRIES, listLater, REMOVE_LATER_PREFIX, SEND_LATER_PREFIX, type RemoveLater } from './garmin-later'
import { GARMIN_AUTOSEND_KEY, setGarminConsent } from './garmin-consent'

const invoke = vi.fn()

const ride: ScheduledWorkout = {
  id: 'e1',
  date: '2026-12-20',
  workoutId: null,
  workout: { id: 'w1', name: 'Threshold', tags: [], sportType: 'bike', source: 'user', segments: [{ kind: 'steady', durationS: 1200, power: { unit: 'ftp', value: 1 } }] },
  name: 'Threshold',
  source: 'manual',
  createdAt: 0,
}

beforeEach(async () => {
  await db().delete()
  await db().open()
  invoke.mockReset()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  invoke.mockImplementation(async (channel: string, req: { op: string }) => {
    if (channel !== 'garmin') throw new Error(channel)
    if (req.op === 'sendWorkout') return { ok: true, data: { workoutId: 42, scheduleId: 7 } }
    if (req.op === 'removeWorkout') return { ok: true, data: { removed: true } }
    if (req.op === 'status') return { ok: true, data: { connected: true, permissions: ['ACTIVITY_EXPORT', 'WORKOUT_IMPORT'], connectedAt: 0 } }
    return { ok: false, error: 'no' }
  })
})

const sent = () => invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').map(([, r]) => r as { workout: { sport: string; segments: { steps: { targetValueLow: number }[] }[] }; date: string; replace?: number })

describe('sendToGarmin', () => {
  it('sends a bike workout in watts on its day, and remembers Garmin’s workout', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 260, source: 'manual' } as never)
    await db().schedule.put(ride)
    expect(await sendToGarmin('e1')).toBe(42)
    const [call] = sent()
    expect(call).toMatchObject({ date: '2026-12-20', workout: { sport: 'CYCLING' } })
    // 100 % of 260 W, 3 % either side
    expect(call!.workout.segments[0]!.steps[0]!.targetValueLow).toBe(252)
    expect(call).not.toHaveProperty('replace')
    expect((await db().schedule.get('e1'))?.garminWorkoutId).toBe(42)
  })

  it('names the calendar entry, so the server keeps one Garmin workout per session', async () => {
    await db().schedule.put(ride)
    await sendToGarmin('e1')
    expect(sent()[0]).toMatchObject({ key: 'e1' })
  })

  it('sends a sent session again once it’s edited here, and only then', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 260, source: 'manual' } as never)
    await db().schedule.put({ ...ride, date: '2026-12-20' })
    await sendToGarmin('e1')
    const NOW = new Date(2026, 11, 18, 9).getTime()
    expect(await followGarminEdits(NOW)).toBe(0)
    // a coach card makes it harder
    await db().schedule.update('e1', { workout: { ...ride.workout!, segments: [{ kind: 'steady', durationS: 1200, power: { unit: 'ftp', value: 1.05 } }] } })
    expect(await followGarminEdits(NOW)).toBe(1)
    expect(sent()).toHaveLength(2)
    expect(await followGarminEdits(NOW)).toBe(0)
  })

  it('leaves a session a newer build sent to that build, and waits longer after each refusal', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 260, source: 'manual' } as never)
    const NOW = new Date(2026, 11, 18, 9).getTime()
    // sent by a newer CrankHog, whose steps this one would build differently: never sent back and forth
    await db().schedule.put({ ...ride, date: '2026-12-20', garminWorkoutId: 9, garminSentHash: 'theirs', garminSentVersion: 99 })
    expect(await followGarminEdits(NOW)).toBe(0)
    // one of this build's that Garmin now refuses
    await db().schedule.put({ ...ride, date: '2026-12-20', garminWorkoutId: 9, garminSentHash: 'old', garminSentVersion: 1 })
    invoke.mockImplementation(async (_c: string, req: { op: string }) =>
      req.op === 'status' ? { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } } : { ok: false, error: 'Garmin didn’t take the workout' },
    )
    const tries = () => invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').length
    await followGarminEdits(NOW)
    await followGarminEdits(NOW + 10 * 60_000)
    expect(tries()).toBe(1)
    await followGarminEdits(NOW + 31 * 60_000)
    expect(tries()).toBe(2)
  })

  it('asks nothing of Garmin without a connection that takes workouts', async () => {
    await db().schedule.put({ ...ride, date: '2026-12-20', garminWorkoutId: 9, garminSentHash: 'old', garminSentVersion: 1 })
    invoke.mockImplementation(async (_c: string, req: { op: string }) => (req.op === 'status' ? { ok: true, data: { connected: true, permissions: ['ACTIVITY_EXPORT'], connectedAt: 0 } } : { ok: true, data: { workoutId: 1 } }))
    expect(await followGarminEdits(new Date(2026, 11, 18, 9).getTime())).toBe(0)
    expect(invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout')).toEqual([])
  })

  it('sends again in place of the copy sent before', async () => {
    await db().schedule.put({ ...ride, garminWorkoutId: 41 })
    await sendToGarmin('e1')
    expect(sent()[0]).toMatchObject({ replace: 41 })
  })

  it('refuses a session with nothing to send, with words', async () => {
    await db().schedule.put({ ...ride, id: 'e2', workout: null, sport: 'swim', session: { durationS: 1800 } })
    await expect(sendToGarmin('e2')).rejects.toThrow('It has no steps to send.')
    await db().schedule.put({ ...ride, id: 'e3', workout: null, sport: 'other', name: 'Squash', session: { durationS: 3600 } })
    await expect(sendToGarmin('e3')).rejects.toThrow(/strength, cardio, yoga or pilates/)
    expect(sent()).toEqual([])
  })

  it('sends a run with no steps as one step of its length, and a gym session as strength', async () => {
    await db().schedule.put({ ...ride, id: 'e2', workout: null, sport: 'run', name: 'Easy run', session: { durationS: 1800, effort: 'easy' } })
    await sendToGarmin('e2')
    await db().schedule.put({ ...ride, id: 'e3', workout: null, sport: 'other', name: 'Legs', session: { label: 'Gym', durationS: 2700 } })
    await sendToGarmin('e3')
    expect(sent().map((c) => c.workout.sport)).toEqual(['RUNNING', 'STRENGTH_TRAINING'])
  })
})

describe('followGarmin', () => {
  it('sends a moved session again and removes a removed one there', async () => {
    await db().schedule.put({ ...ride, garminWorkoutId: 41 })
    await followGarmin({ moved: [{ entryId: 'e1', workoutId: 41 }], removed: [{ entryId: 'gone', workoutId: 9 }] })
    expect(sent()[0]).toMatchObject({ replace: 41 })
    expect(invoke.mock.calls.some(([, r]) => (r as { op: string; workoutId?: number }).op === 'removeWorkout' && (r as { workoutId: number }).workoutId === 9)).toBe(true)
  })
})

describe('a day as one multisport workout', () => {
  const brickRun: ScheduledWorkout = { ...ride, id: 'run', workout: null, sport: 'run', name: 'Run off the bike', session: { durationS: 1200, effort: 'moderate' }, createdAt: 1 }
  const removed = () => invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'removeWorkout').map(([, r]) => (r as { workoutId: number }).workoutId)

  it('sends a bike and a run on one day together, bike first, and both remember it', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 260, source: 'manual' } as never)
    await db().schedule.bulkPut([brickRun, ride])
    expect((await garminDayParts('2026-12-20')).map((e) => e.id)).toEqual(['e1', 'run'])
    expect(await sendDayToGarmin('2026-12-20')).toBe(42)
    expect(sent()[0]!.workout).toMatchObject({ sport: 'MULTI_SPORT', segments: [{ sport: 'CYCLING' }, { sport: 'RUNNING' }] })
    expect((await db().schedule.get('e1'))?.garminWorkoutId).toBe(42)
    expect((await db().schedule.get('run'))?.garminWorkoutId).toBe(42)
    // sending one part again sends the whole of it again
    await sendToGarmin('run')
    expect(sent()[1]).toMatchObject({ replace: 42, workout: { sport: 'MULTI_SPORT' } })
  })

  it('has no multisport for one sport, however many sessions', async () => {
    await db().schedule.bulkPut([ride, { ...ride, id: 'e2', createdAt: 2 }])
    expect(await garminDayParts('2026-12-20')).toEqual([])
    await expect(sendDayToGarmin('2026-12-20')).rejects.toThrow(/no second sport/)
  })

  it('breaks it up when a part moves: Garmin’s copy goes, and each part goes again on its own day', async () => {
    await db().schedule.bulkPut([{ ...ride, garminWorkoutId: 42 }, { ...brickRun, garminWorkoutId: 42, date: '2026-12-21' }])
    invoke.mockClear()
    await followGarmin({ moved: [{ entryId: 'run', workoutId: 42 }], removed: [] })
    expect(removed()).toEqual([42])
    expect(sent().map((c) => [c.workout.sport, c.date, c.replace])).toEqual([
      ['CYCLING', '2026-12-20', undefined],
      ['RUNNING', '2026-12-21', undefined],
    ])
  })

  // the review: offline, the break-up cleared the parts' ids though the multisport stayed on the watch
  it('keeps Garmin’s copy of a broken-up multisport on a list when it can’t be removed, and removes it later', async () => {
    await db().schedule.bulkPut([{ ...ride, garminWorkoutId: 42 }, { ...brickRun, garminWorkoutId: 42, date: '2026-12-21' }])
    invoke.mockImplementation(async (_c: string, req: { op: string }) => {
      if (req.op === 'removeWorkout') return { ok: false, error: 'offline' }
      if (req.op === 'sendWorkout') return { ok: true, data: { workoutId: 50 } }
      return { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } }
    })
    await followGarmin({ moved: [{ entryId: 'run', workoutId: 42 }], removed: [] })
    expect((await listLater<RemoveLater>(REMOVE_LATER_PREFIX)).map((x) => x.item)).toMatchObject([{ workoutId: 42, tries: 0 }])
    invoke.mockImplementation(async (_c: string, req: { op: string }) =>
      req.op === 'status' ? { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } } : { ok: true, data: { removed: true } },
    )
    expect(await retryRemovals()).toBe(1)
    expect(await listLater(REMOVE_LATER_PREFIX)).toEqual([])
  })

  // the review: a retry with the key deleted the multisport the parts had just gone again as, under that same key
  it('retries a removal by Garmin’s workout id alone, so the parts sent again under the same key stay', async () => {
    const swim: ScheduledWorkout = { ...ride, id: 'swim', workout: null, sport: 'swim', name: 'Swim', session: { text: '- 400m' }, garminWorkoutId: 42, createdAt: 2 }
    await db().schedule.bulkPut([{ ...ride, garminWorkoutId: 42 }, { ...brickRun, garminWorkoutId: 42 }, swim])
    await db().schedule.delete('swim')
    invoke.mockImplementation(async (_c: string, req: { op: string }) => {
      if (req.op === 'removeWorkout') return { ok: false, error: 'Garmin Connect is busy' }
      if (req.op === 'sendWorkout') return { ok: true, data: { workoutId: 50 } }
      return { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } }
    })
    await followGarmin({ moved: [], removed: [{ entryId: 'swim', workoutId: 42 }] })
    // the ride and run went again together, as 50, under the key the removal had
    expect((await db().schedule.bulkGet(['e1', 'run'])).map((e) => e?.garminWorkoutId)).toEqual([50, 50])
    invoke.mockClear()
    invoke.mockImplementation(async (_c: string, req: { op: string }) =>
      req.op === 'status' ? { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } } : { ok: true, data: { removed: true } },
    )
    expect(await retryRemovals()).toBe(1)
    const calls = invoke.mock.calls.map(([, r]) => r as { op: string }).filter((r) => r.op === 'removeWorkout')
    expect(calls).toEqual([{ op: 'removeWorkout', workoutId: 42 }])
  })

  // the review: every device retried a refusal every half hour, forever, and with no connection
  it('waits longer each time, gives up after a few tries or two weeks, and asks nothing while not connected', async () => {
    const T = new Date(2026, 11, 15, 9).getTime()
    await addLater<RemoveLater>(REMOVE_LATER_PREFIX, '42', { workoutId: 42 }, T)
    let connected = false
    invoke.mockImplementation(async (_c: string, req: { op: string }) => {
      if (req.op === 'status') return { ok: true, data: { connected, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } }
      return { ok: false, error: 'Garmin Connect refused it' }
    })
    expect(await retryRemovals(T)).toBe(0)
    expect(removed()).toEqual([])
    connected = true
    await retryRemovals(T)
    expect(removed()).toEqual([42])
    // half an hour after the first try, then an hour after the second
    await retryRemovals(T + 20 * 60_000)
    expect(removed()).toHaveLength(1)
    await retryRemovals(T + 31 * 60_000)
    expect(removed()).toHaveLength(2)
    await retryRemovals(T + 80 * 60_000)
    expect(removed()).toHaveLength(2)
    let t = T + 92 * 60_000
    for (let i = 2; i < LATER_MOST_TRIES; i++, t += 25 * 3_600_000) await retryRemovals(t)
    expect(removed()).toHaveLength(LATER_MOST_TRIES)
    expect(await listLater(REMOVE_LATER_PREFIX)).toHaveLength(1)
    await retryRemovals(t)
    expect(removed()).toHaveLength(LATER_MOST_TRIES)
    expect(await listLater(REMOVE_LATER_PREFIX)).toEqual([])
    // one two weeks old goes untried
    await addLater<RemoveLater>(REMOVE_LATER_PREFIX, '43', { workoutId: 43 }, T)
    await retryRemovals(T + 15 * 86_400_000)
    expect(removed()).not.toContain(43)
    expect(await listLater(REMOVE_LATER_PREFIX)).toEqual([])
  })

  // the review: the parts of a broken-up multisport were lost when sending them again failed
  it('keeps the parts on a list when they can’t go again, and sends them together later', async () => {
    const swim: ScheduledWorkout = { ...ride, id: 'swim', workout: null, sport: 'swim', name: 'Swim', session: { text: '- 400m' }, garminWorkoutId: 42, createdAt: 2 }
    await db().schedule.bulkPut([{ ...ride, garminWorkoutId: 42 }, swim])
    invoke.mockImplementation(async (_c: string, req: { op: string }) => {
      if (req.op === 'removeWorkout') return { ok: true, data: { removed: true } }
      if (req.op === 'sendWorkout') return { ok: false, error: 'offline' }
      return { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } }
    })
    await followGarmin({ moved: [], removed: [{ entryId: 'run', workoutId: 42 }] })
    expect((await listLater(SEND_LATER_PREFIX)).map((x) => x.key).sort()).toEqual([`${SEND_LATER_PREFIX}e1`, `${SEND_LATER_PREFIX}swim`])
    invoke.mockClear()
    invoke.mockImplementation(async (_c: string, req: { op: string }) => {
      if (req.op === 'sendWorkout') return { ok: true, data: { workoutId: 60 } }
      return { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } }
    })
    const NOW = new Date(2026, 11, 15, 9).getTime()
    expect(await retrySends(NOW)).toBe(1)
    expect(sent()).toHaveLength(1)
    expect(sent()[0]!.workout).toMatchObject({ sport: 'MULTI_SPORT' })
    expect((await db().schedule.bulkGet(['e1', 'swim'])).map((e) => e?.garminWorkoutId)).toEqual([60, 60])
    expect(await listLater(SEND_LATER_PREFIX)).toEqual([])
  })

  it('takes a session off the send-later list once it’s past, gone or sent some other way', async () => {
    await db().schedule.bulkPut([{ ...ride, id: 'past', date: '2026-12-01' }, { ...ride, id: 'sent', garminWorkoutId: 9 }])
    for (const id of ['past', 'sent', 'gone']) await addLater(SEND_LATER_PREFIX, id, { entryId: id })
    invoke.mockClear()
    expect(await retrySends(new Date(2026, 11, 15, 9).getTime())).toBe(0)
    expect(sent()).toEqual([])
    expect(await listLater(SEND_LATER_PREFIX)).toEqual([])
  })

  it('sends what’s left together when a part goes and two sports stay', async () => {
    const swim: ScheduledWorkout = { ...ride, id: 'swim', workout: null, sport: 'swim', name: 'Swim', session: { text: '- 400m' }, garminWorkoutId: 42, createdAt: 2 }
    await db().schedule.bulkPut([{ ...ride, garminWorkoutId: 42 }, swim])
    invoke.mockClear()
    // the run was removed from the day
    await followGarmin({ moved: [], removed: [{ entryId: 'run', workoutId: 42 }] })
    expect(removed()).toEqual([42])
    expect(sent()).toHaveLength(1)
    expect(sent()[0]!.workout).toMatchObject({ sport: 'MULTI_SPORT', segments: [{ sport: 'LAP_SWIMMING' }, { sport: 'CYCLING' }] })
    expect(sent()[0]).not.toHaveProperty('replace')
  })
})

describe('autoSendWeek', () => {
  const NOW = new Date(2026, 11, 18, 9).getTime()
  it('sends the coming week’s sessions with steps that aren’t there yet, and nothing while it’s off', async () => {
    await db().schedule.bulkPut([
      { ...ride, id: 'in-week', date: '2026-12-20' },
      { ...ride, id: 'sent', date: '2026-12-19', garminWorkoutId: 5 },
      { ...ride, id: 'too-far', date: '2026-12-26' },
      { ...ride, id: 'from-icu', date: '2026-12-21', source: 'intervals' },
      { ...ride, id: 'no-steps', date: '2026-12-22', workout: null, sport: 'run', session: { durationS: 1800 } },
    ])
    expect(await autoSendWeek(NOW)).toBe(0)
    expect(sent()).toEqual([])
    await setGarminConsent(GARMIN_AUTOSEND_KEY, true)
    expect(await autoSendWeek(NOW)).toBe(1)
    expect(sent().map((c) => c.date)).toEqual(['2026-12-20'])
    expect((await db().schedule.get('in-week'))?.garminWorkoutId).toBe(42)
  })

  it('waits longer after each refusal, rather than asking every half hour, and says what went wrong', async () => {
    await setGarminConsent(GARMIN_AUTOSEND_KEY, true)
    await db().schedule.put({ ...ride, id: 'in-week', date: '2026-12-20' })
    invoke.mockImplementation(async (_c: string, req: { op: string }) => {
      if (req.op === 'status') return { ok: true, data: { connected: true, permissions: ['WORKOUT_IMPORT'], connectedAt: 0 } }
      return { ok: false, error: 'Garmin refused the workout.' }
    })
    expect(await autoSendWeek(NOW)).toBe(0)
    expect((await db().kv.get('garmin.autoSend.last'))?.value).toMatchObject({ failed: 1, problem: 'Threshold: Garmin refused the workout.' })
    const tries = () => invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').length
    await autoSendWeek(NOW + 10 * 60_000)
    expect(tries()).toBe(1)
    await autoSendWeek(NOW + 31 * 60_000)
    expect(tries()).toBe(2)
    // the second refusal waits an hour
    await autoSendWeek(NOW + 62 * 60_000)
    expect(tries()).toBe(2)
  })
})

describe('versions of the rules', () => {
  it('keeps a session from before kinds on the first version, with the same hash as before, so it isn’t sent again', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 260, source: 'manual' } as never)
    await db().schedule.put(ride)
    await sendToGarmin('e1')
    const e = (await db().schedule.get('e1'))!
    expect(e.garminSentVersion).toBe(1)
    // the hash main's own code makes for this send (worked out with main's garmin-workout.ts and hashValue), pinned
    expect(e.garminSentHash).toBe('8f14f21405bc2490')
    const [call] = invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').map(([, r]) => r as { workout: unknown })
    expect(e.garminSentHash).toBe(hashValue({ v: 1, workout: call!.workout, date: ride.date }))
    expect(await followGarminEdits(Date.parse('2026-12-19T12:00:00Z'))).toBe(0)
  })

  it('sends a strength session with a kind by exercise, as the second version, which an older app leaves alone', async () => {
    await db().schedule.put({ ...ride, id: 's1', workout: null, sport: 'other', name: 'Legs', session: { text: 'Back squat 3x\n- 8 reps Back squat @60kg\n- 90s rest', kind: 'strength' } })
    await sendToGarmin('s1')
    const [call] = invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').map(([, r]) => r as { workout: { sport: string; segments: { steps: { steps: { exerciseName: string | null; durationType: string }[] }[] }[] } })
    expect(call!.workout.sport).toBe('STRENGTH_TRAINING')
    expect(call!.workout.segments[0]!.steps[0]!.steps[0]).toMatchObject({ exerciseName: 'BARBELL_BACK_SQUAT', durationType: 'REPS' })
    expect((await db().schedule.get('s1'))!.garminSentVersion).toBe(2)
  })

  // the review: a planned body from before kinds must read word for word as it did, or every device sends it again
  it('reads an other session’s body from before kinds as it always did, so it comes out the same', async () => {
    await db().schedule.put({ ...ride, id: 'g1', workout: null, sport: 'other', name: 'Gym circuit', session: { text: 'Main set: 3x\n- 1m Spin bike @90rpm\n- 30s rest' } })
    await sendToGarmin('g1')
    const [call] = invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').map(([, r]) => r as { workout: { segments: { steps: { type: string; description: string | null }[] }[] } })
    // the old reading took the first line for a header: two plain steps, the words kept whole
    expect(call!.workout.segments[0]!.steps.map((st) => [st.type, st.description])).toEqual([
      ['WorkoutStep', 'Spin bike @90rpm'],
      ['WorkoutStep', null],
    ])
    expect((await db().schedule.get('g1'))!.garminSentVersion).toBe(1)
    // and the hash main's own parser and builder make for it, pinned
    expect((await db().schedule.get('g1'))!.garminSentHash).toBe('0bd45204fff92d27')
  })

  it('takes another sport’s kind from its library workout when the planned session doesn’t carry one', async () => {
    await db().sessionWorkouts.put({ id: 'lib1', sport: 'other', name: 'Legs', text: 'sport: other\nkind: strength\nname: Legs\n\n- 8 reps Back squat @60kg\n', tags: [], source: 'user', kind: 'strength', createdAt: 0, updatedAt: 0 })
    await db().schedule.put({ ...ride, id: 'k1', workout: null, sport: 'other', name: 'Legs', session: { sessionWorkoutId: 'lib1' } })
    await sendToGarmin('k1')
    const [call] = invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'sendWorkout').map(([, r]) => r as { workout: { sport: string; segments: { steps: { weightValue: number | null }[] }[] } })
    expect(call!.workout.sport).toBe('STRENGTH_TRAINING')
    expect(call!.workout.segments[0]!.steps[0]!.weightValue).toBe(60)
  })
})

describe('when Send my week runs', () => {
  const signedIn = (on: boolean) => cloudStore.setState((s) => ({ status: { ...s.status, available: true, signedIn: on } }))
  const soon = () => dateKey(Date.now())
  let stop: () => void = () => undefined
  beforeEach(async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 260, source: 'manual' } as never)
    await setGarminConsent(GARMIN_AUTOSEND_KEY, true)
    signedIn(false)
  })
  afterEach(() => {
    stop()
    signedIn(false)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  })

  it('goes once the web app has the sign-in back, a moment after it opened', async () => {
    await db().schedule.put({ ...ride, date: soon() })
    stop = startGarminAutoSend()
    expect(sent()).toEqual([])
    signedIn(true)
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
  })

  it('goes soon after a session is planned (or comes over from another device), and once', async () => {
    signedIn(true)
    stop = startGarminAutoSend({ afterChangeMs: 30 })
    await new Promise((r) => setTimeout(r, 60))
    await db().schedule.put({ ...ride, date: soon() })
    await vi.waitFor(() => expect(sent()).toHaveLength(1))
    // what the send itself writes on the session doesn't start another
    const asked = () => invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === 'status').length
    await vi.waitFor(async () => expect((await db().schedule.get('e1'))?.garminWorkoutId).toBe(42))
    const before = asked()
    await new Promise((r) => setTimeout(r, 150))
    expect(asked()).toBe(before)
    expect(sent()).toHaveLength(1)
  })

  it('says which of the week’s sessions stay here, and why', async () => {
    const day = soon()
    await db().schedule.bulkPut([
      { ...ride, id: 'ok', date: day },
      { ...ride, id: 'run', date: day, workout: null, sport: 'run', name: 'Easy run', session: { durationS: 2400 } },
      { ...ride, id: 'icu', date: day, source: 'intervals', name: 'From intervals' },
      { ...ride, id: 'there', date: day, garminWorkoutId: 5, name: 'Sent' },
    ] as never)
    expect((await autoSendSkips()).map((s) => [s.name, s.problem])).toEqual([['Easy run', 'It has no steps to send.']])
  })
})
