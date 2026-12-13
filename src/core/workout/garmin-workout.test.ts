import { describe, expect, it } from 'vitest'
import { parseSession } from '../multisport/parse'
import { GARMIN_MAX_STEPS, garminBikeWorkout, garminMultisport, garminSessionWorkout, otherSport, type GarminRepeatStep, type GarminWorkoutStep } from './garmin-workout'
import type { Workout } from './model'

const bike = (segments: Workout['segments']): Pick<Workout, 'name' | 'description' | 'segments'> => ({ name: 'Sweet spot 3x10', description: 'Three blocks under threshold.', segments })

const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error(JSON.stringify(r))
  return r as Extract<T, { ok: true }>
}

describe('garminBikeWorkout', () => {
  it('sends power in watts from the FTP, with room either side, and intervals as a repeat', () => {
    const w = ok(
      garminBikeWorkout(
        bike([
          { kind: 'ramp', role: 'warmup', durationS: 600, from: { unit: 'ftp', value: 0.5 }, to: { unit: 'ftp', value: 0.75 } },
          { kind: 'intervals', repeat: 3, on: { durationS: 600, power: { unit: 'ftp', value: 0.9 }, cadence: { rpm: 90 } }, off: { durationS: 300, power: { unit: 'ftp', value: 0.55 } } },
          { kind: 'steady', durationS: 300, power: { unit: 'watts', value: 150, low: 140, high: 160 }, label: 'Spin' },
          { kind: 'freeride', durationS: 120 },
        ]),
        250,
      ),
    ).workout
    expect(w).toMatchObject({ workoutName: 'Sweet spot 3x10', sport: 'CYCLING', workoutProvider: 'CrankHog', poolLength: null })
    const steps = w.segments[0]!.steps
    // the 10-minute warm-up ramp is four steady steps climbing through it
    const warm = steps.slice(0, 4) as GarminWorkoutStep[]
    expect(warm.map((s) => s.intensity)).toEqual(['WARMUP', 'WARMUP', 'WARMUP', 'WARMUP'])
    expect(warm.map((s) => s.durationValue)).toEqual([150, 150, 150, 150])
    expect(warm[0]!.targetValueLow).toBeLessThan(warm[3]!.targetValueLow!)
    const rep = steps[4] as GarminRepeatStep
    expect(rep).toMatchObject({ type: 'WorkoutRepeatStep', repeatValue: 3, repeatType: 'REPEAT_UNTIL_STEPS_CMPLT' })
    // 90 % of 250 W is 225 W, 3 % either side
    expect(rep.steps[0]).toMatchObject({ intensity: 'INTERVAL', durationType: 'TIME', durationValue: 600, targetType: 'POWER', targetValueLow: 218, targetValueHigh: 232, targetValueType: null, secondaryTargetType: 'CADENCE', secondaryTargetValueLow: 90, secondaryTargetValueHigh: 90 })
    expect(rep.steps[1]).toMatchObject({ intensity: 'RECOVERY', targetValueLow: 133, targetValueHigh: 143 })
    // its own range stands
    expect(steps[5]).toMatchObject({ targetValueLow: 140, targetValueHigh: 160, description: 'Spin' })
    expect(steps[6]).toMatchObject({ targetType: 'OPEN', description: 'Free ride' })
    // steps numbered in order, a repeat before its steps
    expect(steps.map((s) => s.stepOrder)).toEqual([1, 2, 3, 4, 5, 8, 9])
    expect(rep.steps.map((s) => s.stepOrder)).toEqual([6, 7])
  })

  it('needs an FTP, and refuses more steps than Garmin takes', () => {
    expect(garminBikeWorkout(bike([{ kind: 'steady', durationS: 60, power: { unit: 'ftp', value: 0.5 } }]), 0)).toMatchObject({ ok: false })
    const many = Array.from({ length: GARMIN_MAX_STEPS + 1 }, () => ({ kind: 'steady' as const, durationS: 30, power: { unit: 'ftp' as const, value: 0.5 } }))
    expect(garminBikeWorkout(bike(many), 250)).toEqual({ ok: false, problem: `It has ${GARMIN_MAX_STEPS + 1} steps, and Garmin takes at most ${GARMIN_MAX_STEPS}.` })
  })
})

