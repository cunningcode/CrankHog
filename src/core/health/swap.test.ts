import { describe, expect, it } from 'vitest'
import { refOf } from '../coach-actions/refs'
import { easierAction, isHard } from './swap'

describe('easierAction', () => {
  const vo2 = { id: 'e1', name: 'VO2 5x4', sport: 'ride' as const, intensity: 0.86, durationS: 3600 }

  it('swaps a hard ride for a short easy spin on an easy day, and steady endurance taking it steady', () => {
    expect(easierAction(vo2, 'rest')).toMatchObject({ type: 'replace', ref: refOf('c', 'e1'), sport: 'bike', name: 'Easy spin', steps: '- 45m 55%' })
    expect(easierAction(vo2, 'steady')).toMatchObject({ name: 'Steady endurance', steps: '- 10m 50-60%\n- 45m 65%\n- 5m 50%' })
  })

  it('makes a hard run easy by minutes and effort', () => {
    expect(easierAction({ id: 'r1', name: 'Hills', sport: 'run', effort: 'hard', durationS: 3000 }, 'rest')).toMatchObject({ sport: 'run', name: 'Easy run', steps: '', minutes: 40, effort: 'easy' })
  })

  it('leaves alone what isn’t hard', () => {
    expect(isHard({ id: 'x', name: 'Endurance', sport: 'ride', intensity: 0.65 })).toBe(false)
    expect(easierAction({ id: 'x', name: 'Endurance', sport: 'ride', intensity: 0.65 }, 'rest')).toBeNull()
    expect(easierAction({ id: 'y', name: 'Easy run', sport: 'run', effort: 'easy' }, 'rest')).toBeNull()
  })
})
