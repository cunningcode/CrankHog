import { describe, expect, it } from 'vitest'
import { matchConfirmed, type ConfirmedSpan, type SessionSpan } from './confirmations'
import { completions, handStandIns, type ScheduledWorkout } from './schedule'

const at = (h: number, day = 23) => new Date(2026, 11, day, h).getTime()
const hand = (id: string, h: number, min: number, group: SessionSpan['group'] = 'swim', day = 23): ConfirmedSpan => ({ id, entryId: `e-${id}`, startedAt: at(h, day), group, movingS: min * 60 })
const rec = (id: string, h: number, min: number, group: SessionSpan['group'] = 'swim', day = 23): SessionSpan => ({ id, startedAt: at(h, day), group, movingS: min * 60 })
const planned = (n: number) => new Map([['2026-12-23|swim', n]])

describe('matchConfirmed', () => {
  it('takes the day’s recording of the sport, whatever the hour it was typed in', () => {
    expect([...matchConfirmed([hand('m', 21, 30)], [rec('g', 7, 33), rec('run', 8, 30, 'run'), rec('late', 7, 30, 'swim', 24)], { planned: planned(1) })]).toEqual([['m', 'g']])
  })

  it('leaves a recording twice as long, or one said to be another session', () => {
    expect(matchConfirmed([hand('m', 21, 30)], [rec('g', 7, 61)], { planned: planned(1) }).size).toBe(0)
    expect(matchConfirmed([hand('m', 21, 30)], [rec('g', 7, 30)], { planned: planned(1), taken: new Set(['g']) }).size).toBe(0)
  })

  it('waits when more swims were planned than recorded, then pairs each with its nearest length', () => {
    expect(matchConfirmed([hand('m', 21, 30)], [rec('g', 7, 30)], { planned: planned(2) }).size).toBe(0)
    const both = matchConfirmed([hand('a', 20, 30), hand('b', 21, 45)], [rec('g1', 7, 44), rec('g2', 17, 31)], { planned: planned(2) })
    expect(Object.fromEntries(both)).toEqual({ a: 'g2', b: 'g1' })
  })
})

describe('what the rider said was the session', () => {
  const entry = (over: Partial<ScheduledWorkout>): ScheduledWorkout => ({ id: 'e', date: '2026-12-23', workoutId: 'w1', workout: null, name: 'Sweet spot', source: 'manual', createdAt: 0, ...over })
  const outside = { id: 'garmin-1', startedAt: at(9), group: 'ride' as const }

  it('completes it, whatever the workout, and counts for nothing once it’s gone', () => {
    expect(completions([entry({})], [], [outside]).size).toBe(0)
    expect(completions([entry({ doneBy: 'garmin-1' })], [], [outside]).get('e')).toBe('garmin-1')
    expect(completions([entry({ doneBy: 'garmin-1' })], [], []).size).toBe(0)
  })

  it('isn’t given to another session too', () => {
    const swim = entry({ id: 'first', workoutId: null, sport: 'swim', createdAt: 0 })
    const other = entry({ id: 'second', workoutId: null, sport: 'swim', createdAt: 1, doneBy: 's' })
    expect([...completions([swim, other], [], [{ id: 's', startedAt: at(7), group: 'swim' }])]).toEqual([['second', 's']])
  })

  it('stands without the recording only where the rider marked it done by hand first', () => {
    expect(handStandIns([entry({ doneBy: 'garmin-1' })], [])).toEqual([])
    const e = entry({ doneBy: 'garmin-1', byHand: true })
    expect(completions([e], [], handStandIns([e], [])).get('e')).toBe('garmin-1')
    expect(handStandIns([e], [{ id: 'garmin-1' }])).toEqual([])
  })
})