describe('garminSessionWorkout', () => {
  const thresholds = { runPaceSPerKm: 270, swimCssSPer100m: 100, lthr: 170 }

  it('sends a run’s steps with pace as speed and heart rate from the threshold', () => {
    const p = parseSession('run.txt', ['Warmup', '- 10m Z2 HR', '', 'Main set 4x', '- 1km 4:10/km Pace', '- 2m rest', '', 'Cooldown', '- 10m 75-85% LTHR'].join('\n'))
    const w = ok(garminSessionWorkout({ sport: 'run', name: 'Kilometre repeats', sections: p.sections, thresholds })).workout
    expect(w.sport).toBe('RUNNING')
    const [warm, rep, cool] = w.segments[0]!.steps as [GarminWorkoutStep, GarminRepeatStep, GarminWorkoutStep]
    expect(warm).toMatchObject({ intensity: 'WARMUP', durationType: 'TIME', durationValue: 600, targetType: 'HEART_RATE', targetValue: 2 })
    expect(rep).toMatchObject({ repeatValue: 4 })
    // 4:10 a km is 4.0 m/s
    expect(rep.steps[0]).toMatchObject({ intensity: 'INTERVAL', durationType: 'DISTANCE', durationValue: 1000, durationValueType: 'METER', targetType: 'PACE', targetValueLow: 4, targetValueHigh: 4 })
    expect(rep.steps[1]).toMatchObject({ intensity: 'RECOVERY', durationValue: 120 })
    expect(cool).toMatchObject({ intensity: 'COOLDOWN', targetType: 'HEART_RATE', targetValueLow: 128, targetValueHigh: 145 })
  })

  it('sends a swim in its pool’s unit, rests as fixed rests and strokes from the words', () => {
    const p = parseSession('swim.txt', ['Main set 4x', '- 100y kick', '- 20s rest', '', '- 200y back'].join('\n'))
    const w = ok(garminSessionWorkout({ sport: 'swim', name: 'Kick set', sections: p.sections, pool: '25y', thresholds })).workout
    expect(w).toMatchObject({ sport: 'LAP_SWIMMING', poolLength: 25, poolLengthUnit: 'YARD' })
    const [rep, back] = w.segments[0]!.steps as [GarminRepeatStep, GarminWorkoutStep]
    expect(rep).toMatchObject({ repeatValue: 4, skipLastRestStep: true })
    expect(rep.steps[0]).toMatchObject({ durationType: 'DISTANCE', durationValue: 100, durationValueType: 'YARD', targetType: null, strokeType: 'FREESTYLE', drillType: 'KICK' })
    expect(rep.steps[1]).toMatchObject({ durationType: 'FIXED_REST', durationValue: 20 })
    expect(back).toMatchObject({ strokeType: 'BACKSTROKE', durationValue: 200 })
  })

  it('writes a swim’s lengths in the pool’s unit, in whole lengths, whatever the step was written in', () => {
    const p = parseSession('swim.txt', ['- 100mtr', '- 200y'].join('\n'))
    const yards = ok(garminSessionWorkout({ sport: 'swim', name: 'Mixed', sections: p.sections, pool: '25y', thresholds })).workout
    expect(yards.segments[0]!.steps.map((st) => [(st as GarminWorkoutStep).durationValue, (st as GarminWorkoutStep).durationValueType])).toEqual([
      [100, 'YARD'],
      [200, 'YARD'],
    ])
    const metres = ok(garminSessionWorkout({ sport: 'swim', name: 'Mixed', sections: p.sections, pool: '50m', thresholds })).workout
    expect(metres.segments[0]!.steps.map((st) => (st as GarminWorkoutStep).durationValue)).toEqual([100, 200])
  })

  it('has nothing to send for a session without steps', () => {
    expect(garminSessionWorkout({ sport: 'run', name: 'Easy run', sections: [], thresholds })).toEqual({ ok: false, problem: 'It has no steps to send.' })
  })
})

