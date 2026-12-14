import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { alpha, hex } from '../pixel-road/color'
import { itemsFor, resolveLook } from '.'
import { BANNER, CROWN_ART, CROWN_WORDS, crownBanner, crownWords, fedOf, PET_FULL, PET_KINDS, petFull, petKindOf, petSize, readPetFed, toCrown, withPetFed } from './pet-growth'

const migration = readFileSync(new URL('../../../supabase/migrations/20261224100000_hogbucks_pet_growth.sql', import.meta.url), 'utf8')
const fn = (name: string): string => {
  const at = migration.indexOf(`function public.${name}(`)
  return migration.slice(at, migration.indexOf('end $$;', at))
}

describe('pets that grow with treats', () => {
  it('grow an even step a treat, from their size at none to four times it, full at 50', () => {
    expect(petSize(0)).toBe(1)
    expect(petSize(1)).toBeCloseTo(1.06)
    expect(petSize(25)).toBeCloseTo(2.5)
    expect(petSize(PET_FULL)).toBeCloseTo(4)
    // never past full, never under none
    expect(petSize(80)).toBeCloseTo(4)
    expect(petSize(-3)).toBe(1)
    expect(petFull(49)).toBe(false)
    expect(petFull(50)).toBe(true)
    expect(toCrown(32)).toBe(18)
  })

  it('read a count as a whole number from 0 to 50, and the piggy bank’s counts by pet', () => {
    expect([fedOf(12), fedOf('7'), fedOf(12.6), fedOf(99), fedOf(-1), fedOf('x'), fedOf(null), fedOf(Number.NaN)]).toEqual([12, 7, 13, 50, 0, 0, 0, 0])
    expect(readPetFed({ goose: 32, dog: 0, dragon: '50', robot: 3, ducks: 'lots' })).toEqual({ goose: 32, dragon: 50 })
    expect(readPetFed(null)).toEqual({})
    expect(readPetFed([1, 2])).toEqual({})
    expect(petKindOf('goose')).toBe('goose')
    expect(petKindOf('none')).toBeNull()
    expect(petKindOf('pet.goose')).toBeNull()
  })

  it('know every pet the wardrobe has, the same list the database checks', () => {
    const kinds = itemsFor('pet')
      .map((i) => i.look.kind)
      .filter((k) => k !== 'none')
    expect([...PET_KINDS].sort()).toEqual([...new Set(kinds)].sort())
    const sql = /p in \(([^)]*)\)/s.exec(fn('hogbucks_pet_ok'))![1]!
    expect([...sql.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort()).toEqual([...PET_KINDS].sort())
  })

  it('put the count on the look’s pet, and none on a look with no pet', () => {
    const goose = resolveLook({ pet: 'pet.goose' }, '#2456c9')
    expect(withPetFed(goose, 32).pet).toEqual({ ...goose.pet, fed: 32 })
    expect(withPetFed(goose, 0)).toBe(goose)
    const fed = withPetFed(goose, 32)
    expect(withPetFed(fed, 32)).toBe(fed)
    expect(withPetFed(fed, 0).pet).not.toHaveProperty('fed')
    const none = resolveLook({}, '#2456c9')
    expect(withPetFed(none, 12)).toBe(none)
  })

  it('give each pet one line for its banner, the same everywhere', () => {
    for (const k of PET_KINDS) {
      expect(CROWN_WORDS).toContain(crownWords(k))
      expect(crownWords(k)).toBe(crownWords(k))
    }
    // more than one line comes up across the pets (Ray's pick: rotate a few)
    expect(new Set(PET_KINDS.map(crownWords)).size).toBeGreaterThan(1)
  })

  it('draw the banner on a cream board edged in Night, and the crown in gold, never pink', () => {
    const r = crownBanner('Who’s a hungry boy?')
    expect(r.h).toBe(13)
    expect(r.w).toBeGreaterThan(60)
    const inks = new Set([...r.px].filter((p) => alpha(p) > 0).map((p) => p >>> 0))
    for (const c of [BANNER.fill, BANNER.edge, BANNER.tab]) expect(inks.has(hex(c) >>> 0)).toBe(true)
    // gold, stones and shade: nothing pinkish (red and blue both high over green)
    for (const c of Object.values(CROWN_ART.pal)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
      expect(r! > 180 && b! > 120 && g! < r! - 40).toBe(false)
    }
    expect(CROWN_ART.rows.every((r) => r.length === CROWN_ART.rows[0]!.length)).toBe(true)
  })
})

describe('the database’s treats', () => {
  it('refuses a full pet before anything is bought or spent', () => {
    const feed = fn('hogbucks_feed_pet')
    expect(feed.indexOf('Can\'\'t eat another bite')).toBeGreaterThan(0)
    expect(feed.indexOf('Can\'\'t eat another bite')).toBeLessThan(feed.indexOf('hogbucks_buy('))
    expect(feed.indexOf('Can\'\'t eat another bite')).toBeLessThan(feed.indexOf('set uses = uses - 1'))
    // the treat is taken here, never on another function's say-so, and a key used for anything else is refused
    expect(feed).not.toMatch(/hogbucks_use\(/)
    expect(feed).toMatch(/if used = 'feed:' \|\| p_pet then/)
    expect(feed.indexOf("'Not a treat.'", feed.indexOf('if used ='))).toBeGreaterThan(0)
    expect(feed).toMatch(/hogbucks_pet_ok\(p_pet\)/)
    expect(migration).toMatch(/check \(fed between 0 and 50\)/)
  })

  it('takes a diet off one size, never under 0, with nothing given back', () => {
    const diet = fn('hogbucks_diet_pet')
    expect(diet).toMatch(/greatest\(0, fed - 1\)/)
    expect(diet).not.toMatch(/hogbucks_ledger/)
  })

  it('sends the counts with the piggy bank, and checks a watcher’s toss as a send', () => {
    expect(fn('hogbucks_me')).toMatch(/'pet_fed'/)
    const toss = fn('hogbucks_toss_treat')
    for (const guard of ['watch_guest(p_rider)', 'watch_dares', 'riding_at', 'watch_treats', 'hogbucks_pet_ok(pet_kind)', '>= 50', 'Slow down a little.', 'owed', '% to go.'])
      expect(toss).toContain(guard)
    // the pet is the one on the rider's own avatar card, never the watcher's say
    expect(toss).toMatch(/pr\.avatar -> 'outfit' ->> 'pet'/)
    expect(toss.indexOf('>= 50')).toBeLessThan(toss.indexOf("insert into public.hogbucks_ledger"))
    // a retried tap is answered before the room is asked about, as hogbucks_send does, and only for a toss
    expect(toss.indexOf('hogbucks_tossed(me, done)')).toBeLessThan(toss.indexOf('watch_guest(p_rider)'))
    expect(fn('hogbucks_tossed')).toMatch(/'pet-treat'/)
    // and answers with the count the toss left, kept on its row, never the count now
    expect(fn('hogbucks_tossed')).toMatch(/p_done\.detail ->> 'fed'/)
    expect(fn('hogbucks_tossed')).not.toMatch(/hogbucks_pet_count/)
    expect(toss).toMatch(/'fed', n, 'amount', cost/)
  })
})
