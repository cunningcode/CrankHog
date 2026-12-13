import { describe, expect, it } from 'vitest'
import { EXERCISES, exercisesFor, matchExercise } from './exercises'

describe('exercises', () => {
  it('finds an exercise by its label or another name, without minding case, hyphens or apostrophes', () => {
    expect(matchExercise('Back squat', 'gym')?.exercise).toMatchObject({ category: 'SQUAT', name: 'BARBELL_BACK_SQUAT' })
    expect(matchExercise('back squat', 'gym')?.exercise.label).toBe('Back squat')
    expect(matchExercise('RDL', 'gym')?.exercise.label).toBe('Romanian deadlift')
    expect(matchExercise('push up', 'gym')?.exercise.label).toBe('Push-up')
    expect(matchExercise('Farmer’s carry', 'gym')?.exercise.label).toBe("Farmer's carry")
    expect(matchExercise('farmers carry', 'gym')?.exercise.label).toBe("Farmer's carry")
    expect(matchExercise('Downward-facing dog', 'mat')?.exercise).toMatchObject({ category: 'POSE', name: 'DOWNWARD_FACING_DOG' })
  })

  it('takes the longest name that starts the words, and keeps the rest as words', () => {
    expect(matchExercise('Single-leg Romanian deadlift', 'gym')?.exercise.label).toBe('Single-leg Romanian deadlift')
    expect(matchExercise('Romanian deadlift slow on the way down', 'gym')).toEqual({ exercise: expect.objectContaining({ label: 'Romanian deadlift' }), rest: 'slow on the way down' })
    // a whole word only: "Planks" isn't "Plank" with an "s" of words after it
    expect(matchExercise('Plankster', 'gym')).toBeNull()
  })

  it('keeps Garmin’s two lists apart: a yoga pose is no strength exercise, nor the other way round', () => {
    expect(matchExercise('Downward dog', 'gym')).toBeNull()
    expect(matchExercise('Back squat', 'mat')).toBeNull()
    expect(matchExercise('Plank', 'mat')?.exercise.label).toBe('Plank pose')
    expect(matchExercise('', 'gym')).toBeNull()
    expect(matchExercise(undefined, 'gym')).toBeNull()
  })

  it('has one exercise per label, and no name meaning two exercises in one list', () => {
    const labels = EXERCISES.map((e) => e.label)
    expect(new Set(labels).size).toBe(labels.length)
    for (const family of ['gym', 'mat'] as const) {
      const names = EXERCISES.filter((e) => e.family === family).flatMap((e) => [e.label, ...(e.aliases ?? [])].map((n) => n.toLowerCase().replace(/[’'`]/g, '').replace(/[-_]+/g, ' ')))
      expect(new Set(names).size).toBe(names.length)
    }
  })

  it('offers each kind its own exercises first', () => {
    expect(exercisesFor('yoga')[0]!.group).toBe('Poses')
    expect(exercisesFor('pilates')[0]!.group).toBe('Pilates')
    expect(exercisesFor('cardio')[0]!.group).toBe('Cardio')
    expect(exercisesFor('strength').every((e) => e.family === 'gym')).toBe(true)
    expect(exercisesFor('yoga').every((e) => e.family === 'mat')).toBe(true)
  })
})
