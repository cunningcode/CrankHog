import { describe, expect, it } from 'vitest'
import { blocksFromPhases, deriveBlocks, groupWeeks, planWeeks, tidyBlocks } from './plan-blocks'
import { addDays } from './schedule'

const MON = '2027-01-04'
const hours = (...h: number[]) => h.map((x, i) => ({ start: addDays(MON, 7 * i), plannedS: x * 3600 }))
const week = (n: number) => addDays(MON, 7 * n)

describe('blocks from the phases a plan was written in', () => {
  it('closes a block with its recovery week and numbers the ones that repeat', () => {
    expect(blocksFromPhases('2027-01-06', ['base', 'base', 'base', 'recovery', 'base', 'base', 'recovery', 'build', 'build', 'taper'])).toEqual([
      { name: 'Base 1', start: week(0) },
      { name: 'Base 2', start: week(4) },
      { name: 'Build', start: week(7) },
      { name: 'Taper', start: week(9) },
    ])
  })
  it('gives a recovery week that opens the plan a block of its own', () => {
    expect(blocksFromPhases(MON, ['recovery', 'base']).map((b) => b.name)).toEqual(['Recovery', 'Base'])
  })
})

describe('blocks worked out from the weeks', () => {
  it('ends a block at each lighter week and finds the taper before a race', () => {
    expect(deriveBlocks(hours(6, 7, 8, 5, 8, 9, 10, 6, 10, 11, 12, 8, 5), true)).toEqual([
      { name: 'Block 1', start: week(0) },
      { name: 'Block 2', start: week(4) },
      { name: 'Block 3', start: week(8) },
      { name: 'Taper', start: week(11) },
    ])
  })
  it('has no taper without a race, and one block for a steady plan', () => {
    expect(deriveBlocks(hours(5, 5, 5, 5, 5), false)).toEqual([{ name: 'Block 1', start: week(0) }])
    expect(deriveBlocks([], true)).toEqual([])
  })
})

describe('tidying', () => {
  it('starts blocks on Mondays, in order, one a week, and drops the nameless', () => {
    expect(tidyBlocks([{ name: ' Build  one ', start: '2027-01-13' }, { name: 'Base', start: MON }, { name: ' ', start: week(3) }])).toEqual([
      { name: 'Base', start: MON },
      { name: 'Build one', start: week(1) },
    ])
  })
})

describe('the weeks', () => {
  const weeks = planWeeks('2027-01-06', '2027-01-20', {
    today: '2027-01-13',
    planned: [
      { date: '2027-01-05', durationS: 3600, done: true, discipline: 'ride' },
      { date: '2027-01-12', durationS: 1800, done: false, discipline: 'run' },
      { date: '2027-01-13', durationS: 2400, done: false, discipline: 'strength' },
      { date: '2027-01-14', durationS: null, done: false, discipline: 'swim' },
      { date: '2027-03-01', durationS: 9000, done: false, discipline: 'ride' },
    ],
    done: [{ date: '2027-01-05', movingS: 4000, discipline: 'ride' }],
  })
  it('sum each discipline, count what has no time, and keep what was missed out of what is ahead', () => {
    expect(weeks.map((w) => [w.start, w.plannedS, w.doneS, w.aheadS, w.untimed])).toEqual([
      [week(0), 3600, 4000, 0, 0],
      [week(1), 4200, 0, 2400, 1],
      [week(2), 0, 0, 0, 0],
    ])
    expect(weeks[1]!.ahead.strength).toBe(2400)
  })
  it('go under their blocks, the ones before the first block with it', () => {
    const g = groupWeeks(weeks, [{ name: 'Base', start: week(1) }, { name: 'Build', start: week(2) }, { name: 'Later', start: week(9) }])
    expect(g.map((b) => [b.name, b.firstWeek, b.weeks.length, b.plannedS])).toEqual([
      ['Base', 1, 2, 7800],
      ['Build', 3, 1, 0],
    ])
  })
})
