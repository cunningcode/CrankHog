import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { coversThisWeek, earnedByWeek, earnedThisWeek, weekStart, type WeekRow } from './weeks'

// local dates, so the tests read the same on any clock
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const earn = (dated: number, amount: number, written = dated + 3_600_000): WeekRow => ({ earned: true, amount, dated, at: written })

describe('Hogbucks by the week', () => {
  // Sunday 13 December 2026, noon
  const NOW = at(2026, 12, 13)

  it('starts a week on Monday at midnight', () => {
    expect(weekStart(NOW)).toBe(new Date(2026, 11, 7).getTime())
    expect(weekStart(at(2026, 12, 7, 0))).toBe(new Date(2026, 11, 7).getTime())
    expect(weekStart(at(2026, 12, 6, 23))).toBe(new Date(2026, 10, 30).getTime())
  })

  it('counts what was earned this week, takebacks too, and nothing else', () => {
    const rows: WeekRow[] = [
      earn(at(2026, 12, 12), 120),
      earn(at(2026, 12, 8), 90),
      // a deleted workout of this week takes its Hogbucks back
      { earned: true, amount: -30, dated: at(2026, 12, 9), at: NOW },
      // last Sunday's ride, paid on Monday, is last week's
      earn(at(2026, 12, 6), 200, at(2026, 12, 7, 9)),
      // a tip or a dare isn't earned
      { earned: false, amount: 500, dated: null, at: NOW },
    ]
    expect(earnedThisWeek(rows, NOW)).toBe(180)
  })

  it('lays the last weeks out oldest first, Monday by Monday', () => {
    const weeks = earnedByWeek([earn(at(2026, 12, 12), 120), earn(at(2026, 11, 30), 60)], NOW, 3)
    expect(weeks.map((w) => w.at)).toEqual([new Date(2026, 10, 23).getTime(), new Date(2026, 10, 30).getTime(), new Date(2026, 11, 7).getTime()])
    expect(weeks.map((w) => w.n)).toEqual([0, 60, 120])
  })

  it('keeps every week on its Monday across a change of the clocks', () => {
    // eight weeks back from mid-December reach past the end of summer time, where a week isn't 7 × 24 hours
    const weeks = earnedByWeek([earn(at(2026, 10, 21), 75)], NOW, 8)
    for (const w of weeks) expect(new Date(w.at).getHours()).toBe(0)
    expect(weeks.find((w) => w.at === weekStart(at(2026, 10, 21)))?.n).toBe(75)
  })

  it('keeps Monday at midnight where the clocks change at midnight', () => {
    // Chile goes from Saturday 24:00 to Sunday 01:00 on 6 September 2026, so that Sunday has no midnight; every day of
    // the week before it, that Sunday too, starts the week on Monday 31 August at 00:00. A clock of its own, so a node
    // of its own: the zone is the process's.
    const file = fileURLToPath(new URL('./weeks.ts', import.meta.url))
    const code = `import { weekStart } from ${JSON.stringify(file)}
const out = []
for (let d = 31; d <= 37; d++) { const w = new Date(weekStart(new Date(2026, 7, d, 12).getTime())); out.push([w.getMonth() + 1, w.getDate(), w.getHours()]) }
console.log(JSON.stringify(out))`
    const run = spawnSync(process.execPath, ['--input-type=module', '--no-warnings', '-e', code], { env: { ...process.env, TZ: 'America/Santiago' }, encoding: 'utf8' })
    expect(run.stderr).toBe('')
    expect(JSON.parse(run.stdout)).toEqual(Array.from({ length: 7 }, () => [8, 31, 0]))
  })

  it('knows when the pages loaded hold the whole week', () => {
    const rows = [earn(at(2026, 12, 12), 120), earn(at(2026, 12, 8), 90)]
    // every page loaded
    expect(coversThisWeek(rows, false, NOW)).toBe(true)
    // more pages, and the oldest loaded is still this week's: there may be more of it
    expect(coversThisWeek(rows, true, NOW)).toBe(false)
    // more pages, but the oldest loaded was written last week
    expect(coversThisWeek([...rows, earn(at(2026, 12, 5), 40)], true, NOW)).toBe(true)
    expect(coversThisWeek([], true, NOW)).toBe(false)
  })
})
