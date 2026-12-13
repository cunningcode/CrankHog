import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOARD_BADGE_SIZE, BOARD_BADGES, PIGGY_BANK, type PixelRows } from './board-art'
import { ARSONIST_BURN, ARSONIST_TITLE, boardShown, boardValue, dumbestBuy, hogBoard, readHogBoards, readHogSocialCard, readHogYear, topZone, yearHasHogbucks, type HogYear } from './social'

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const C = '00000000-0000-0000-0000-00000000000c'
const migration = readFileSync(new URL('../../../supabase/migrations/20261223090000_hogbucks_social.sql', import.meta.url), 'utf8')

describe('the Hogbucks boards', () => {
  const boards = readHogBoards({
    period: 'year',
    riders: [
      { user_id: A, meter: 480, boars: null, bolts: 5, burned: 10001, given: 0 },
      { user_id: B, meter: '180', boars: null, bolts: 0, burned: 0, given: 130 },
      { user_id: C, meter: 480, boars: null, bolts: 2, burned: 0, given: 0 },
      { user_id: 'nope', meter: 9e9 },
      null,
    ],
  })

  it('reads the database’s answer, leaving out what it can’t read', () => {
    expect(boards.period).toBe('year')
    expect(boards.riders.map((r) => r.userId)).toEqual([A, B, C])
    expect(boards.riders[1]).toEqual({ userId: B, meter: 180, boars: null, bolts: 0, burned: 0, given: 130 })
    expect(readHogBoards(null)).toEqual({ period: 'all', riders: [] })
    expect(readHogBoards({ period: 'forever', riders: 'x' })).toEqual({ period: 'all', riders: [] })
  })

  it('ranks best first, ties sharing a place, nothing to show unranked at the foot', () => {
    expect(hogBoard(boards, 'meter')).toEqual([
      { userId: A, value: 480, rank: 1 },
      { userId: C, value: 480, rank: 1 },
      { userId: B, value: 180, rank: 3 },
    ])
    expect(hogBoard(boards, 'given').map((r) => [r.userId, r.rank])).toEqual([
      [B, 1],
      [A, 0],
      [C, 0],
    ])
    // ties by name when the page knows them
    const names: Record<string, string> = { [A]: 'Zed', [C]: 'Amy' }
    expect(hogBoard(boards, 'meter', (u) => names[u] ?? '').map((r) => r.userId)).toEqual([C, A, B])
  })

  it('shows boars and bolts only once the database counts them', () => {
    expect(boardShown(boards, 'bolts')).toBe(true)
    expect(boardShown(boards, 'boars')).toBe(false)
    expect(boardShown(boards, 'burned')).toBe(true)
  })

  it('writes Hogbucks as Hogbucks and counts as counts', () => {
    expect(boardValue('burned', 10001)).toBe('10,001')
    expect(boardValue('bolts', 1200)).toBe('1,200')
  })
})

