import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BETTING_WORDS } from './bets'
import { feedProblem } from './big-hog'
import { CREW_ITEMS, crewBuyProblem, duesProblem } from './crew-pot'
import { hypeProblem } from './hype'

// The iPhone build leaves bets out (App Review), so nothing it can show a rider may use a betting word: the hype
// train, the crew pot, the Big Hog and the crew's banner things are all on it. Every refusal those can reach, in the
// app's words and the database's, is checked here.

const migration = readFileSync(new URL('../../../supabase/migrations/20261223050000_hogbucks_bets.sql', import.meta.url), 'utf8')

/** A function's body in the migration. */
function body(name: string): string {
  const i = migration.indexOf(`create or replace function public.${name}(`)
  expect(i, name).toBeGreaterThanOrEqual(0)
  // to the first end of a body after it: plpgsql's `end $$;`, or a sql function's `$$;`
  const ends = [migration.indexOf('\nend $$;', i), migration.indexOf('\n$$;', i)].filter((x) => x > i)
  return migration.slice(i, Math.min(...ends))
}

/** The SQL string literals a refusal can come from: what's raised, and every literal of a wording function. */
const literals = (sql: string): string[] => [...sql.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]!.replace(/''/g, "'"))
const raised = (sql: string): string[] => [...sql.matchAll(/raise exception '((?:[^']|'')*)'/g)].map((m) => m[1]!.replace(/''/g, "'"))

describe('what the iPhone can show never uses a betting word', () => {
  it('in the app: the hype train, the crew pot, the Big Hog and the banner things', () => {
    const shown: string[] = []
    const w = { lengthS: 1800, pot: 0, wagerable: 400, balance: 1_000, owed: 0, earned: 5_000 }
    for (const [amount, over] of [
      [50, { lengthS: null }],
      [50, { earned: 300 }],
      [0, {}],
      [5_000, {}],
      [50, { pot: 990 }],
      [50, { owed: 12 }],
      [50, { balance: null }],
      [50, { balance: -5 }],
      [500, {}],
      [500, { balance: 200, wagerable: 200 }],
    ] as const)
      shown.push(hypeProblem(amount, { ...w, ...over }) ?? '')
    const d = { wagerable: 400, balance: 1_000, owed: 0, earned: 5_000 }
    for (const [amount, over] of [
      [0, {}],
      [2_000, {}],
      [50, { earned: 10 }],
      [50, { balance: -1 }],
      [50, { owed: 3 }],
      [500, {}],
      [500, { balance: 100, wagerable: 100 }],
    ] as const)
      shown.push(duesProblem(amount, { ...d, ...over }) ?? '')
    shown.push(feedProblem(0, 10, 0) ?? '', feedProblem(50, 10, 0) ?? '', feedProblem(5, 100, 4) ?? '')
    for (const item of CREW_ITEMS) shown.push(crewBuyProblem(item, 0, [], true) ?? '', crewBuyProblem(item, 99_999, [item.id], true) ?? '', crewBuyProblem(item, 99_999, [], false) ?? '')
    expect(shown.filter(Boolean).length).toBeGreaterThan(15)
    for (const t of shown) expect(t).not.toMatch(BETTING_WORDS)
  })

  it('in the database: a hype chip and dues are refused in their own words, never a bet’s', () => {
    // the hold words its refusal by what it holds
    expect(body('hogbucks_hold')).toMatch(/case when p_kind = 'dues' then 'dues' when p_ref like 'stake:hype:%' then 'hype' else 'bet' end/)
    expect(body('hogbucks_stake_problem')).toMatch(/if coalesce\(p_for, 'bet'\) <> 'bet' then\s+return public\.hogbucks_hold_words\(p_for, code, n\);/)
    const words = literals(body('hogbucks_hold_words')).filter((t) => t.length > 12)
    expect(words.length).toBeGreaterThan(6)
    for (const t of words) expect(t).not.toMatch(BETTING_WORDS)
    // and what the iPhone's own calls raise
    for (const fn of ['hogbucks_hype_chip', 'hogbucks_hype_settle', 'hogbucks_my_hype', 'hogbucks_big_hog_feed', 'hogbucks_big_hog', 'hogbucks_crew', 'hogbucks_crew_dues', 'hogbucks_crew_buy', 'hogbucks_race_finish']) {
      for (const t of raised(body(fn))) expect(t, fn).not.toMatch(BETTING_WORDS)
    }
  })

  it('catches a betting word', () => {
    for (const t of ['can’t go on a bet', 'Bets open once', 'You’ve got 40 you can stake.', 'at these odds', 'the bookie', 'recent winnings']) expect(t).toMatch(BETTING_WORDS)
    for (const t of ['Chip in 1 to 1,000.', 'The hype train opens once you’ve earned 1,000 Hogbucks training.', 'Your piggy bank is below zero. Earn it back first.']) expect(t).not.toMatch(BETTING_WORDS)
  })
})
