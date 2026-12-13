import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import type { Workout } from '@core/workout/model'
import { sessionFromFile } from '@core/multisport/build'
import { db } from '../db/db'
import { planSessionWorkout, saveSessionWorkout } from '../workouts/sessions-repo'
import { sendToGarmin } from './garmin-push'
import { saveWorkout } from '../workouts/library'
import { libraryChangedSince, librarySent, removeLibraryFromGarmin, sendLibraryToGarmin } from './garmin-library'
import { listLater, REMOVE_LATER_PREFIX, type RemoveLater } from './garmin-later'

const invoke = vi.fn()
let nextId = 42

const bike: Workout = { id: 'user:sweet', name: 'Sweet spot', tags: [], sportType: 'bike', source: 'user', segments: [{ kind: 'steady', durationS: 600, power: { unit: 'ftp', value: 0.9 } }] }

beforeEach(async () => {
  await db().delete()
  await db().open()
  nextId = 42
  invoke.mockReset()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  invoke.mockImplementation(async (channel: string, req: { op: string }) => {
    if (channel !== 'garmin') throw new Error(channel)
    if (req.op === 'sendWorkout') return { ok: true, data: { workoutId: nextId++, scheduleId: null } }
    if (req.op === 'removeWorkout') return { ok: true, data: { removed: true } }
    return { ok: false, error: 'no' }
  })
})

const calls = (op: string) => invoke.mock.calls.filter(([, r]) => (r as { op: string }).op === op).map(([, r]) => r as Record<string, unknown>)

describe('library workouts to Garmin', () => {
  it('sends a bike workout into Garmin’s workouts with no day, keyed by the workout, in watts from the FTP', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 300, source: 'manual' } as never)
    await saveWorkout(bike, 300)
    const sent = await sendLibraryToGarmin({ kind: 'bike', id: bike.id }, 1000)
    expect(sent).toMatchObject({ workoutId: 42, at: 1000 })
    const [call] = calls('sendWorkout')
    expect(call).not.toHaveProperty('date')
    expect(call).not.toHaveProperty('replace')
    expect(call).toMatchObject({ key: 'library:user:sweet', workout: { sport: 'CYCLING', workoutName: 'Sweet spot' } })
    expect(await librarySent(bike.id)).toEqual(sent)
  })

  it('replaces the copy sent before, and says when the workout or the FTP has changed since', async () => {
    await db().ftpHistory.add({ date: 0, ftpW: 300, source: 'manual' } as never)
    await saveWorkout(bike, 300)
    const first = await sendLibraryToGarmin({ kind: 'bike', id: bike.id })
    expect(await libraryChangedSince({ kind: 'bike', id: bike.id }, first)).toBe(false)
    await saveWorkout({ ...bike, segments: [{ kind: 'steady', durationS: 900, power: { unit: 'ftp', value: 0.9 } }] }, 300)
    expect(await libraryChangedSince({ kind: 'bike', id: bike.id }, first)).toBe(true)
    await sendLibraryToGarmin({ kind: 'bike', id: bike.id })
    expect(calls('sendWorkout')[1]).toMatchObject({ replace: 42 })
    const second = (await librarySent(bike.id))!
    expect(await libraryChangedSince({ kind: 'bike', id: bike.id }, second)).toBe(false)
    // a new FTP changes the watts
    await db().ftpHistory.add({ date: 1, ftpW: 320, source: 'manual' } as never)
    expect(await libraryChangedSince({ kind: 'bike', id: bike.id }, second)).toBe(true)
  })

  it('sends a strength session by exercise, and refuses a squash game with words', async () => {
    const text = 'sport: other\nkind: strength\nname: Legs\n\nBack squat 3x\n- 8 reps Back squat @60kg\n- 90s rest\n'
    const legs = await saveSessionWorkout(sessionFromFile('Legs.txt', text, {}, 1).workout!)
    await sendLibraryToGarmin({ kind: 'session', id: legs.id })
    expect(calls('sendWorkout')[0]).toMatchObject({ key: `library:${legs.id}`, workout: { sport: 'STRENGTH_TRAINING', workoutName: 'Legs' } })
    const squash = await saveSessionWorkout(sessionFromFile('Squash.txt', 'sport: other\nname: Squash\nduration: 1h\n', {}, 1).workout!)
    await expect(sendLibraryToGarmin({ kind: 'session', id: squash.id })).rejects.toThrow(/which kind of session/)
  })

  it('takes Garmin’s copy out when the workout leaves the library, and goes ahead when Garmin can’t be reached', async () => {
    await saveWorkout(bike, 300)
    await sendLibraryToGarmin({ kind: 'bike', id: bike.id })
    await removeLibraryFromGarmin(bike.id)
    expect(calls('removeWorkout')).toEqual([{ op: 'removeWorkout', workoutId: 42, key: 'library:user:sweet' }])
    expect(await librarySent(bike.id)).toBeNull()
    // nothing sent: nothing to remove
    await removeLibraryFromGarmin('user:never')
    expect(calls('removeWorkout')).toHaveLength(1)
    // offline: the record still goes with the workout, and Garmin's copy waits on the later-list to be taken out
    await sendLibraryToGarmin({ kind: 'bike', id: bike.id })
    invoke.mockImplementation(async () => ({ ok: false, error: 'offline' }))
    await removeLibraryFromGarmin(bike.id)
    expect(await librarySent(bike.id)).toBeNull()
    expect((await listLater<RemoveLater>(REMOVE_LATER_PREFIX)).map((l) => l.item.workoutId)).toEqual([43])
  })

  it('plans a strength session with its kind, so the calendar’s send goes by exercise too, onto its day', async () => {
    const text = 'sport: other\nkind: pilates\nname: Mat\n\n- 8 reps Roll-up\n- 100s The hundred\n'
    const mat = await saveSessionWorkout(sessionFromFile('Mat.txt', text, {}, 1).workout!)
    const e = await planSessionWorkout('2026-12-20', mat)
    expect(e.session).toMatchObject({ kind: 'pilates' })
    await sendToGarmin(e.id)
    expect(calls('sendWorkout')[0]).toMatchObject({ date: '2026-12-20', key: e.id, workout: { sport: 'PILATES' } })
  })
})
