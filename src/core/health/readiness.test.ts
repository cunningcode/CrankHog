import { describe, expect, it } from 'vitest'
import { bodyBatteryWords, hm, intensityMinutes, latestWeight, learningWords, readHealthDay, readiness, READINESS_WORDS, type HealthDay } from './readiness'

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

describe('WHOOP’s recovery score', () => {
  const last = (recovery: number, over: Partial<HealthDay> = {}) => readiness([...week, { day: '2026-12-11', hrv: 53, restingHr: 48, sleepS: 27500, recovery, ...over }], '2026-12-11')!

  it('rests in the red, whatever the rider’s own numbers say', () => {
    expect(last(33)).toMatchObject({ level: 'rest', reasons: ['WHOOP recovery 33 %, in the red'], today: { recovery: 33 } })
    expect(last(0).level).toBe('rest')
  })

  it('leaves yellow and green to the rider’s own numbers', () => {
    expect(last(34)).toMatchObject({ level: 'ready', reasons: [] })
    expect(last(90, { hrv: 46 }).level).toBe('steady')
  })

  it('is enough on its own, and left out where there’s none (Garmin)', () => {
    expect(readiness([{ day: '2026-12-11', recovery: 20 }], '2026-12-11')!.level).toBe('rest')
    expect(readiness([...week, { day: '2026-12-11', hrv: 53 }], '2026-12-11')!.today).not.toHaveProperty('recovery')
  })
})

describe('readHealthDay', () => {
  it('reads a row and drops what isn’t a number', () => {
    expect(readHealthDay('2026-12-11', { hrv: 44, sleepS: 'long' })).toMatchObject({ day: '2026-12-11', hrv: 44, sleepS: null })
    expect(readHealthDay('soon', {})).toBeNull()
  })

  it('reads Garmin’s words and clock times only when they look like them', () => {
    const d = readHealthDay('2026-12-13', { stressWord: 'balanced', breathingVar: 'minimal', bedtime: '22:40', wakeTime: '6:35', bbWake: 86, fitnessAge: 34 })!
    expect(d).toMatchObject({ stressWord: 'balanced', breathingVar: 'minimal', bedtime: '22:40', wakeTime: null, bbWake: 86, fitnessAge: 34 })
    expect(readHealthDay('2026-12-13', { stressWord: '<b>calm</b>', bedtime: '25:00' })).toMatchObject({ stressWord: null, bedtime: null })
  })
})

describe('intensity minutes', () => {
  it('counts vigorous minutes double, as Garmin does, and nothing when neither came', () => {
    expect(intensityMinutes({ day: '2026-12-13', moderateS: 1200, vigorousS: 900 })).toBe(50)
    expect(intensityMinutes({ day: '2026-12-13', moderateS: 0, vigorousS: 0 })).toBe(0)
    // one without the other isn't the day's count
    expect(intensityMinutes({ day: '2026-12-13', moderateS: 1200 })).toBeNull()
    expect(intensityMinutes({ day: '2026-12-13' })).toBeNull()
  })
})

describe('the first nights', () => {
  // Ray connected in the evening: the 12th brought resting heart rate, the 13th the first night
  it('shows last night without a verdict until three nights are in, counting them', () => {
    const first = readiness([{ day: '2026-12-13', hrv: 44, restingHr: 52, sleepS: 27000 }], '2026-12-13')!
    expect(first).toMatchObject({ level: 'ready', learning: true, today: { hrv: 44, restingHr: 52 } })
    expect(learningWords(first)).toEqual({ title: 'Last night', note: 'Getting to know your normal: 1 of 3 nights.' })
    const second = readiness([{ day: '2026-12-12', restingHr: 52 }, { day: '2026-12-13', hrv: 44, restingHr: 51, sleepS: 27000 }], '2026-12-13')!
    expect(learningWords(second)!.note).toBe('Getting to know your normal: 2 of 3 nights.')
    const third = readiness([{ day: '2026-12-11', hrv: 40 }, { day: '2026-12-12', restingHr: 52 }, { day: '2026-12-13', hrv: 44 }], '2026-12-13')!
    expect(learningWords(third)!.note).toBe('Getting to know your normal: 3 of 3 nights, so comparisons start tomorrow.')
    // then the baselines read, and the verdict comes back
    const fourth = readiness([...week, { day: '2026-12-11', hrv: 53, restingHr: 48, sleepS: 27500 }], '2026-12-11')!
    expect(fourth.learning).toBe(false)
    expect(learningWords(fourth)).toBeNull()
  })

  it('still says a short night is one, while learning', () => {
    const r = readiness([{ day: '2026-12-13', hrv: 44, sleepS: 18000 }], '2026-12-13')!
    expect(r.level).toBe('steady')
    expect(learningWords(r)).toEqual({ title: null, note: 'Getting to know your normal: 1 of 3 nights.' })
    expect(READINESS_WORDS[r.level].title).toBe('Take it steady')
  })
})

describe('Body Battery on the card', () => {
  const today = { day: '2026-12-13', sleepS: null, sleepScore: null, hrv: null, restingHr: null, bodyBattery: null, bbWake: null, bbSleep: null }
  it('says the level on waking first, then what the night charged, then what today charged', () => {
    expect(bodyBatteryWords({ ...today, bbWake: 85, bbSleep: 56, bodyBattery: 60 })).toBe('Body Battery 85 this morning')
    expect(bodyBatteryWords({ ...today, bbSleep: 56, bodyBattery: 60 })).toBe('Body Battery +56 overnight')
    expect(bodyBatteryWords({ ...today, bbSleep: -3, bodyBattery: 60 })).toBe('Body Battery +60 charged today')
    expect(bodyBatteryWords(today)).toBeNull()
  })

  it('reads the waking level from the day Garmin sent', () => {
    expect(readiness([{ day: '2026-12-13', restingHr: 52, bbWake: 85, bbCharged: 60, bbSleep: 56 }], '2026-12-13')!.today).toMatchObject({ bbWake: 85, bodyBattery: 60, bbSleep: 56 })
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
