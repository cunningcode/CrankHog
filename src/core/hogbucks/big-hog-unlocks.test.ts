import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_UNLOCKS, hogDayDouble, hogDayNow, nextHogDay, nextUnlock, readUnlocks, statueUnlocked, unlockState, weekendDays, type BigHogUnlock } from './big-hog-unlocks'
import { BIG_HOG_STAGES } from './big-hog'

const migration = readFileSync(new URL('../../../supabase/migrations/20261223055000_hogbucks_bighog.sql', import.meta.url), 'utf8')

const DAY = 86_400_000
const reached = (id: string, weekend: string | null = null): BigHogUnlock => ({ ...DEFAULT_UNLOCKS.find((u) => u.id === id)!, reachedAt: Date.UTC(2026, 11, 14), weekend })

describe('the Big Hog unlocks', () => {
  it('seeds the same sizes as the migration, at the Big Hog stages', () => {
    const seeded = [...migration.matchAll(/\('([a-z0-9-]+)', '(statue|hogday)', (\d+)\)/g)].map((m) => [m[1], m[2], Number(m[3])])
    expect(seeded).toEqual(DEFAULT_UNLOCKS.map((u) => [u.id, u.kind, u.atTotal]))
    for (const u of DEFAULT_UNLOCKS) expect(BIG_HOG_STAGES.some((s) => s.from === u.atTotal)).toBe(true)
  })

  it('stands the statue only once the database says so', () => {
    expect(statueUnlocked(DEFAULT_UNLOCKS)).toBe(false)
    expect(statueUnlocked([reached('statue')])).toBe(true)
  })

  it('knows when a Hog Day weekend is on (UTC Saturday and Sunday)', () => {
    const u = [reached('statue'), reached('hogday-1', '2026-12-19')]
    const sat = Date.UTC(2026, 11, 19)
    expect(hogDayNow(u, sat - 1)).toBeNull()
    expect(hogDayNow(u, sat)).toEqual({ from: sat, to: sat + 2 * DAY })
    expect(hogDayNow(u, sat + 2 * DAY - 1)).not.toBeNull()
    expect(hogDayNow(u, sat + 2 * DAY)).toBeNull()
    expect(nextHogDay(u, sat - DAY)?.from).toBe(sat)
    expect(nextHogDay(u, sat + DAY)?.from).toBe(sat)
    expect(nextHogDay(u, sat + 2 * DAY)).toBeNull()
  })

  it('names the next size and how far off it is', () => {
    expect(nextUnlock(DEFAULT_UNLOCKS, 12_000)).toEqual({ unlock: DEFAULT_UNLOCKS[0], toGo: 38_000 })
    expect(nextUnlock([reached('statue'), ...DEFAULT_UNLOCKS.slice(1)], 60_000)?.unlock.id).toBe('hogday-1')
    expect(nextUnlock(DEFAULT_UNLOCKS.map((u) => ({ ...u, reachedAt: 1 })), 9e9)).toBeNull()
  })

  it('reads the database answer, and falls back to the defaults', () => {
    expect(readUnlocks(null)).toEqual(DEFAULT_UNLOCKS)
    const r = readUnlocks([
      { id: 'hogday-1', kind: 'hogday', at_total: '250000', reached_at: '2026-12-14T10:00:00+00:00', weekend: '2026-12-19' },
      { id: 'statue', kind: 'statue', at_total: 50000, reached_at: null, weekend: null },
      { id: 'junk', kind: 'confetti', at_total: 1 },
      'nope',
    ])
    expect(r.map((u) => u.id)).toEqual(['statue', 'hogday-1'])
    expect(r[1]).toEqual({ id: 'hogday-1', kind: 'hogday', atTotal: 250_000, reachedAt: Date.parse('2026-12-14T10:00:00Z'), weekend: '2026-12-19' })
  })

  it('says where each one stands', () => {
    const sat = Date.UTC(2026, 11, 19)
    expect(unlockState(DEFAULT_UNLOCKS[0]!, 12_000, sat)).toBe('At 50,000: 38,000 to go')
    expect(unlockState(reached('statue'), 60_000, sat)).toBe('Unlocked: it stands on every road')
    const h = reached('hogday-1', '2026-12-19')
    expect(unlockState(h, 300_000, sat - DAY)).toBe(`Unlocked: ${weekendDays('2026-12-19')}`)
    expect(unlockState(h, 300_000, sat + 3600_000)).toMatch(/^On now: side earnings pay double/)
    expect(unlockState(h, 300_000, sat + 3 * DAY)).toMatch(/^Had its weekend/)
    expect(weekendDays('2026-12-19')).toMatch(/19.*20.*\(UTC\)$/)
  })

  it('words a Hog Day double in the piggy bank', () => {
    expect(hogDayDouble({ hogday: true }, 'Hog of the week')).toBe('Hog Day double · Hog of the week')
    expect(hogDayDouble({ week: '2026-12-14' }, 'Hog of the week')).toBe('Hog of the week')
    expect(hogDayDouble(null, 'FTP jackpot')).toBe('FTP jackpot')
  })

  it('doubles only the three side earnings from training, by kind and ref, never the meter, in SQL', () => {
    // hog of the week and a race finish (`side`), the FTP jackpot (`ftp`): never a win, a tip, a dare's winnings or minutes
    expect(migration).toMatch(/\(p_kind = 'side' and \(p_ref like 'hogweek:%' or p_ref like 'race:%'\)\)\s+or \(p_kind = 'ftp' and p_ref like 'ftp:%'\)/)
    expect(migration).toMatch(/when \(new\.kind in \('side', 'ftp'\) and new\.amount > 0 and not new\.earned\s+and \(new\.ref like 'hogweek:%' or new\.ref like 'race:%' or new\.ref like 'ftp:%'\)\)/)
    expect(migration).not.toMatch(/'(win|tip|dare_won|earn)'/)
    expect(migration).toMatch(/values \(new\.user_id, new\.kind, new\.amount, false,/)
    // never redefines another migration's function
    const defined = [...migration.matchAll(/create or replace function public\.([a-z_0-9]+)/g)].map((m) => m[1])
    for (const f of defined) expect(f).toMatch(/^hogbucks_bighog_/)
  })
})
