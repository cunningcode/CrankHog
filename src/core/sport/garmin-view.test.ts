import { describe, expect, it } from 'vitest'
import { cadenceOf, feelWords, garminTiles, paceText, runCadenceFactor, strokeWords, type TileInput } from './garmin-view'

const run: TileInput = { group: 'run', movingS: 3600, elapsedS: 3720, distanceM: 12_000, avgHr: 150, maxHr: 171, avgW: null, npW: null, climbM: 80, trainingEffect: { aerobic: 3.4, anaerobic: 0.8 }, garminLoad: 143, extras: { kcal: 812, avgSpeed: 3.333, maxSpeed: 4.5, avgRunCad: 86, maxRunCad: 95, steps: 10_320, lossM: 78, gct: 251, gctBal: 49.6, vo: 85.3, vr: 7.9, stride: 1.12, avgTemp: 18.5, minTemp: 16, maxTemp: 21, rpe: 7, feel: 75 } }

describe('pace and speed', () => {
  it('says a run’s pace a kilometre or mile, a swim’s a 100 m or yd, a ride’s speed', () => {
    expect(paceText(3.333, 'run', 'metric', 'kmh')).toBe('5:00 /km')
    expect(paceText(3.333, 'run', 'imperial', 'mph')).toBe('8:03 /mi')
    expect(paceText(1, 'swim', 'metric', 'kmh')).toBe('1:40 /100 m')
    expect(paceText(1, 'swim', 'imperial', 'mph')).toBe('1:31 /100 yd')
    expect(paceText(10, 'ride', 'metric', 'kmh')).toBe('36 km/h')
    expect(paceText(10, 'ride', 'imperial', 'mph')).toBe('22.4 mph')
    expect(paceText(0, 'run', 'metric', 'kmh')).toBeNull()
  })
})

describe('run cadence', () => {
  it('doubles a run cadence given in strides, by the steps it counted, and leaves steps as they are', () => {
    // 10,320 steps in an hour is 172 a minute: Garmin's 86 is strides
    expect(runCadenceFactor({ avgRunCad: 86, steps: 10_320 }, 3600, 'run')).toBe(2)
    expect(runCadenceFactor({ avgRunCad: 172, steps: 10_320 }, 3600, 'run')).toBe(1)
    // with no steps: under 125 a minute running is strides; a walk is left as given
    expect(runCadenceFactor({ avgRunCad: 86 }, 3600, 'run')).toBe(2)
    expect(runCadenceFactor({ avgRunCad: 110 }, 3600, 'other')).toBe(1)
    expect(cadenceOf({ avgRunCad: 86, maxRunCad: 95, steps: 10_320 }, 3600, 'run')).toEqual({ avg: 172, max: 190, unit: 'spm' })
    expect(cadenceOf({ avgBikeCad: 88, maxBikeCad: 120 }, 3600, 'ride')).toEqual({ avg: 88, max: 120, unit: 'rpm' })
    expect(cadenceOf({ avgSwimCad: 30 }, 1800, 'swim')).toEqual({ avg: 30, max: null, unit: 'strokes/min' })
  })
})

describe('the tiles', () => {
  it('shows a run’s numbers, running dynamics and how it felt', () => {
    const tiles = garminTiles(run, 'metric', 'kmh')
    expect(Object.fromEntries(tiles.map(([k, v, sub]) => [k, sub ? `${v} | ${sub}` : v]))).toEqual({
      'Moving time': '1:00:00 | 1:02:00 in all',
      Distance: '12 km',
      Pace: '5:00 /km | 3:42 /km best',
      'Heart rate': '150 bpm | 171 max',
      Cadence: '172 spm | 190 max',
      Calories: '812 kcal',
      Climbing: '80 m | 78 m down',
      Steps: '10,320',
      'Training Effect': '3.4 | aerobic, 0.8 anaerobic',
      'Garmin load': '143',
      'Ground contact': '251 ms | 49.6 % left',
      'Vertical oscillation': '8.5 cm | 7.9 % ratio',
      Stride: '1.12 m',
      Temperature: '18.5 °C | 16 to 21 °C',
      'How it felt': '7 of 10 | Strong',
    })
  })

  it('shows a pool swim’s pool, lengths and strokes, in yards where the pool is in yards', () => {
    const swim: TileInput = { ...run, group: 'swim', distanceM: 1828.8, climbM: null, trainingEffect: null, garminLoad: null, extras: { poolM: 22.86, lengths: 80, strokes: 1200, strokeM: 1.52, avgSwimCad: 28 } }
    const t = Object.fromEntries(garminTiles(swim, 'imperial', 'mph').map(([k, v, sub]) => [k, sub ? `${v} | ${sub}` : v]))
    expect(t).toMatchObject({ Distance: '2,000 yd', Pool: '25 yd | 80 lengths', Strokes: '1,200 | 1.52 m a stroke', Cadence: '28 strokes/min' })
  })

  it('shows only what an activity from before has', () => {
    const old: TileInput = { group: 'other', movingS: 1800, elapsedS: null, distanceM: null, avgHr: 120, maxHr: null, avgW: null, npW: null, climbM: null, trainingEffect: null, garminLoad: null, extras: {} }
    expect(garminTiles(old, 'metric', 'kmh').map(([k]) => k)).toEqual(['Moving time', 'Heart rate'])
  })

  it('takes a leg’s numbers from its session in the parent’s file', () => {
    const leg: TileInput = { ...run, extras: {}, session: { start: 0, sport: 'running', subSport: null, elapsedS: 3600, te: null, teAn: null, garminLoad: null, vo: 90, gct: 240, gctBal: null, vr: null, stride: null, poolM: null, strokes: null, strokeM: null, stroke: null, lrBal: null, avgTemp: null, maxTemp: null, minTemp: null, breaths: null, sweatMl: 500, rpe: null, feel: null } }
    const t = Object.fromEntries(garminTiles(leg, 'metric', 'kmh').map(([k, v]) => [k, v]))
    expect(t).toMatchObject({ 'Ground contact': '240 ms', 'Vertical oscillation': '9.0 cm', Sweat: '500 ml' })
  })
})

describe('words', () => {
  it('names Garmin’s feel and a stroke', () => {
    expect([0, 25, 50, 75, 100].map(feelWords)).toEqual(['Very weak', 'Weak', 'Normal', 'Strong', 'Very strong'])
    expect(strokeWords('individual_medley')).toBe('Individual medley')
    expect(strokeWords('im')).toBe('Individual medley')
    expect(strokeWords(null)).toBe('')
  })
})
