import { describe, expect, it } from 'vitest'
import { suggestNextWorkout } from '../workout/suggest'
import { dayCall, easedWords } from './day-call'
import { heroWords } from './hero'

describe('dayCall', () => {
  it('lets the easiest say win', () => {
    expect(dayCall({ tsb: 9, recovery: 'rest' })).toEqual({ call: 'easy', why: 'recovery' })
    expect(dayCall({ tsb: -30, recovery: 'ready' })).toEqual({ call: 'easy', why: 'fatigue' })
    expect(dayCall({ tsb: 9, recovery: 'ready', lastRpe: 10, hoursSinceLastRide: 12 })).toEqual({ call: 'easy', why: 'last-ride' })
    expect(dayCall({ tsb: 9, recovery: 'steady' })).toEqual({ call: 'steady', why: 'recovery' })
    expect(dayCall({ tsb: 9, hardRidesLast7: 3 })).toEqual({ call: 'steady', why: 'load' })
    expect(dayCall({ tsb: 9, recovery: 'ready' })).toEqual({ call: 'open', why: null })
  })

  it('keeps the headline, suggestion and readiness card in agreement in every case', () => {
    for (const recovery of [null, 'ready', 'steady', 'rest'] as const)
      for (const tsb of [null, -30, -15, 0, 9])
        for (const lastRpe of [6, 10])
          for (const hardRidesLast7 of [0, 3])
            for (const [hasFtp, daysSinceTest] of [[true, 10], [true, 60], [false, null]] as const)
              for (const ridesThisWeek of [0, 2]) {
                const i = { recovery, tsb, lastRpe, hardRidesLast7, hoursSinceLastRide: 12 }
                const day = dayCall(i)
                const at = JSON.stringify({ ...i, hasFtp, daysSinceTest, ridesThisWeek })
                const title = heroWords({ now: new Date(2026, 8, 29, 7), ridesThisWeek, ridesEver: 9, tsb, day }).title
                const pick = suggestNextWorkout({ ...i, hasFtp, daysSinceTest }).workoutId
                const card = recovery && easedWords(recovery, day)
                if (day.call === 'easy') {
                  expect(title, at).toMatch(/easy/)
                  expect(pick, at).toBe('builtin:recovery-spin-30')
                  if (recovery && recovery !== 'rest') expect(card && card.title, at).toMatch(/easy/i)
                } else if (day.call === 'steady') {
                  expect(title, at).not.toMatch(/Fresh/)
                  expect(pick, at).toBe('builtin:endurance-60')
                  if (recovery === 'ready') expect(card && card.advice, at).toMatch(/steady/)
                } else {
                  expect(title, at).not.toMatch(/easy|steady/)
                  expect(card, at).toBeNull()
                }
              }
  })
})
