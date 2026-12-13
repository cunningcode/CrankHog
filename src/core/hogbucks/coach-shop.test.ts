import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { violatesGuardrails } from '../persona/guardrails'
import { coachDress, COACH_OUTFITS, COACH_RIDES, HYPE_PACE, isSkipKind, NO_COACH_CHOICE, readCoachChoice, skipKind, skipWords, withCoachItem, BRIBE_TAKEN, bribeLine, type SkipKind } from './coach-shop'
import { pickRoast, roastText, ROASTS } from './roasts'
import { shopItem } from './shop'

const NOW = Date.UTC(2026, 11, 13)
const migration = readFileSync(new URL('../../../supabase/migrations/20261223060000_hogbucks_shop_coach.sql', import.meta.url), 'utf8')

describe('the coach shelf', () => {
  it('sells every outfit and ride, kept for good, and the use items one at a time', () => {
    for (const id of [...Object.keys(COACH_OUTFITS), ...Object.keys(COACH_RIDES)]) expect(shopItem(id), id).toMatchObject({ shelf: 'coach', kind: 'keep' })
    for (const id of ['coach-bribe', 'coach-hype', 'coach-roast']) expect(shopItem(id), id).toMatchObject({ shelf: 'coach', kind: 'use' })
  })

  it('keeps one outfit and one ride on the coach, reading only what it knows', () => {
    expect(readCoachChoice(null)).toBe(NO_COACH_CHOICE)
    expect(readCoachChoice({ outfit: 'coach-toga', ride: 'kit-googly' })).toEqual({ outfit: 'coach-toga', ride: null })
    expect(readCoachChoice({ outfit: 'constructor' })).toBe(NO_COACH_CHOICE)
    let c = withCoachItem(NO_COACH_CHOICE, 'coach-santa', true)
    c = withCoachItem(c, 'coach-segway', true)
    c = withCoachItem(c, 'coach-toga', true)
    expect(c).toEqual({ outfit: 'coach-toga', ride: 'coach-segway' })
    expect(withCoachItem(c, 'coach-santa', false)).toEqual(c)
    expect(withCoachItem(c, 'coach-toga', false)).toEqual({ outfit: null, ride: 'coach-segway' })
    expect(withCoachItem(c, 'road-snow', true)).toBe(c)
  })

  it('dresses the coach only in what the rider owns', () => {
    const c = { outfit: 'coach-santa', ride: 'coach-golfcart' }
    expect(coachDress(c, [], NOW)).toEqual({ outfit: null, ride: null })
    expect(coachDress(c, [{ item: 'coach-santa', uses: 0, until: null }], NOW)).toEqual({ outfit: 'santa', ride: null })
    expect(coachDress(c, [{ item: 'coach-santa', uses: 0, until: null }, { item: 'coach-golfcart', uses: 0, until: null }], NOW)).toEqual({ outfit: 'santa', ride: 'golfcart' })
  })
})

describe('the bribe', () => {
  it('names what was skipped in the app’s own words, the ones the database takes', () => {
    const fn = /hogbucks_bribe\(p_what text[\s\S]*?p_what not in \(([^)]*)\)/.exec(migration)
    const theirs = [...fn![1]!.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort()
    const ours: SkipKind[] = ['intervals', 'endurance', 'recovery', 'long-ride', 'ftp-test', 'ride', 'run', 'swim', 'strength', 'workout']
    expect(theirs).toEqual([...ours].sort())
    for (const k of ours) expect(isSkipKind(k)).toBe(true)
    expect(isSkipKind('Tempo with Dana')).toBe(false)
  })

  it('works out what kind of workout a session is, never sending its name', () => {
    expect(skipKind({ sport: 'run', name: 'Hill reps' })).toBe('run')
    expect(skipKind({ sport: 'swim', name: 'CSS' })).toBe('swim')
    expect(skipKind({ sport: 'other', name: 'Gym: weights' })).toBe('strength')
    expect(skipKind({ sport: 'other', name: 'Squash' })).toBe('workout')
    expect(skipKind({ sport: 'ride', name: 'Ramp test' })).toBe('ftp-test')
    expect(skipKind({ sport: 'ride', name: '5x5 VO2' })).toBe('intervals')
    expect(skipKind({ sport: 'ride', name: 'Sweet spot 3x15' })).toBe('intervals')
    expect(skipKind({ sport: 'ride', name: 'Easy spin' })).toBe('recovery')
    expect(skipKind({ sport: 'ride', name: 'Sunday', durationS: 4 * 3600 })).toBe('long-ride')
    expect(skipKind({ sport: 'ride', name: 'Endurance' })).toBe('endurance')
    expect(skipKind({ sport: 'ride', name: 'Whatever' })).toBe('ride')
    // a word with "test" in it is no test; a max effort is intervals
    expect(skipKind({ sport: 'ride', name: 'Contest prep' })).not.toBe('ftp-test')
    expect(skipKind({ sport: 'ride', name: 'Max 5 min' })).toBe('intervals')
    expect(skipKind({ sport: 'ride', name: '3x10 at tempo' })).toBe('intervals')
  })

  it('tells the crew in the coach’s voice, within the one guardrail', () => {
    expect(bribeLine('Ray', 'intervals')).toBe('Ray paid me to skip intervals.')
    expect(skipWords('workout')).toBe('today’s workout')
    for (const l of BRIBE_TAKEN) expect(violatesGuardrails(l), l).toBeNull()
  })
})

describe('the hype man', () => {
  it('halves the coach’s gaps between lines', () => {
    expect(HYPE_PACE).toBe(0.5)
  })
})

describe('the roast', () => {
  it('has plenty of canned lines, each naming who paid, none crossing the one guardrail', () => {
    expect(ROASTS.length).toBeGreaterThanOrEqual(20)
    expect(ROASTS.length).toBeLessThanOrEqual(1000)
    for (const [i, line] of ROASTS.entries()) {
      expect(line, String(i)).toContain('{from}')
      expect(violatesGuardrails(line.replaceAll('{from}', 'Dana')), line).toBeNull()
      expect(line).not.toMatch(/!/)
    }
  })

  it('fills in the payer, and says nothing for a line this build doesn’t have', () => {
    expect(roastText(1, 'Dana')).toBe('Message from Dana: they have seen faster things than you. Glaciers, mostly.')
    expect(roastText(1, '  ')).toContain('A friend')
    expect(roastText(ROASTS.length, 'Dana')).toBeNull()
    expect(roastText(-1, 'Dana')).toBeNull()
    expect(roastText(1.5, 'Dana')).toBeNull()
  })

  it('picks a line in range', () => {
    expect(pickRoast(0)).toBe(0)
    expect(pickRoast(0.9999)).toBe(ROASTS.length - 1)
    expect(pickRoast(1)).toBe(ROASTS.length - 1)
  })
})
