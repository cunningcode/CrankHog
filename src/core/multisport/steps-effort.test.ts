import { describe, expect, it } from 'vitest'
import { stepsEffort } from './estimate'
import { parseSession } from './parse'

const effort = (sport: 'run' | 'swim' | 'other', text: string, t = {}) => stepsEffort(sport, parseSession('x', `sport: ${sport}\n\n${text}`).sections, t)

describe('stepsEffort', () => {
  it('reads an easy long run as easy', () => {
    expect(effort('run', '- 12mi Z2 HR easy')).toBe('easy')
  })
  it('reads intervals as hard, by pace against threshold or by zone', () => {
    const miles = 'Warm-up\n- 15m Z2 HR easy\n\nMain set 3x\n- 1mi 7:20/mi Pace\n- 2m rest easy jog'
    expect(effort('run', miles, { runPaceSPerKm: 275 })).toBe('hard')
    // no threshold pace: it can't be told, so nothing is claimed
    expect(effort('run', miles)).toBeUndefined()
    expect(effort('run', '- 10m Z2 HR\n- 20m Z4 HR')).toBe('hard')
  })
  it('doesn’t call a few strides hard work', () => {
    expect(effort('run', '- 40m Z2 HR\n\nStrides 4x\n- 20s Z5 HR\n- 1m rest')).toBe('moderate')
  })
  it('claims nothing of other sports', () => {
    expect(effort('other', '- 10m push-ups')).toBeUndefined()
  })
})
