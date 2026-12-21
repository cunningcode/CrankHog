import { describe, expect, it } from 'vitest'
import { addDays } from '../workout/schedule'
import { loadWarnings, type LoadWatchInput } from './load-watch'

const TODAY = '2026-12-20'
const ago = (n: number) => addDays(TODAY, -n)
const H = 3600
/** Three runs a week for five weeks (2 h 15 in all, the longest an hour), and 300 of load a week. */
const steady = (): LoadWatchInput => ({
  today: TODAY,
  runs: [0, 1, 2, 3, 4].flatMap((w) => [{ day: ago(w * 7 + 1), movingS: H }, { day: ago(w * 7 + 3), movingS: 2700 }, { day: ago(w * 7 + 5), movingS: 1800 }]),
  plannedRuns: [],
  load: [0, 1, 2, 3, 4].flatMap((w) => [{ date: ago(w * 7 + 1), tss: 150 }, { date: ago(w * 7 + 4), tss: 150 }]),
})
const kinds = (i: LoadWatchInput) => loadWarnings(i).map((w) => w.kind)

describe('load warnings', () => {
  it('has nothing to say about a steady month', () => {
    expect(loadWarnings(steady())).toEqual([])
  })

  it('has nothing to compare with starting out, or back from a break', () => {
    expect(loadWarnings({ today: TODAY, runs: [], plannedRuns: [{ day: ago(-2), durationS: 2 * H, name: 'Long run' }], load: [] })).toEqual([])
    const back = steady()
    expect(kinds({ ...back, runs: [...back.runs.filter((r) => r.day > ago(7)), { day: ago(0), movingS: 3 * H }], load: back.load.filter((l) => l.date > ago(7)) })).toEqual([])
  })

  describe('a long run ahead', () => {
    const plan = (day: string, durationS: number) => ({ ...steady(), plannedRuns: [{ day, durationS, name: 'Long run' }] })

    it('warns when it’s well past the longest of the last 30 days', () => {
      expect(loadWarnings(plan(ago(-3), 5400))).toEqual([{ kind: 'long-run', text: 'Long run is 1 h 30, 50 % past your longest run of the last 30 days (1 h 00).' }])
    })

    it('lets the usual step up go, and looks no further than a week', () => {
      expect(kinds(plan(ago(-3), 4000))).toEqual([])
      expect(kinds(plan(ago(-7), 2 * H))).toEqual([])
      expect(kinds(plan(ago(-6), 2 * H))).toEqual(['long-run'])
    })
  })

  describe('a week of running', () => {
    it('warns when it’s well up on the four before, with the numbers', () => {
      const s = steady()
      expect(loadWarnings({ ...s, runs: [...s.runs, { day: TODAY, movingS: H }] })).toEqual([{ kind: 'run-volume', text: 'You’ve run 3 h 15 in the last 7 days, 44 % more than your last four weeks’ 2 h 15.' }])
    })

    it('counts the last seven days, today included, and nothing after', () => {
      const s = steady()
      expect(kinds({ ...s, runs: [...s.runs, { day: ago(6), movingS: H }] })).toEqual(['run-volume'])
      expect(kinds({ ...s, runs: [...s.runs, { day: ago(-1), movingS: H }] })).toEqual([])
    })
  })

  describe('load up while recovery falls', () => {
    const big = () => ({ ...steady(), load: [...steady().load, { date: TODAY, tss: 120 }] })
    const nights = (now: number, before: number) => Array.from({ length: 30 }, (_, k) => ({ day: ago(k), hrv: (k < 7 ? now : before) + (k % 2) * 4 }))

    it('needs both: a big week alone, or a poor one alone, says nothing', () => {
      expect(kinds({ ...big(), health: nights(60, 60) })).toEqual([])
      expect(kinds(big())).toEqual([])
      expect(kinds({ ...steady(), health: nights(48, 60) })).toEqual([])
    })

    it('goes by a week of HRV under the rider’s own normal', () => {
      expect(loadWarnings({ ...big(), health: nights(48, 60) })).toEqual([{ kind: 'load-recovery', text: 'Your load is up 40 % on the last four weeks while your HRV has been around 48 ms this week, under your usual 62.' }])
      // one bad night isn't a week
      expect(kinds({ ...big(), health: nights(60, 60).map((d) => (d.day === TODAY ? { ...d, hrv: 30 } : d)) })).toEqual([])
    })

    it('goes by red WHOOP mornings, three of the last seven', () => {
      const reds = (n: number) => Array.from({ length: n }, (_, k) => ({ day: ago(k), recovery: 20 }))
      expect(loadWarnings({ ...big(), health: reds(3) })[0]!.text).toMatch(/while WHOOP had you in the red on 3 of the last 7 mornings\.$/)
      expect(kinds({ ...big(), health: reds(2) })).toEqual([])
    })
  })
})
