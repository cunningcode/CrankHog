import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GYM_MAX, readGymLog } from '../../../src/core/gym/model'
import { effortLoad, EFFORT_TSS_PER_HOUR } from '../../../src/core/sport/load'
import { handle, LIMITS, MAX_BODY, readWorkout, TSS_PER_HOUR, type Db } from './handler'

const KEY = `chw_${'a'.repeat(64)}`
const NOW = Date.parse('2026-12-22T23:00:00Z')
const APP = { name: 'Pushup Pro', slug: 'pushup-pro' }
const workout = (o: Record<string, unknown> = {}) => ({
  id: '42',
  name: 'Push-ups, week 3',
  startedAt: '2026-12-22T17:00:00-05:00',
  durationS: 900,
  effort: 'hard',
  exercises: [{ name: 'Pushups', sets: [{ reps: 20, target: { reps: 20 }, restS: 60 }, { reps: 31, kind: 'max', left: 0 }, { target: { reps: 15 }, skipped: true }] }],
  ...o,
})

function setup(who: { user_id: string; name: string; busy: boolean }[] = [{ user_id: 'u1', name: 'Pushup Pro', busy: false }]) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      if (fn === 'workout_key_use') return who as T
      if (fn === 'workouts_put') return (args.p_rows as { id: string }[]).map((r) => ({ id: r.id, result: 'added' })) as T
      return 1 as T
    },
  }
  const send = async (method: string, body?: unknown, auth: string | null = `Bearer ${KEY}`) => {
    const res = await handle(new Request('https://x.co/functions/v1/workouts', { method, headers: auth ? { authorization: auth } : {}, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) }), { db, now: () => NOW })
    return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as Record<string, unknown>) }
  }
  return { calls, send }
}

