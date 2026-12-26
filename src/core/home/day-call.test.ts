import { describe, expect, it } from 'vitest'
import { suggestNextWorkout } from '../workout/suggest'
import { dayCall, easedWords, FORM_LEARNING_DAYS, learningForm, mainSession, planWords } from './day-call'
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

describe('the day’s call over what’s planned', () => {
  const longRun = { name: 'Long run 12 mi', effort: 'easy' as const, durationS: 104 * 60, bpm: '120–139 bpm' }
  const intervals = { name: 'Intervals 3x1 mi', effort: 'hard' as const, durationS: 53 * 60 }
  const now = new Date(2026, 11, 26, 9)

  // the report: "spin, don't sprint" above a 12-mile run on the calendar
  it('talks about today’s run, never a spin', () => {
    const day = dayCall({ tsb: -36, recovery: 'ready' })
    const line = 'Long run 12 mi is on your plan: keep it easy, 120–139 bpm, and cut it short if it stops feeling that way.'
    const hero = heroWords({ now, ridesThisWeek: 1, ridesEver: 5, tsb: -36, day, plan: longRun })
    expect(hero.sub).toBe(`1 ride on the track this week. Your form is -36. ${line}`)
    expect(easedWords('ready', day, longRun)?.advice).toBe(`A good night, but you’re carrying a lot of fatigue. ${line}`)
  })

  it('says to ease or move a hard session on a low day, and leaves it alone on a good one', () => {
    expect(planWords('easy', intervals)).toBe('Intervals 3x1 mi is on your plan, and it’s a hard one: make it easy, or move it.')
    expect(planWords('steady', intervals)).toContain('keep it steady, or move it')
    expect(planWords('open', intervals)).toBe('Intervals 3x1 mi is on your plan today.')
    expect(planWords('steady', { name: 'Tempo 2x12 min' })).toBe('Tempo 2x12 min is on your plan: keep it steady.')
  })

  it('never says spin with something planned, whatever the day', () => {
    for (const recovery of [null, 'ready', 'steady', 'rest'] as const)
      for (const tsb of [null, -36, -15, 0, 9])
        for (const lastRpe of [6, 10])
          for (const plan of [longRun, intervals, { name: 'Swim' }])
            for (const ridesThisWeek of [0, 2, 5]) {
              const day = dayCall({ recovery, tsb, lastRpe, hoursSinceLastRide: 12 })
              const hero = heroWords({ now, ridesThisWeek, ridesEver: 9, tsb, day, plan })
              const card = recovery && easedWords(recovery, day, plan)
              expect(hero.sub).toContain(plan.name)
              expect(`${hero.sub} ${card ? card.advice : ''}`).not.toMatch(/spin|riding|go hard/)
              if (plan !== intervals) expect(hero.title).not.toContain('Spend')
            }
  })

  it('goes by the hard session of the day, else the longest', () => {
    expect(mainSession([longRun, intervals])).toBe(intervals)
    expect(mainSession([{ name: 'Mobility', durationS: 1800 }, longRun])).toBe(longRun)
    expect(mainSession([])).toBeNull()
  })

  it('lets form count from six weeks of training', () => {
    expect(learningForm(12)).toBe(true)
    expect(learningForm(FORM_LEARNING_DAYS - 1)).toBe(true)
    expect(learningForm(FORM_LEARNING_DAYS)).toBe(false)
    expect(learningForm(null)).toBe(false)
  })
})
