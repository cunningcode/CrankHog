import { expect, it } from 'vitest'
import { assumedLengthS } from '../multisport/length'
import { activityDiscipline, entryDiscipline } from './discipline'

it('takes strength out of other: by its kind, its sport or its name', () => {
  expect(entryDiscipline({ name: 'Sweet spot' })).toBe('ride')
  expect(entryDiscipline({ name: 'Lift A', sport: 'other' })).toBe('strength')
  expect(entryDiscipline({ name: 'Monday', sport: 'other', session: { kind: 'strength' } })).toBe('strength')
  expect(entryDiscipline({ name: 'Core flow', sport: 'other', session: { kind: 'yoga' } })).toBe('other')
  expect(entryDiscipline({ name: 'Squash', sport: 'other' })).toBe('other')
  expect(activityDiscipline({ sport: 'training', subSport: 'strength_training' })).toBe('strength')
  expect(activityDiscipline({ sport: 'running', name: 'Gym loop' })).toBe('run')
  expect(activityDiscipline({ sport: 'other', name: 'Gym' })).toBe('strength')
})

it('guesses the length of a swim planned in metres, never of a session with nothing to go by', () => {
  expect(assumedLengthS({ name: 'Easy swim', sport: 'swim', session: { distanceM: 1500 } })).toBe(1800)
  expect(assumedLengthS({ name: 'Swim', sport: 'swim', session: {} })).toBeNull()
  expect(assumedLengthS({ name: 'Swim', sport: 'swim', session: { text: '- 400m easy\n- 1:00 rest' } })).toBeGreaterThan(400)
  expect(assumedLengthS({ name: 'Gym', sport: 'other', session: {} })).toBeNull()
})