describe('workouts from other apps', () => {
  it('agrees with the app on every limit and load', () => {
    expect(LIMITS).toEqual(GYM_MAX)
    expect(TSS_PER_HOUR).toEqual(EFFORT_TSS_PER_HOUR)
  })

  it('makes an activity as one entered by hand, and a log the app reads whole', () => {
    const r = readWorkout(workout(), APP, NOW)
    if (typeof r === 'string') throw new Error(r)
    expect(r.id).toBe('wo-pushup-pro-42')
    expect(r.activity).toMatchObject({ id: r.id, startedAt: Date.parse('2026-12-22T22:00:00Z'), source: 'manual', group: 'other', movingS: 900, manualLoad: effortLoad(900, 'hard'), label: 'Push-ups, week 3' })
    expect(readGymLog(r.sets)).toEqual({ app: 'Pushup Pro', exercises: [{ name: 'Push-up', sets: [{ reps: 20, target: { reps: 20 }, restS: 60 }, { reps: 31, kind: 'max', left: 0 }, { target: { reps: 15 }, skipped: true }] }] })
  })

  it('holds the fields to those the app’s own rows have', () => {
    // the shape is written out in the handler: OtherActivity's required fields must all be in it
    const src = readFileSync(new URL('../../../src/renderer/src/db/db.ts', import.meta.url), 'utf8')
    const body = /export interface OtherActivity \{([\s\S]*?)\n\}/.exec(src)![1]!
    const required = [...body.matchAll(/^ {2}(\w+): /gm)].map((m) => m[1]!)
    const r = readWorkout(workout(), APP, NOW)
    expect(required.length).toBeGreaterThan(10)
    expect(Object.keys((r as { activity: object }).activity)).toEqual(expect.arrayContaining(required))
  })

  it('never makes up a load for a workout sent without an effort', () => {
    const r = readWorkout(workout({ effort: undefined, exercises: undefined }), APP, NOW)
    expect(r).toMatchObject({ activity: { manualLoad: null }, sets: null })
  })

  it('reads an app’s zeros for nothing there, and no reps as a set missed', () => {
    const r = readWorkout(workout({ exercises: [{ name: 'Pull-up', sets: [{ reps: 0, weightKg: 0, restS: 0 }] }] }), APP, NOW)
    expect(r).toMatchObject({ sets: { exercises: [{ name: 'Pull-up', sets: [{ reps: 0 }] }] } })
    expect(Object.keys((r as unknown as { sets: { exercises: { sets: object[] }[] } }).sets.exercises[0]!.sets[0]!)).toEqual(['reps'])
  })

  it.each([
    [{ id: 'has space' }, /^id:/],
    [{ name: ' ' }, /^name:/],
    [{ startedAt: '2026-12-22 17:00' }, /^startedAt: mill/],
    [{ startedAt: '2026-12-24T17:00:00Z' }, /in the past/],
    [{ durationS: 0 }, /^durationS/],
    [{ effort: 'brutal' }, /^effort/],
    [{ exercises: [{ name: 'Push-up', sets: [] }] }, /^exercises\[0\]\.sets/],
    [{ exercises: [{ name: 'Push-up', sets: [{ reps: 10 }, { reps: -1 }] }] }, /^exercises\[0\]\.sets\[1\]\.reps/],
    [{ exercises: [{ name: 'Push-up', sets: [{ weightKg: 20 }] }] }, /sets\[0\]\.reps: how many/],
    [{ exercises: [{ name: 'Push-up', sets: [{ skipped: true }] }] }, /target: say what was planned/],
  ])('says what’s wrong with %j', (o, message) => expect(readWorkout(workout(o), APP, NOW)).toMatch(message))

  it('takes the good ones and says why the rest didn’t go', async () => {
    const { send, calls } = setup()
    const r = await send('POST', { app: 'Pushup Pro', workouts: [workout(), workout({ id: '43', durationS: -1 }), workout()] })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ results: [{ id: '42', result: 'added' }], errors: [{ id: '43', message: expect.stringContaining('durationS') }, { id: '42', message: 'id: sent twice in one call' }] })
    // the key itself never reaches the database
    expect(JSON.stringify(calls)).not.toContain(KEY)
    expect(calls[1]!.args).toMatchObject({ p_user: 'u1' })
    expect((await send('POST', { app: 'Pushup Pro', workouts: [workout({ name: '' })] })).status).toBe(400)
  })

  it('checks the key first', async () => {
    const { send, calls } = setup()
    expect((await send('POST', { app: 'x', workouts: [workout()] }, null)).status).toBe(401)
    expect((await send('GET', undefined, 'Bearer eyJhbGciOi')).status).toBe(401)
    expect(calls).toEqual([])
    expect(await send('GET')).toEqual({ status: 200, body: { ok: true, name: 'Pushup Pro' } })
    expect((await setup([]).send('GET')).status).toBe(401)
    expect((await setup([{ user_id: 'u1', name: 'x', busy: true }]).send('GET')).status).toBe(429)
  })

  it('takes workouts back by the app’s own ids', async () => {
    const { send, calls } = setup()
    expect(await send('DELETE', { app: 'Pushup Pro', ids: ['42'] })).toEqual({ status: 200, body: { removed: 1 } })
    expect(calls[1]).toEqual({ fn: 'workouts_remove', args: { p_user: 'u1', p_ids: ['wo-pushup-pro-42'] } })
    expect((await send('DELETE', { app: 'Pushup Pro', ids: ['a b'] })).status).toBe(400)
  })

  it('refuses what it can’t read', async () => {
    const { send } = setup()
    expect((await send('POST', 'nope')).status).toBe(400)
    expect((await send('POST', { app: '!!', workouts: [workout()] })).body).toMatchObject({ message: expect.stringMatching(/^app:/) })
    expect((await send('POST', 'x'.repeat(MAX_BODY + 1))).status).toBe(413)
    expect((await send('PUT', {})).status).toBe(405)
    expect((await send('OPTIONS', undefined, null)).status).toBe(204)
  })
})
