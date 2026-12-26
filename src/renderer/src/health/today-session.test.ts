import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ScheduledWorkout } from '@core/workout/schedule'
import { db } from '../db/db'
import { historyDays } from '../db/fitness'
import { hardToday } from './readiness-swap'
import { bpmRange, todaySession } from './today-session'

const now = new Date(2026, 11, 26, 9).getTime()
const run = (name: string, text: string, notes = ''): ScheduledWorkout => ({ id: name, date: '2026-12-26', workoutId: null, workout: null, name, source: 'manual', sport: 'run', session: { durationS: 3600, text, notes }, createdAt: 1 })

beforeEach(async () => {
  await db().delete()
  await db().open()
})

describe('today’s session', () => {
  it('knows an easy run by its steps, and its heart rate by its notes', async () => {
    const s = await todaySession(run('Long run 12 mi', '- 12mi Z2 HR easy', 'Conversational the whole way, 120-139 bpm; carbs every 40-45 min.'), 250, {})
    expect(s).toMatchObject({ sport: 'run', effort: 'easy', bpm: '120–139 bpm' })
  })

  it('offers to ease a run whose steps are hard, though no effort was given', async () => {
    await db().schedule.put(run('Threshold', '- 10m Z2 HR\n- 20m Z4 HR'))
    expect((await hardToday('rest', now))?.name).toBe('Threshold')
  })

  it('takes a heart rate only when there’s one to take', () => {
    expect(bpmRange('hold 120 to 139 bpm')).toBe('120–139 bpm')
    expect(bpmRange('120-139 bpm, then 150-160 bpm')).toBeNull()
    expect(bpmRange('90-100 rpm')).toBeNull()
  })
})

describe('historyDays', () => {
  it('counts from the first session with a load, whatever its sport, and never a simulated ride', async () => {
    expect(await historyDays(now)).toBeNull()
    await db().rides.put({ id: 'sim', startedAt: new Date(2026, 5, 1).getTime(), tss: 50, simulated: true } as never)
    await db().activities.put({ id: 'a', startedAt: new Date(2026, 11, 15, 22).getTime(), sport: 'racket', movingS: 3600, hrLoad: 70, garminLoad: null } as never)
    await db().rides.put({ id: 'r', startedAt: new Date(2026, 11, 20).getTime(), tss: 50, simulated: false } as never)
    expect(await historyDays(now)).toBe(12)
  })
})
