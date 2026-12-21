import { describe, expect, it } from 'vitest'
import { refOf } from '../coach-actions/refs'
import { normalizeRide } from '../ride/normalize'
import type { RideSummary } from '../ride/types'
import type { DayMark, TrainingPlan } from '../workout/plan'
import { dateKeyToMs, type ScheduledWorkout } from '../workout/schedule'
import { athleteContext, type AthleteContextInput, type AthleteContextJson, type ContextActivity, type ContextPlanned } from './athlete-context'

// Tuesday 17 November 2026, midday local time
const NOW = new Date(2026, 10, 17, 12).getTime()
const at = (key: string, hour = 9) => dateKeyToMs(key) + hour * 3_600_000

const ride = (id: string, key: string, extra: Partial<RideSummary> = {}): RideSummary =>
  normalizeRide({
    id,
    name: `Ride ${id}`,
    startedAt: at(key),
    movingS: 3600,
    distanceM: 30_000,
    tss: 60,
    np: 220,
    laps: Array.from({ length: 12 }, (_, i) => ({ index: i, startS: i * 300, durationS: 300, avgPower: 200 })),
    ...extra,
  } as unknown as RideSummary)

const entry = (id: string, date: string, extra: Partial<ScheduledWorkout> = {}): ScheduledWorkout => ({ id, date, workoutId: `w-${id}`, workout: null, name: `Workout ${id}`, source: 'manual', createdAt: 0, ...extra })

const activity = (id: string, key: string, extra: Partial<ContextActivity> = {}): ContextActivity => ({
  id,
  startedAt: at(key, 7),
  sport: 'running',
  subSport: null,
  name: `Run ${id}`,
  movingS: 1800,
  distanceM: 6000,
  avgHr: 150,
  maxHr: 170,
  hrLoad: 40,
  trainingEffect: null,
  ...extra,
})

const plan: TrainingPlan = {
  id: 'p1',
  name: 'Gran fondo build',
  description: 'Twelve weeks to the fondo.',
  items: [],
  rideDays: [1, 3, 5],
  startDate: '2026-11-02',
  onCalendar: true,
  eventId: 'race',
  source: 'files',
  createdAt: 0,
  updatedAt: 0,
}

const race: DayMark = { id: 'race', date: '2026-12-13', kind: 'event', name: 'Gran fondo', priority: 'A' }

function input(over: Partial<AthleteContextInput> = {}): AthleteContextInput {
  const schedule = [
    entry('a', '2026-11-03', { planId: 'p1', workoutId: 'w-done' }),
    entry('b', '2026-11-12', { planId: 'p1' }),
    entry('c', '2026-11-17', { planId: 'p1' }),
    entry('d', '2026-11-18', { planId: 'p1' }),
    entry('e', '2026-11-20', { sport: 'run', workoutId: null, name: 'Long run', session: { durationS: 5400, effort: 'easy', text: '- 90m Z2 HR' } }),
    entry('f', '2026-12-10', { planId: 'p1' }),
  ]
  const planned = new Map<string, ContextPlanned>(schedule.map((e) => [e.id, { durationS: 3600, load: 70, distanceM: null, steps: `- 10m ramp 50-75%\n- 40m 70%`, notes: `Notes for ${e.id}` }]))
  return {
    now: NOW,
    units: { distance: 'mi', weight: 'lb' },
    profile: { weightKg: 75, birthYear: 1980, lthr: 168, runThresholdPaceSPerKm: 270, swimCssSPer100m: 105 },
    ftpHistory: [
      { date: at('2026-09-01'), ftpW: 240, source: 'manual' },
      { date: at('2026-11-01'), ftpW: 255, source: 'test-ramp' },
    ],
    eftpW: 258,
    bestPower: { last90: [{ durationS: 300, watts: 320.4 }], last365: [{ durationS: 300, watts: 330 }] },
    weeks: [{ weekStart: at('2026-11-16', 0), tss: 120.4, hours: 2.04, rides: 1, others: 1 }],
    rides: [ride('done', '2026-11-03', { workoutId: 'w-done' }), ride('r2', '2026-11-15')],
    activities: [activity('run1', '2026-11-14'), activity('swim1', '2026-11-16', { sport: 'swimming', name: 'Pool', distanceM: 2000, movingS: 2400 })],
    loadHistory: [
      { date: '2026-11-03', tss: 60 },
      { date: '2026-11-15', tss: 60 },
    ],
    plans: [plan],
    schedule,
    planned,
    marks: [race, { id: 'sick', date: '2026-11-10', kind: 'sick', note: 'Head cold' }],
    workouts: [{ name: 'My threshold', sport: 'ride', durationS: 3600, load: 80, tags: ['threshold'], favorite: true }],
    ...over,
  }
}

