import { describe, expect, it } from 'vitest'
import { parseSession } from '../multisport/parse'
import { GARMIN_MAX_STEPS, GARMIN_WORKOUT_VERSION, garminBikeWorkout, garminMultisport, garminSessionWorkout, otherGoesToGarmin, otherSport, type GarminRepeatStep, type GarminWorkoutStep } from './garmin-workout'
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

  // the report: a yard plan reached the watch as a 25 m pool, 200y as 175 m
  it('sends a swim written in yards, with no pool named, as a 25 yd pool, each step the distance it says', () => {
    const p = parseSession('Swim', ['Warm-up', '- 200y easy', '', 'Drills 4x', '- 50y kick with board', '- 20s rest', '', 'Main set 3x', '- 150y easy steady', '- 30s rest'].join('\n'))
    const r = ok(garminSessionWorkout({ sport: 'swim', name: 'Drills', sections: p.sections, pool: null, thresholds }))
    expect(r.workout).toMatchObject({ poolLength: 25, poolLengthUnit: 'YARD', segments: [{ poolLength: 25, poolLengthUnit: 'YARD' }] })
    const swum = r.workout.segments[0]!.steps.flatMap((s) => (s.type === 'WorkoutRepeatStep' ? s.steps : [s])).filter((s) => s.durationType === 'DISTANCE')
    expect(swum.map((s) => [s.durationValue, s.durationValueType])).toEqual([[200, 'YARD'], [50, 'YARD'], [150, 'YARD']])
    // it came out as metres before, so it goes again once
    expect(r.version).toBe(3)
  })

  it('leaves a swim that names its pool, or is in metres, as it was', () => {
    const yards = parseSession('Swim', '- 100y').sections
    const metres = parseSession('Swim', '- 100mtr').sections
    expect(ok(garminSessionWorkout({ sport: 'swim', name: 'A', sections: yards, pool: '50m', thresholds }))).toMatchObject({ version: 1, workout: { poolLength: 50, poolLengthUnit: 'METER' } })
    expect(ok(garminSessionWorkout({ sport: 'swim', name: 'B', sections: metres, thresholds }))).toMatchObject({ version: 1, workout: { poolLength: 25, poolLengthUnit: 'METER' } })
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

describe('strength, cardio, yoga and pilates by exercise', () => {
  const thresholds = { runPaceSPerKm: 270, swimCssSPer100m: 100, lthr: 170 }
  const session = (kind: string, lines: string[]) => parseSession('s.txt', ['sport: other', `kind: ${kind}`, '', ...lines].join('\n'))

  it('sends a strength session’s exercises from Garmin’s list, counting reps, with their weights and rests', () => {
    const p = session('strength', ['Warm-up', '- 3m Jumping jacks', '', 'Back squat 3x', '- 8 reps Back squat slow down @60kg', '- 90s rest', '', '- 12 reps Goblet squat @35lb', '- 45s Wall sit'])
    const made = garminSessionWorkout({ sport: 'other', name: 'Legs', sections: p.sections, thresholds, kind: p.header.kind })
    if (!made.ok) throw new Error(made.problem)
    expect(made.version).toBe(2)
    expect(made.workout.sport).toBe('STRENGTH_TRAINING')
    const [warm, sets, goblet, wall] = made.workout.segments[0]!.steps as [GarminWorkoutStep, GarminRepeatStep, GarminWorkoutStep, GarminWorkoutStep]
    expect(warm).toMatchObject({ intensity: 'WARMUP', durationType: 'TIME', durationValue: 180, exerciseCategory: 'CARDIO', exerciseName: 'JUMPING_JACKS', description: null })
    expect(sets.repeatValue).toBe(3)
    expect(sets.steps[0]).toMatchObject({ intensity: 'ACTIVE', durationType: 'REPS', durationValue: 8, exerciseCategory: 'SQUAT', exerciseName: 'BARBELL_BACK_SQUAT', description: 'slow down', weightValue: 60, weightDisplayUnit: 'KILOGRAM' })
    expect(sets.steps[1]).toMatchObject({ intensity: 'REST', durationType: 'TIME', durationValue: 90, exerciseName: null, weightValue: null })
    expect(goblet).toMatchObject({ durationType: 'REPS', durationValue: 12, exerciseName: 'GOBLET_SQUAT', weightValue: 15.88, weightDisplayUnit: 'POUND' })
    expect(wall).toMatchObject({ durationType: 'TIME', durationValue: 45, exerciseName: 'BODY_WEIGHT_WALL_SQUAT' })
  })

  it('leaves an exercise Garmin doesn’t list as words, and a weight off a cardio step', () => {
    const p = session('cardio', ['- 10 reps Sandbag shoulder toss @20kg', '- 40s Burpee 150-160bpm'])
    const made = garminSessionWorkout({ sport: 'other', name: 'Engine', sections: p.sections, thresholds, kind: 'cardio' })
    if (!made.ok) throw new Error(made.problem)
    expect(made.workout.sport).toBe('CARDIO_TRAINING')
    const [toss, burpee] = made.workout.segments[0]!.steps as GarminWorkoutStep[]
    expect(toss).toMatchObject({ durationType: 'REPS', exerciseName: null, description: 'Sandbag shoulder toss', weightValue: null })
    expect(burpee).toMatchObject({ exerciseName: 'BURPEE', targetType: 'HEART_RATE', targetValueLow: 150, targetValueHigh: 160 })
  })

  it('sends yoga poses held for a time, and a pilates move of reps to the lap button with its count in its words', () => {
    const yoga = session('yoga', ['- 1m Downward dog', '- 30s Warrior II'])
    const y = garminSessionWorkout({ sport: 'other', name: 'Flow', sections: yoga.sections, thresholds, kind: 'yoga' })
    if (!y.ok) throw new Error(y.problem)
    expect(y.workout.sport).toBe('YOGA')
    expect(y.workout.segments[0]!.steps[0]).toMatchObject({ durationType: 'TIME', durationValue: 60, exerciseCategory: 'POSE', exerciseName: 'DOWNWARD_FACING_DOG' })
    const pilates = session('pilates', ['- 8 reps Roll-up', '- 100s The hundred'])
    const pl = garminSessionWorkout({ sport: 'other', name: 'Mat', sections: pilates.sections, thresholds, kind: 'pilates' })
    if (!pl.ok) throw new Error(pl.problem)
    expect(pl.workout.sport).toBe('PILATES')
    expect(pl.workout.segments[0]!.steps[0]).toMatchObject({ durationType: 'OPEN', durationValue: null, description: '8 reps', exerciseCategory: 'CORE', exerciseName: 'ROLL_UP' })
  })

  it('sends a session from before kinds exactly as before, as the first version, so it isn’t sent again', () => {
    const p = parseSession('gym.txt', ['sport: other', '', 'Circuit 3x', '- 45s Squats', '- 30s rest'].join('\n'))
    const made = garminSessionWorkout({ sport: 'other', name: 'Strength: legs', sections: p.sections, thresholds })
    expect(made).toMatchObject({ ok: true, version: 1 })
    expect(GARMIN_WORKOUT_VERSION).toBe(3)
    const rep = (made.ok ? made.workout.segments[0]!.steps[0] : null) as GarminRepeatStep
    // no exercise matched, intervals as before
    expect(rep.steps[0]).toMatchObject({ intensity: 'INTERVAL', exerciseName: null, description: 'Squats' })
    // a run is the first version too
    const run = garminSessionWorkout({ sport: 'run', name: 'Run', sections: parseSession('r.txt', 'sport: run\n\n- 10m Z2 HR').sections, thresholds })
    expect(run).toMatchObject({ ok: true, version: 1 })
  })

  it('takes a kind it doesn’t know (synced from a newer build) as no kind', () => {
    const p = session('strength', ['- 10 reps Back squat'])
    const made = garminSessionWorkout({ sport: 'other', name: 'Squash', sections: p.sections, thresholds, kind: 'crossfit' as never })
    // no kind, but written by exercise: its sport from its name, and a sport it is
    expect(made).toMatchObject({ ok: true, version: 2, workout: { sport: 'CARDIO_TRAINING' } })
    expect(otherGoesToGarmin('Squash', [], 'crossfit' as never)).toBe(false)
  })

  it('lets another sport go with a kind or by exercise, or by a gym, yoga or pilates name, never a squash game', () => {
    expect(otherGoesToGarmin('Squash', [], null)).toBe(false)
    expect(otherGoesToGarmin('Squash', [], 'cardio')).toBe(true)
    expect(otherGoesToGarmin('Morning yoga', [], null)).toBe(true)
    expect(otherGoesToGarmin('Engine', session('strength', ['- 10 reps Burpee']).sections, null)).toBe(true)
  })
})
