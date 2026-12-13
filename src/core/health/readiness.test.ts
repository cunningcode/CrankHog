import { describe, expect, it } from 'vitest'
import { hm, latestWeight, readHealthDay, readiness, type HealthDay } from './readiness'

/** A steady week: HRV about 52, resting heart rate about 48, 7.5 h of sleep. */
const week: HealthDay[] = [50, 54, 52, 53, 51, 52, 52].map((hrv, i) => ({ day: `2026-12-0${i + 4}`, hrv, restingHr: 48 + (i % 2), sleepS: 27000, sleepScore: 82 }))

describe('readiness', () => {
  it('is ready when last night matches the rider’s week', () => {
    const r = readiness([...week, { day: '2026-12-11', hrv: 53, restingHr: 48, sleepS: 27500, sleepScore: 85 }], '2026-12-11')!
    expect(r).toMatchObject({ level: 'ready', reasons: [], baseline: { hrv: 52, restingHr: 48, sleepS: 27000 }, baselineDays: 7 })
  })

  it('takes it steady with one thing down, and rests with two', () => {
    const steady = readiness([...week, { day: '2026-12-11', hrv: 46, restingHr: 48, sleepS: 27000 }], '2026-12-11')!
    expect(steady.level).toBe('steady')
    expect(steady.reasons).toEqual(['HRV 46 ms, below your week’s 52'])
    const rest = readiness([...week, { day: '2026-12-11', hrv: 46, restingHr: 55, sleepS: 19800 }], '2026-12-11')!
    expect(rest.level).toBe('rest')
    expect(rest.reasons).toEqual(['HRV 46 ms, below your week’s 52', 'resting heart rate 55, up from your usual 48', 'only 5 h 30 of sleep'])
  })

  it('rests when HRV is far down on its own', () => {
    expect(readiness([...week, { day: '2026-12-11', hrv: 38 }], '2026-12-11')!.level).toBe('rest')
  })

  it('flags a short night without a baseline, but never HRV or resting heart rate without one', () => {
    const r = readiness([{ day: '2026-12-11', hrv: 20, restingHr: 70, sleepS: 18000 }], '2026-12-11')!
    expect(r.level).toBe('steady')
    expect(r.reasons).toEqual(['only 5 h 00 of sleep'])
    expect(r.baselineDays).toBe(0)
  })

  it('has nothing to say without last night', () => {
    expect(readiness(week, '2026-12-11')).toBeNull()
    expect(readiness([{ day: '2026-12-11', vo2Max: 50 }], '2026-12-11')).toBeNull()
  })
})

describe('readHealthDay', () => {
  it('reads a row and drops what isn’t a number', () => {
    expect(readHealthDay('2026-12-11', { hrv: 44, sleepS: 'long' })).toMatchObject({ day: '2026-12-11', hrv: 44, sleepS: null })
    expect(readHealthDay('soon', {})).toBeNull()
  })
})

describe('the card’s words', () => {
  it('never says 60 minutes', () => {
    expect(hm(5 * 3600 + 59 * 60 + 40)).toBe('6 h 00')
    expect(hm(5 * 3600 + 30 * 60)).toBe('5 h 30')
  })

  it('counts only nights with something measured towards the baseline', () => {
    const days: HealthDay[] = [{ day: '2026-12-08', hrv: 50 }, { day: '2026-12-09', stressAvg: 30 }, { day: '2026-12-10', hrv: 0 }, { day: '2026-12-11', hrv: 52, sleepS: 27000 }]
    expect(readiness(days, '2026-12-11')!.baselineDays).toBe(1)
  })
})

describe('skin temperature and weight', () => {
  it('takes it steady when skin temperature runs warm', () => {
    const r = readiness([...week, { day: '2026-12-11', hrv: 52, restingHr: 48, sleepS: 27000, skinTempDev: 0.7 }], '2026-12-11')!
    expect(r.level).toBe('steady')
    expect(r.reasons[0]).toMatch(/skin temperature 0.7 °C above your usual/)
  })

  it('finds the newest weigh-in', () => {
    expect(latestWeight([{ day: '2026-12-01', weightKg: 76.2 }, { day: '2026-12-10', weightKg: 75.45, bodyFatPct: 17 }, { day: '2026-12-11' }])).toEqual({ day: '2026-12-10', weightKg: 75.5, bodyFatPct: 17 })
    expect(latestWeight([{ day: '2026-12-11' }])).toBeNull()
  })
})