describe('strength, bare sessions and multisport days', () => {
  const thresholds = { runPaceSPerKm: 270, swimCssSPer100m: 100, lthr: 170 }

  it('sends a gym session’s steps as a strength workout, each with its words and no target', () => {
    const p = parseSession('gym.txt', ['Circuit 3x', '- 45s Squats', '- 45s Push-ups', '- 30s rest'].join('\n'))
    const w = ok(garminSessionWorkout({ sport: 'other', name: 'Strength: legs and core', sections: p.sections, thresholds })).workout
    expect(w.sport).toBe('STRENGTH_TRAINING')
    const rep = w.segments[0]!.steps[0] as GarminRepeatStep
    expect(rep.repeatValue).toBe(3)
    expect(rep.steps[0]).toMatchObject({ durationType: 'TIME', durationValue: 45, targetType: 'OPEN', description: expect.stringContaining('Squats') })
    expect(rep.steps[2]).toMatchObject({ intensity: 'RECOVERY', durationValue: 30 })
  })

  it('names the kind of session from its name', () => {
    expect(otherSport('Morning yoga')).toBe('YOGA')
    expect(otherSport('Pilates')).toBe('PILATES')
    expect(otherSport('Gym: upper body')).toBe('STRENGTH_TRAINING')
    expect(otherSport('Core')).toBe('STRENGTH_TRAINING')
    expect(otherSport('Squash')).toBe('CARDIO_TRAINING')
  })

  it('sends a run with no steps as one step of its length at the effort’s heart-rate zone', () => {
    const w = ok(garminSessionWorkout({ sport: 'run', name: 'Brick run', sections: [], thresholds, durationS: 1200, effort: 'moderate' })).workout
    expect(w.segments[0]!.steps).toEqual([expect.objectContaining({ stepOrder: 1, durationType: 'TIME', durationValue: 1200, targetType: 'HEART_RATE', targetValue: 3, description: 'Moderate' })])
    // a swim still needs its steps
    expect(garminSessionWorkout({ sport: 'swim', name: 'Swim', sections: [], thresholds, durationS: 1800 }).ok).toBe(false)
  })

  it('puts a day’s sessions together as one multisport workout, numbered on and with transitions', () => {
    const swim = ok(garminSessionWorkout({ sport: 'swim', name: 'Swim', sections: parseSession('s.txt', '- 400m').sections, pool: '25m', thresholds })).workout
    const ride = ok(garminBikeWorkout(bike([{ kind: 'steady', durationS: 3600, power: { unit: 'ftp', value: 0.7 } }]), 250)).workout
    const run = ok(garminSessionWorkout({ sport: 'run', name: 'Run off the bike', sections: [], thresholds, durationS: 1200 })).workout
    const w = ok(garminMultisport('Swim + Bike + Run', [swim, ride, run])).workout
    expect(w).toMatchObject({ sport: 'MULTI_SPORT', isSessionTransitionEnabled: true, poolLength: 25, poolLengthUnit: 'METER' })
    expect(w.segments.map((s) => [s.segmentOrder, s.sport])).toEqual([
      [1, 'LAP_SWIMMING'],
      [2, 'CYCLING'],
      [3, 'RUNNING'],
    ])
    expect(w.segments.flatMap((s) => s.steps.map((st) => st.stepOrder))).toEqual([1, 2, 3])
    // the parts themselves are left as they were
    expect(swim.segments[0]!.steps[0]!.stepOrder).toBe(1)
    expect(garminMultisport('One', [ride]).ok).toBe(false)
  })
})