describe('the year in review', () => {
  const y = readHogYear({
    year: 2026,
    earned: '41000',
    zone_s: [100, 72000, 3600, 1800, 0],
    bolts: 3,
    boars: null,
    burned: 0,
    buys: [
      { item: 'bike-warhog', n: 1, spent: 250000 },
      { item: 'kit-duckhat', n: 1, spent: 400 },
      { item: 'from-a-newer-app', n: 1, spent: 999999 },
      { item: 'BAD ID', n: 1, spent: 5 },
    ],
  })!

  it('reads the database’s answer', () => {
    expect(y.year).toBe(2026)
    expect(y.earned).toBe(41000)
    expect(y.zoneS).toEqual([100, 72000, 3600, 1800, 0])
    expect(y.boars).toBeNull()
    expect(y.buys.map((b) => b.item)).toEqual(['bike-warhog', 'kit-duckhat', 'from-a-newer-app'])
    expect(readHogYear(null)).toBeNull()
    expect(readHogYear({ earned: 5 })).toBeNull()
    // five zones, whatever came; a database from before them sends seven, whose 5a, 5b and 5c are Zone 5
    expect(readHogYear({ year: 2026, zone_s: [1, 2] })!.zoneS).toEqual([1, 2, 0, 0, 0])
    expect(readHogYear({ year: 2026, zone_s: [1, 2, 3, 4, 5, 6, 7] })!.zoneS).toEqual([1, 2, 3, 4, 18])
    expect(yearHasHogbucks(y)).toBe(true)
    expect(yearHasHogbucks(readHogYear({ year: 2026 })!)).toBe(false)
  })

  it('finds the zone the year paid most time in', () => {
    expect(topZone(y.zoneS)).toEqual({ index: 1, name: 'Z2', seconds: 72000, share: 72000 / 77500 })
    expect(topZone([0, 0, 0, 0, 0])).toBeNull()
    expect(topZone([0, 0, 0, 0, 60])!.name).toBe('Z5')
  })

  it('names the dumbest thing bought: the most Hogbucks for nothing faster, passing over what this build can’t name', () => {
    expect(dumbestBuy(y)).toEqual({ kind: 'item', item: 'bike-warhog', name: 'Ride the Hog', n: 1, spent: 250000, line: 'Exactly as fast as the bike you had.' })
    const year = (over: Partial<HogYear>): HogYear => ({ year: 2026, earned: 0, zoneS: [0, 0, 0, 0, 0], bolts: null, boars: null, burned: 0, buys: [], ...over })
    // a big enough fire beats anything bought
    expect(dumbestBuy(year({ burned: 900, buys: [{ item: 'kit-duckhat', n: 2, spent: 800 }] }))).toEqual({ kind: 'burn', spent: 900, line: 'You bought nothing at all, and set it on fire.' })
    expect(dumbestBuy(year({ burned: 100, buys: [{ item: 'road-snow', n: 1, spent: 800 }] }))).toMatchObject({ kind: 'item', name: 'Snow', line: 'Scenery. You paid for scenery.' })
    // the watch tray's shave has a line of its own
    expect(dumbestBuy(year({ buys: [{ item: 'mustache-shave', n: 2, spent: 600 }] }))).toMatchObject({ name: 'Mustache shave', n: 2, line: expect.stringMatching(/mustache a friend drew/) })
    expect(dumbestBuy(year({}))).toBeNull()
    expect(dumbestBuy(year({ buys: [{ item: 'from-a-newer-app', n: 1, spent: 5 }] }))).toBeNull()
  })

  it('never says anything about bets in the year in review', () => {
    const words = [dumbestBuy(y)!.line, ...['bike-warhog', 'kit-duckhat', 'road-snow', 'mustache-shave', 'cloud-tub', 'title-duke', 'burn'].map((item) => JSON.stringify(dumbestBuy({ ...y, buys: [{ item, n: 1, spent: 1e9 }] })))]
    for (const w of words) expect(w).not.toMatch(/\b(bet|bets|wager|stake|odds|bookie|gambl)/i)
  })
})

describe('a friend’s profile', () => {
  it('reads the boars escaped, null until they’re counted', () => {
    expect(readHogSocialCard({ boars: 12 })).toEqual({ boars: 12 })
    expect(readHogSocialCard({ boars: null })).toEqual({ boars: null })
    expect(readHogSocialCard(null)).toBeNull()
  })
})

describe('the Arsonist title', () => {
  it('comes at the same 10,000 the database grants it at, under the same persisted key', () => {
    expect(ARSONIST_BURN).toBe(10_000)
    expect(migration).toContain(`>= ${ARSONIST_BURN}`)
    expect(migration).toContain(`'${ARSONIST_TITLE}'`)
    // never for sale: no price, off the list
    expect(migration).toMatch(/\('title-arsonist', null, 'keep', null, false, false\)/)
  })
})

describe('the boards’ pixels', () => {
  const pink = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
    const h = max === min ? 0 : max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240
    return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
  }
  const check = (art: PixelRows, w: number, h: number) => {
    expect(art).toHaveLength(h)
    for (const row of art) {
      expect(row).toHaveLength(w)
      for (const c of row) if (c) expect(pink(c), c).toBe(false)
    }
    expect(art.flat().filter(Boolean).length).toBeGreaterThan(w * h * 0.2)
  }

  it('draws every just-for-fun board’s badge whole, square and never pink', () => {
    for (const [id, art] of Object.entries(BOARD_BADGES)) {
      expect(art, id).toBeTruthy()
      check(art, BOARD_BADGE_SIZE, BOARD_BADGE_SIZE)
    }
  })

  it('draws the year in review’s piggy bank in gold, never pink', () => {
    check(PIGGY_BANK, 28, 20)
  })
})