const parse = (json: string) => JSON.parse(json) as AthleteContextJson

describe('athleteContext', () => {
  it('dates everything with its weekday, and says what the rider reads units in', () => {
    const c = parse(athleteContext(input()))
    expect(c.today).toBe('2026-11-17 Tue')
    expect(c.riderUnits).toEqual({ distance: 'mi', weight: 'lb' })
    expect(c.calendar[0]?.date).toBe('2026-11-03 Tue')
  })

  it('adds training levels and power skills when any ride counts, and leaves them out otherwise', () => {
    expect(parse(athleteContext(input())).trainingLevels).toBeUndefined()
    const levels = { endurance: 4.06, tempo: 3, sweetSpot: 5.5, threshold: 5.44, vo2max: 4, anaerobic: 1, sprint: 2 }
    const graceDays = { endurance: 10, tempo: 10, sweetSpot: 10, threshold: 10, vo2max: -3, anaerobic: 10, sprint: 10 }
    const c = parse(athleteContext(input({ progression: { levels, graceDays, powerSkills: { standards: "women's", sprint: 'Fair', attack: 'Good', climb: 'Good', riderType: 'all-rounder' } } })))
    expect(c.trainingLevels?.levels.threshold).toBe(5.4)
    expect(c.trainingLevels?.slipping).toEqual(['vo2max'])
    expect(c.trainingLevels?.powerSkills).toMatchObject({ standards: "women's", climb: 'Good' })
  })

  it('gives the rider’s sex when they have chosen standards, and nothing made up when not', () => {
    expect(parse(athleteContext(input())).athlete.sex).toBeUndefined()
    const base = input()
    expect(parse(athleteContext({ ...base, profile: { ...base.profile!, sex: 'female' } })).athlete.sex).toBe('female')
  })

  it('gives the athlete as of today', () => {
    const c = parse(athleteContext(input()))
    expect(c.athlete).toMatchObject({ ftpW: 255, eftpW: 258, weightKg: 75, wPerKg: 3.4, age: 46, lthr: 168, runThresholdPace: '4:30/km', swimCss: '1:45/100m' })
    expect(c.bestPower.last90d).toEqual({ '300s': 320 })
  })

  it('shows the calendar with what was done, missed and is coming, and steps only for the days ahead', () => {
    const c = parse(athleteContext(input()))
    const cal = (name: string) => c.calendar.find((e) => e.name === name)
    expect(cal('Workout a')).toMatchObject({ status: 'done', plan: 'Gran fondo build', min: 60, load: 70 })
    expect(cal('Workout a')?.steps).toBeUndefined()
    expect(cal('Workout b')?.status).toBe('missed')
    expect(cal('Workout c')).toMatchObject({ status: 'today', steps: '- 10m ramp 50-75%\n- 40m 70%', notes: 'Notes for c' })
    expect(cal('Workout d')).toMatchObject({ date: '2026-11-18 Wed', status: 'planned' })
    expect(cal('Long run')).toMatchObject({ sport: 'run', effort: 'easy', status: 'planned' })
    // more than two weeks ahead: on the calendar, without its steps
    expect(cal('Workout f')).toBeDefined()
    expect(cal('Workout f')?.steps).toBeUndefined()
  })

  it('says where each plan is and the race it builds to', () => {
    const c = parse(athleteContext(input()))
    expect(c.plans[0]).toMatchObject({
      name: 'Gran fondo build',
      onCalendar: true,
      trainingDays: ['Tue', 'Thu', 'Sat'],
      race: { name: 'Gran fondo', date: '2026-12-13 Sun', priority: 'A' },
      firstDay: '2026-11-03 Tue',
      lastDay: '2026-12-10 Thu',
      week: '3 of 6',
      done: 1,
      missed: 1,
      today: 1,
      planned: 2,
    })
  })

  it('projects form on race day from the planned load, and lists days off', () => {
    const c = parse(athleteContext(input()))
    expect(c.events[0]).toMatchObject({ name: 'Gran fondo', daysAway: 26 })
    expect(c.events[0]?.projectedForm?.ctl).toBeGreaterThan(0)
    expect(c.daysOff).toEqual([{ ref: refOf('m', 'sick'), date: '2026-11-10 Tue', kind: 'sick', note: 'Head cold' }])
    expect(c.fitness.now?.ctl).toBeGreaterThan(0)
  })

  it('tells the crew’s race from the rider’s own copy of it', () => {
    const crew: DayMark = { id: 'crew-race-r1', date: '2026-12-13', kind: 'event', name: 'Gran fondo', priority: 'A' }
    const c = parse(athleteContext(input({ marks: [race, crew] })))
    expect(c.events.map((e) => [e.ref, e.crewRace])).toEqual([
      [refOf('m', 'race'), undefined],
      [refOf('m', 'crew-race-r1'), true],
    ])
  })

  it('includes runs and swims with their pace', () => {
    const c = parse(athleteContext(input()))
    expect(c.otherActivities).toEqual([
      expect.objectContaining({ sport: 'run', km: 6, pace: '5:00/km', load: 40, from: 'fit' }),
      expect.objectContaining({ sport: 'swim', m: 2000, pace: '2:00/100m' }),
    ])
    expect(c.workouts).toEqual([{ name: 'My threshold', sport: 'ride', min: 60, load: 80, tags: ['threshold'], favorite: true }])
  })

  it('gives the rider’s heart-rate zones and each ride’s minutes in them, Garmin’s five, where a ride can say', () => {
    const rides = [
      ride('garmin', '2026-11-14', { hrZonesS: [600, 1200, 1500, 300, 0], hrZonesFrom: 'garmin' }),
      // saved before the five zones: Friel's seven on the LTHR can't be read as Garmin's, five by percent of max can
      ride('friel', '2026-11-15', { hrZonesS: [600, 0, 1200, 0, 0, 0, 0], athlete: { ftpW: 250, weightKg: 75, lthr: 165 } }),
      ride('pct', '2026-11-16', { hrZonesS: [600, 0, 1200, 1200, 0], athlete: { ftpW: 250, weightKg: 75, maxHr: 190 } }),
    ]
    const c = parse(athleteContext(input({ rides, hrZones: { maxHr: 186, bottoms: [93, 112, 131, 149, 168], source: 'garmin' } })))
    expect(c.athlete.hrZones).toEqual({ maxHr: 186, startBpm: [93, 112, 131, 149, 168], from: 'garmin' })
    expect(c.rides.map((r) => r.hrZonesMin)).toEqual([[10, 20, 25, 5, 0], undefined, [10, 0, 20, 20, 0]])
    // power zones stay Coggan's
    expect(c.rides[0]?.zonesMin).toEqual([])
    expect(parse(athleteContext(input())).athlete.hrZones).toBeUndefined()
  })

  it('keeps laps for the latest rides only', () => {
    const rides = Array.from({ length: 15 }, (_, i) => ride(`r${i}`, `2026-11-${String(i + 1).padStart(2, '0')}`))
    const c = parse(athleteContext(input({ rides })))
    expect(c.rides).toHaveLength(15)
    expect(c.rides[14]?.laps).toHaveLength(12)
    expect(c.rides[5]?.laps).toHaveLength(12)
    expect(c.rides[4]?.laps).toBeUndefined()
  })

  it('drops detail before anything else to fit the budget', () => {
    const full = athleteContext(input())
    const tight = parse(athleteContext(input(), full.length - 1))
    expect(tight.calendar.length).toBeGreaterThan(0)
    expect(tight.plans).toHaveLength(1)
    expect(tight.calendar.filter((e) => e.steps).length).toBeLessThan(parse(full).calendar.filter((e) => e.steps).length)
  })

  it('stays inside the budget for a rider with a lot going on', () => {
    const long = 'x'.repeat(5000)
    const days = Array.from({ length: 200 }, (_, i) => new Date(2026, 9, 1 + i))
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const schedule = days.flatMap((d, i) => [0, 1, 2].map((n) => entry(`e${i}-${n}`, key(d), { name: long })))
    const json = athleteContext(
      input({
        rides: days.slice(0, 50).map((d, i) => ride(`r${i}`, key(d), { name: long, notes: long, laps: Array.from({ length: 60 }, (_, j) => ({ index: j, label: long, durationS: 60 })) as RideSummary['laps'] })),
        activities: days.slice(0, 50).map((d, i) => activity(`a${i}`, key(d), { name: long, notes: long })),
        schedule,
        planned: new Map(schedule.map((e) => [e.id, { durationS: 3600, load: 50, distanceM: null, steps: long, notes: long }])),
        plans: Array.from({ length: 30 }, (_, i) => ({ ...plan, id: `p${i}`, name: long, description: long })),
        marks: days.map((d, i) => ({ id: `m${i}`, date: key(d), kind: i % 2 ? 'event' : 'rest', name: long, note: long }) as DayMark),
        workouts: Array.from({ length: 200 }, () => ({ name: long, sport: 'ride' as const, durationS: 3600, load: 50, tags: [long], favorite: false })),
      }),
    )
    expect(json.length).toBeLessThanOrEqual(40_000)
  })

  it('gives every calendar entry, event, day off and plan a ref to name it by, and carries a plan draft', () => {
    const c = JSON.parse(athleteContext({ ...input(), draft: { name: 'Draft', weeks: 2 } })) as AthleteContextJson
    for (const e of c.calendar) expect(e.ref).toMatch(/^c[0-9a-z]{7}$/)
    expect(c.events[0]?.ref).toMatch(/^m[0-9a-z]{7}$/)
    expect(c.plans[0]?.ref).toMatch(/^p[0-9a-z]{7}$/)
    expect(c.planDraft).toEqual({ name: 'Draft', weeks: 2 })
    expect(new Set(c.calendar.map((e) => e.ref)).size).toBe(c.calendar.length)
  })
})

