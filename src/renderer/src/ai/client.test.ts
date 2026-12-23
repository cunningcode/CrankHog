import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { settingsStore } from '../stores/settings'
import { db } from '../db/db'
import { actionWorld } from './coach-actions'
import { setWhoopConsent, WHOOP_COACH_KEY } from '../health/whoop-consent'
import { forgetWhoopHealth } from '../health/whoop-health'
import { forgetGarminHealth } from '../health/garmin-health'
import { coachContext, coachVoiceForFriends, coachVoiceNow } from './client'

afterEach(() => settingsStore.setState(DEFAULT_SETTINGS, true))

describe('the coach’s voice', () => {
  it('keeps the rider’s notes for every coach out of what friends read', () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, coach: { ...DEFAULT_SETTINGS.coach, notes: 'My left knee is the private bit' } }, true)
    expect(coachVoiceNow()).toContain('My left knee is the private bit')
    const friends = coachVoiceForFriends()
    expect(friends).not.toContain('My left knee')
    // the same coach otherwise: the persona line is the same
    expect(friends).toContain('[Coach settings]')
    expect(coachVoiceNow()).toContain(friends.split('\n')[1]!)
  })
})

// Garmin's agreement: Garmin data reaches an AI only with the rider's say-so, and only through the coach chat and its
// plans, which pass it; the crew race note (crew-race.ts), Claude over MCP and anything else ask without it
describe('Garmin data and the AI', () => {
  const garminRun = { id: 'garmin-1', startedAt: Date.now() - 3_600_000, sport: 'Run', subSport: null, name: 'Norfolk Running', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 170, hrLoad: 50, trainingEffect: null, garminLoad: null, device: 'Forerunner 965', source: 'garmin' as const, group: 'run' as const, garminId: '1' }

  it('leaves Garmin Connect’s activities out unless the caller passes the rider’s say-so', async () => {
    await db().delete()
    await db().open()
    await db().activities.put(garminRun)
    expect(await coachContext()).not.toMatch(/Norfolk|Forerunner/)
    expect(await coachContext(Date.now(), undefined, undefined, { garmin: false })).not.toMatch(/Norfolk/)
    expect(await coachContext(Date.now(), undefined, undefined, { garmin: true })).toMatch(/Norfolk/)
  })

  // the crew race note (crew-race.ts) asks coachContext() as below: its note is read by crew-mates who aren't friends
  it('gives sleep and recovery only with the say-so, never by default', async () => {
    window.crankhog = {
      invoke: async (_c: string, req: { op: string }) =>
        req.op === 'status' ? { ok: true, data: { connected: true, permissions: ['HEALTH_EXPORT'], connectedAt: 0 } } : req.op === 'health' ? { ok: true, data: [{ day: new Date().toLocaleDateString('en-CA'), data: { hrv: 61, sleepS: 26000 } }] } : { ok: false, error: 'no' },
      on: () => () => undefined,
      send: () => undefined,
    } as never
    forgetGarminHealth()
    expect(JSON.parse(await coachContext()).recovery).toBeFalsy()
    expect(JSON.parse(await coachContext(Date.now(), undefined, undefined, { garmin: true })).recovery?.nights?.[0]).toMatchObject({ hrv: 61 })
    // Health turned off in Garmin Connect: what was read a moment ago shows no more
    window.crankhog = {
      invoke: async (_c: string, req: { op: string }) => (req.op === 'status' ? { ok: true, data: { connected: true, permissions: ['ACTIVITY_EXPORT'], connectedAt: 0 } } : { ok: false, error: 'no' }),
      on: () => () => undefined,
      send: () => undefined,
    } as never
    expect(JSON.parse(await coachContext(Date.now(), undefined, undefined, { garmin: true })).recovery).toBeFalsy()
  })

  it('gives zones and heart rates from Garmin Connect only with the say-so', async () => {
    await db().delete()
    await db().open()
    await db().profile.add({ from: 1000, restHr: 47, maxHr: 186, lthr: 165 } as never)
    await db().kv.bulkPut([
      { key: 'garmin.restingHr.applied', value: { day: '2026-12-20', from: 1000 } },
      { key: 'garmin.maxHr.applied', value: { id: 'garmin-1', from: 1000 } },
      { key: 'hrZones.garminConnect', value: { activityId: 'garmin-1', at: 1, maxHr: 194, bottoms: [98, 117, 137, 156, 176] } },
    ])
    const athlete = async (garmin: boolean) => JSON.parse(await coachContext(Date.now(), undefined, undefined, { garmin })).athlete
    expect(await athlete(true)).toMatchObject({ restHr: 47, maxHr: 194, hrZones: { from: 'garmin' } })
    const without = await athlete(false)
    expect(without.restHr).toBeUndefined()
    expect(without.hrZones.from).toBe('guess')
    expect(JSON.stringify(without)).not.toMatch(/186|194|176/)
    expect(without.lthr).toBe(165)
  })

  it('gives WHOOP’s sleep and recovery in place of Garmin’s, only with the say-so and where a caller asks', async () => {
    await db().delete()
    await db().open()
    const day = new Date().toLocaleDateString('en-CA')
    window.crankhog = {
      invoke: async (c: string, req: { op: string }) =>
        req.op === 'status' ? { ok: true, data: { connected: true, refused: false, permissions: ['HEALTH_EXPORT'], connectedAt: 0 } } : req.op === 'health' ? { ok: true, data: [{ day, data: c === 'whoop' ? { recovery: 41, hrv: 70 } : { hrv: 61 } }] } : { ok: true, data: { read: true } },
      on: () => () => undefined,
      send: () => undefined,
    } as never
    forgetGarminHealth()
    forgetWhoopHealth()
    const recovery = async (opts: { garmin?: boolean; whoop?: boolean }) => JSON.parse(await coachContext(Date.now(), undefined, undefined, opts)).recovery
    expect(await recovery({ whoop: true })).toBeFalsy()
    expect(await recovery({ garmin: true, whoop: true })).toMatchObject({ source: 'Garmin' })
    await setWhoopConsent(WHOOP_COACH_KEY, true)
    expect(await recovery({ garmin: true, whoop: true })).toMatchObject({ source: 'WHOOP', nights: [{ whoopRecovery: 41, hrv: 70 }] })
    // a crew race note friends read asks for neither
    expect(await recovery({})).toBeFalsy()
  })

  it('marks nothing done from a Garmin activity for a coach card without the say-so', async () => {
    await db().delete()
    await db().open()
    await db().activities.put(garminRun)
    await db().schedule.put({ id: 'e1', date: new Date(garminRun.startedAt).toLocaleDateString('en-CA'), workoutId: null, workout: null, name: 'Easy run', source: 'manual', sport: 'run', session: { durationS: 2400 }, createdAt: 0 })
    const done = async (garmin: boolean) => (await actionWorld(Date.now(), { garmin })).entries.find((e) => e.id === 'e1')?.done
    expect(await done(false)).toBeFalsy()
    expect(await done(true)).toBe(true)
  })
})


describe('a stream to the AI', () => {
  it('sends the coach chat’s context apart from its messages', async () => {
    const { vi } = await import('vitest')
    const { streamAi } = await import('./client')
    const invoke = vi.fn(async () => ({ ok: true }))
    window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as never
    streamAi('chat', [{ role: 'user', content: 'Tired?' }], () => undefined, { context: 'CTX' })
    await Promise.resolve()
    expect(invoke).toHaveBeenCalledWith('ai.stream.start', expect.objectContaining({ purpose: 'chat', messages: [{ role: 'user', content: 'Tired?' }], context: 'CTX' }))
  })
})