describe('recovery from WHOOP', () => {
  it('names WHOOP, with its recovery and strain', () => {
    const c = JSON.parse(athleteContext(input({ recovery: { source: 'whoop', readiness: null, days: [{ day: '2026-11-17', recovery: 0, strain: 12.4, hrv: 60 }] } }))) as AthleteContextJson
    expect(c.recovery).toEqual({ source: 'WHOOP', nights: [{ date: '2026-11-17', whoopRecovery: 0, whoopStrain: 12.4, hrv: 60 }] })
  })
})

describe('recovery from Garmin', () => {
  it('gives the coach the whole day Garmin sent, credited, and leaves out what it didn’t measure', () => {
    const day = {
      day: '2026-11-17',
      sleepS: 27000,
      deepS: 5400,
      bedtime: '22:40',
      wakeTime: '06:35',
      restingHr: 0,
      bbWake: 85,
      bbHigh: 88,
      bbLow: 30,
      bbSleep: 56,
      moderateS: 1200,
      vigorousS: 900,
      stressRestS: 36000,
      stressWord: 'balanced',
      fitnessAge: 34,
      snapHr: 62,
      snapHrv: 41,
      breathingVar: 'minimal',
    }
    const c = JSON.parse(athleteContext(input({ recovery: { readiness: null, days: [day] } }))) as AthleteContextJson
    expect(c.recovery).toEqual({
      source: 'Garmin',
      nights: [
        {
          date: '2026-11-17',
          sleepH: 7.5,
          deepH: 1.5,
          bedtime: '22:40',
          wakeTime: '06:35',
          breathingVariations: 'minimal',
          bodyBatteryOnWaking: 85,
          bodyBatteryHigh: 88,
          bodyBatteryLow: 30,
          bodyBatteryFromSleep: 56,
          fitnessAge: 34,
          stressWord: 'balanced',
          restfulH: 10,
          intensityMin: 50,
          snapshot: { hr: 62, hrv: 41 },
        },
      ],
    })
  })

  it('sends fewer days when the context runs short', () => {
    const days = Array.from({ length: 14 }, (_, i) => ({ day: `2026-11-${String(i + 4).padStart(2, '0')}`, hrv: 50 + i, restingHr: 48 }))
    const full = JSON.parse(athleteContext(input({ recovery: { readiness: null, days } }))) as AthleteContextJson
    expect(full.recovery?.nights).toHaveLength(14)
    const short = JSON.parse(athleteContext(input({ recovery: { readiness: null, days } }), 2_000)) as AthleteContextJson
    expect(short.recovery!.nights.length).toBeLessThan(14)
    expect(short.recovery!.nights.at(-1)!.date).toBe('2026-11-17')
  })
})

describe('fuel', () => {
  it('goes with the session it was logged for, an hour’s worth', () => {
    const base = input({})
    const r = base.rides.at(-1)!
    const c = JSON.parse(athleteContext(input({ fuel: new Map([[r.id, { carbsG: Math.round((r.movingS / 3600) * 60), gut: 'good' as const }]]) }))) as AthleteContextJson
    expect(c.rides.at(-1)!.fuel).toMatchObject({ stomach: 'good' })
    expect(c.rides.at(-1)!.fuel!.carbsGPerH).toBeCloseTo(60, -1)
    expect(c.rides.slice(0, -1).every((x) => x.fuel === undefined)).toBe(true)
  })
})
