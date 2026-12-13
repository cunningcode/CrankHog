import { describe, expect, it } from 'vitest'
import { bookCapProblem, checkBet, describeBet, describeLeg, FASTEST_ALONE, FASTEST_BOOKIE, FASTEST_TAKER, formatSplit, gradeBet, gradeLeg, gradeLegFor, HOG_NAMES_PARTY, hogProfit, ledger, legRiders, paysIfSlow, withMissingAsDns, type BetToCheck } from './book'
import { parlayOdds } from './odds'
import type { Bet, Leg, RaceResult } from './types'

const H3 = 3 * 3600
const under = (rider: string, lineS = H3, odds = 135): Leg => ({ market: 'ou', rider, side: 'under', lineS, odds })
const over = (rider: string, lineS = H3, odds = -135): Leg => ({ market: 'ou', rider, side: 'over', lineS, odds })
const beats = (rider: string, other: string, odds = 120): Leg => ({ market: 'h2h', rider, other, odds })
const fastest = (rider: string, odds = 250): Leg => ({ market: 'fastest', rider, odds })

const done = (userId: string, seconds: number): RaceResult => ({ userId, status: 'finished', seconds })
const out = (userId: string, status: 'dnf' | 'dns' = 'dnf'): RaceResult => ({ userId, status, seconds: null })
const results = (...rs: RaceResult[]): ReadonlyMap<string, RaceResult> => new Map(rs.map((r) => [r.userId, r]))

const field = ['ray', 'jack', 'kim', 'boss']
const NAMES: Record<string, string> = { ray: 'Ray', jack: 'Jack', kim: 'Kim', boss: 'Boss' }
const name = (id: string): string => NAMES[id] ?? id

describe('the riders a leg names', () => {
  it('names one rider, or two for a head-to-head', () => {
    expect(legRiders(under('ray'))).toEqual(['ray'])
    expect(legRiders(beats('ray', 'jack'))).toEqual(['ray', 'jack'])
    expect(legRiders(fastest('kim'))).toEqual(['kim'])
  })

  it('knows whose slow ride pays which side', () => {
    expect(paysIfSlow(under('ray'))).toEqual({ bettor: [], counter: ['ray'] })
    expect(paysIfSlow(over('ray'))).toEqual({ bettor: ['ray'], counter: [] })
    expect(paysIfSlow(beats('ray', 'jack'))).toEqual({ bettor: ['jack'], counter: ['ray'] })
    expect(paysIfSlow(fastest('ray'))).toEqual({ bettor: [], counter: ['ray'] })
  })
})

describe('the book’s rules', () => {
  const base: BetToCheck = { legs: [under('jack')], bettor: 'ray', via: 'book', counter: null, bookie: 'boss', inBook: new Set(field) }
  const check = (b: Partial<BetToCheck>): string | null => checkBet({ ...base, ...b })

  it('lets a fair bet stand', () => {
    expect(check({})).toBeNull()
    expect(check({ legs: [under('jack'), beats('kim', 'boss'), under('ray')], via: 'offer' })).toBeNull()
    expect(check({ via: 'offer', counter: 'kim' })).toBeNull()
    // betting on yourself going faster is fine, person to person
    expect(check({ legs: [under('ray')], via: 'offer' })).toBeNull()
  })

  it('takes one to six legs', () => {
    expect(check({ legs: [] })).toBe('A bet has one to six legs.')
    expect(check({ legs: Array.from({ length: 7 }, (_, i) => under(`r${i}`)) })).toBe('A bet has one to six legs.')
  })

  it('needs a bookie to bet with the book, and the bookie goes person to person', () => {
    expect(check({ bookie: null })).toBe('This crew has no bookie, so bets go person to person.')
    expect(check({ bettor: 'boss' })).toBe('The bookie bets person to person.')
    expect(check({ bookie: null, via: 'offer' })).toBeNull()
  })

  it('only takes riders in the book', () => {
    expect(check({ legs: [beats('jack', 'stranger')] })).toBe('One of those riders isn’t in the book.')
  })

  it('needs two riders for a head-to-head', () => {
    expect(check({ legs: [beats('jack', 'jack')] })).toBe('A head-to-head needs two different riders.')
  })

  it('keeps each leg of a parlay to a different rider', () => {
    expect(check({ legs: [under('jack'), beats('kim', 'jack')] })).toBe('Each leg of a parlay has to be about a different rider.')
    expect(check({ legs: [under('jack'), fastest('jack')] })).toBe('Each leg of a parlay has to be about a different rider.')
  })

  it('keeps a fastest bike split bet on its own, away from riders in the book, and parlays under the cap', () => {
    expect(check({ bettor: 'fan', legs: [fastest('jack'), under('kim')] })).toBe(FASTEST_ALONE)
    // a rider in the book backing someone else to be fastest would win by riding slowly
    expect(check({ legs: [fastest('jack')] })).toBe('You’re in the book yourself, so you can’t bet on who’s fastest.')
    expect(check({ bettor: 'fan', via: 'offer', legs: [fastest('jack')] })).toBeNull()
    // nor whoever takes it, in dollars or Hogbucks: they'd settle it by how they rode
    expect(check({ bettor: 'fan', legs: [fastest('jack')] })).toBe(FASTEST_BOOKIE)
    expect(check({ bettor: 'fan', via: 'offer', counter: 'kim', legs: [fastest('jack')] })).toBe(FASTEST_TAKER)
    expect(check({ bettor: 'fan', via: 'offer', counter: 'kim', currency: 'hog', legs: [fastest('jack')] })).toBe(FASTEST_TAKER)
    expect(check({ bettor: 'fan', via: 'offer', counter: 'pal', legs: [fastest('jack')] })).toBeNull()
    expect(check({ bettor: 'fan', bookie: 'pal', legs: [fastest('jack')] })).toBeNull()
    expect(check({ legs: [under('jack', H3, 5000), under('kim', H3, 5000), under('boss', H3, 5000)], via: 'offer' })).toBe('That pays more than the book takes. Take a leg off.')
  })

  it('never pays a rider for going slower', () => {
    expect(check({ legs: [over('ray')], via: 'offer' })).toBe('You can’t bet on yourself going slower.')
    expect(check({ legs: [beats('jack', 'ray')], via: 'offer' })).toBe('You can’t bet on yourself going slower.')
    // a bookie racer can't stand against a bet they'd win by going slower
    expect(check({ legs: [under('boss')] })).toBe('That bet names the bookie, so it has to go person to person.')
    // (a bettor out of the book backing the bookie to be fastest)
    expect(check({ bettor: 'fan', legs: [fastest('boss')] })).toBe('That bet names the bookie, so it has to go person to person.')
    expect(check({ legs: [over('boss')] })).toBeNull()
    // nor can a crew-mate take one
    expect(check({ via: 'offer', counter: 'jack' })).toBe('You can’t take a bet you’d win by riding slower.')
    expect(check({ via: 'offer', counter: 'kim', legs: [beats('kim', 'jack'), under('boss')] })).toBe('You can’t take a bet you’d win by riding slower.')
    expect(check({ via: 'offer', counter: 'jack', legs: [beats('kim', 'jack')] })).toBeNull()
  })

  it('won’t let anyone take their own bet', () => {
    expect(check({ via: 'offer', counter: 'ray' })).toBe('You can’t take your own bet.')
  })
})

describe('grading a leg', () => {
  it('grades an over/under on the line', () => {
    expect(gradeLeg(under('ray'), results(done('ray', H3 - 1)), field)).toBe('won')
    expect(gradeLeg(under('ray'), results(done('ray', H3 + 1)), field)).toBe('lost')
    expect(gradeLeg(over('ray'), results(done('ray', H3 + 1)), field)).toBe('won')
    expect(gradeLeg(over('ray'), results(done('ray', H3)), field)).toBe('push')
    expect(gradeLeg(under('ray'), results(out('ray')), field)).toBe('void')
    expect(gradeLeg(under('ray'), results(done('jack', H3)), field)).toBe('pending')
  })

  it('grades a head-to-head on who was faster', () => {
    expect(gradeLeg(beats('ray', 'jack'), results(done('ray', H3), done('jack', H3 + 5)), field)).toBe('won')
    expect(gradeLeg(beats('ray', 'jack'), results(done('ray', H3 + 5), done('jack', H3)), field)).toBe('lost')
    expect(gradeLeg(beats('ray', 'jack'), results(done('ray', H3), done('jack', H3)), field)).toBe('push')
    expect(gradeLeg(beats('ray', 'jack'), results(done('ray', H3), out('jack', 'dns')), field)).toBe('void')
    expect(gradeLeg(beats('ray', 'jack'), results(done('ray', H3)), field)).toBe('pending')
  })

  it('waits for the whole field before naming the fastest', () => {
    const all = [done('ray', H3), done('jack', H3 + 60), out('kim'), done('boss', H3 + 30)]
    expect(gradeLeg(fastest('ray'), results(...all), field)).toBe('won')
    expect(gradeLeg(fastest('boss'), results(...all), field)).toBe('lost')
    expect(gradeLeg(fastest('kim'), results(...all), field)).toBe('void')
    expect(gradeLeg(fastest('ray'), results(...all.slice(0, 3)), field)).toBe('pending')
    expect(gradeLeg(fastest('ray'), results(done('ray', H3), done('jack', H3), out('kim'), out('boss')), field)).toBe('push')
  })

  it('counts riders who never said as not starting once results are due', () => {
    const some = results(done('ray', H3))
    expect(withMissingAsDns(some, field, 999, 1000)).toBe(some)
    const due = withMissingAsDns(some, field, 1000, 1000)
    expect(due.get('ray')).toEqual(done('ray', H3))
    expect(due.get('kim')).toEqual({ userId: 'kim', status: 'dns', seconds: null })
    expect(gradeLeg(fastest('ray'), due, field)).toBe('won')
  })
})

describe('grading a bet', () => {
  // two sides who aren't racing, so only the riders' results matter here (a bet on yourself: below)
  const bet = (legs: Leg[], b: Partial<Bet> = {}): Bet => ({ id: 'b1', bettor: 'fan', counter: 'bank', via: 'book', legs, odds: legs.length === 1 ? legs[0]!.odds : parlayOdds(legs.map((l) => l.odds)), stake: 10, at: 0, ...b })
  const at = { now: 2000, closesAt: 1000 }
  const race = results(done('ray', H3 - 60), done('jack', H3 + 60), done('kim', H3 + 300), out('boss'))
  const grade = (b: Bet, rs = race, when = at) => gradeBet(b, rs, field, when)

  it('pays a winner at its odds and takes a loser’s stake', () => {
    expect(grade(bet([under('ray', H3, 135)]))).toEqual({ outcome: 'won', odds: 135, profit: 13.5 })
    expect(grade(bet([over('ray', H3, -140)]))).toEqual({ outcome: 'lost', odds: -140, profit: -10 })
    expect(grade(bet([under('ray', H3, 100), beats('jack', 'kim', 100)]))).toEqual({ outcome: 'won', odds: 300, profit: 30 })
  })

  it('gives back a push and a void', () => {
    expect(grade(bet([under('ray', H3 - 60)]))).toMatchObject({ outcome: 'push', profit: 0 })
    expect(grade(bet([under('boss')]))).toMatchObject({ outcome: 'void', profit: 0 })
  })

  it('waits for results, unless a leg has already lost', () => {
    const partial = results(done('ray', H3 - 60))
    expect(grade(bet([under('jack')]), partial)).toMatchObject({ outcome: 'pending', profit: 0 })
    expect(grade(bet([over('ray'), under('jack')]), partial)).toMatchObject({ outcome: 'lost', profit: -10 })
  })

  it('keeps an untaken offer open until betting closes, then voids it', () => {
    const offer = bet([under('ray')], { via: 'offer', counter: null })
    expect(grade(offer, race, { now: 999, closesAt: 1000 }).outcome).toBe('pending')
    expect(grade(offer, race, { now: 1000, closesAt: 1000 })).toMatchObject({ outcome: 'void', profit: 0 })
  })

  it('drops a void leg from a parlay and pays the rest at their own odds', () => {
    const p = bet([under('ray', H3, 135), under('boss', H3, 150)])
    expect(grade(p)).toEqual({ outcome: 'won', odds: 135, profit: 13.5 })
    // won, void, push, won: the two winners make a +300 parlay
    const four = bet([under('ray', H3, 100), fastest('boss'), under('jack', H3 + 60, 110), over('kim', H3, 100)])
    expect(grade(four)).toEqual({ outcome: 'won', odds: 300, profit: 30 })
  })
})

describe('settling up', () => {
  const bet = (id: string, bettor: string, counter: string | null, stake: number): Bet => ({ id, bettor, counter, via: 'offer', legs: [], odds: 100, stake, at: 0 })
  const outcomes: Record<string, { outcome: 'won' | 'lost' | 'push' | 'pending'; profit: number }> = {
    a: { outcome: 'won', profit: 13.5 },
    b: { outcome: 'lost', profit: -10 },
    c: { outcome: 'won', profit: 7.14 },
    d: { outcome: 'push', profit: 0 },
    e: { outcome: 'pending', profit: 0 },
    f: { outcome: 'won', profit: 5 },
  }
  const grade = (b: Bet) => outcomes[b.id]!

  it('nets each pair into one sum, biggest first', () => {
    const owed = ledger(
      [
        // jack owes ray 13.50, ray owes jack 10: jack owes ray 3.50
        bet('a', 'ray', 'jack', 10),
        bet('b', 'ray', 'jack', 10),
        // kim owes ray 7.14
        bet('c', 'ray', 'kim', 10),
        // pushes, pending bets and untaken offers settle nothing
        bet('d', 'kim', 'jack', 10),
        bet('e', 'kim', 'jack', 10),
        bet('f', 'kim', null, 10),
      ],
      grade,
    )
    expect(owed).toEqual([
      { from: 'kim', to: 'ray', amount: 7.14 },
      { from: 'jack', to: 'ray', amount: 3.5 },
    ])
  })

  it('nets bets placed either way round between a pair', () => {
    // jack owes ray 13.50 on ray's bet, ray owes jack 5 on jack's
    expect(ledger([bet('a', 'ray', 'jack', 10), bet('f', 'jack', 'ray', 10)], grade)).toEqual([{ from: 'jack', to: 'ray', amount: 8.5 }])
  })

  it('turns the debt round when the other side came out ahead, and drops pairs who are square', () => {
    expect(ledger([bet('a', 'ray', 'jack', 10), bet('b', 'ray', 'jack', 20)], grade)).toEqual([{ from: 'ray', to: 'jack', amount: 6.5 }])
    expect(ledger([bet('f', 'ray', 'jack', 10), bet('b', 'ray', 'jack', 5)], grade)).toEqual([])
  })
})

describe('writing it down', () => {
  it('writes lines as h:mm and results with seconds', () => {
    expect([formatSplit(H3), formatSplit(H3 + 120), formatSplit(H3 + 161, true)]).toEqual(['3:00', '3:02', '3:02:41'])
    // under an hour: minutes after the colon for a line, a stopwatch for a result
    expect([formatSplit(52 * 60), formatSplit(52 * 60 + 7, true), formatSplit(59, true)]).toEqual(['0:52', '52:07', '0:59'])
    expect(formatSplit(H3 - 20)).toBe('3:00')
  })

  it('describes legs and bets in plain words', () => {
    expect(describeLeg(under('ray'), name)).toBe('Ray under 3:00')
    expect(describeLeg(over('ray'), name)).toBe('Ray over 3:00')
    expect(describeLeg(beats('ray', 'jack'), name)).toBe('Ray to beat Jack')
    expect(describeLeg(fastest('ray'), name)).toBe('Ray fastest bike split')
    expect(describeBet({ legs: [under('ray', 52 * 60), beats('jack', 'kim')] }, name)).toBe('Ray under 0:52, Jack to beat Kim')
  })
})

describe('a bet on yourself', () => {
  const field = ['ray', 'jack', 'kim', 'boss']
  const base: BetToCheck = { legs: [under('ray')], bettor: 'ray', via: 'book', counter: null, bookie: 'boss', inBook: new Set(field) }
  it('goes person to person, never to the book', () => {
    expect(checkBet(base)).toBe('A bet on yourself goes person to person, not to the book.')
    expect(checkBet({ ...base, via: 'offer' })).toBeNull()
  })

  const bet = (legs: Leg[], bettor = 'ray', counter: string | null = 'jack'): Bet => ({ id: 'b', bettor, counter, via: 'offer', legs, odds: legs[0]!.odds, stake: 10, at: 0 })
  const closed = { now: 1, closesAt: 0, closed: true }
  it('is lost by not finishing, not starting or never reporting, and the other side’s is won', () => {
    expect(gradeBet(bet([under('ray')]), results(out('ray'), done('jack', H3)), field, closed).outcome).toBe('lost')
    // the taker named on a leg loses it the same way
    expect(gradeBet(bet([over('jack')]), results(done('ray', H3), out('jack')), field, closed).outcome).toBe('won')
    // missing once results are due: not starting, so lost
    const due = withMissingAsDns(results(done('jack', H3)), field, 10, 5)
    expect(gradeBet(bet([under('ray')]), due, field, closed).outcome).toBe('lost')
    // a rider who isn't a party still voids their leg
    expect(gradeBet(bet([under('kim')]), results(out('kim')), field, closed).outcome).toBe('void')
  })

  it('grades only against the field written down at the start', () => {
    // a leg naming a rider outside the field is void, and a fastest leg with either side inside it
    expect(gradeLegFor(under('stranger'), { bettor: 'ray', counter: 'jack' }, results(done('stranger', H3 - 60)), field, true)).toBe('void')
    expect(gradeLegFor(fastest('jack'), { bettor: 'ray', counter: 'fan' }, results(...field.map((id) => done(id, H3))), field, true)).toBe('void')
    const jackFastest = results(done('ray', H3 + 9), done('jack', H3), done('kim', H3 + 5), done('boss', H3 + 7))
    expect(gradeLegFor(fastest('jack'), { bettor: 'fan', counter: 'kim' }, jackFastest, field, true)).toBe('void')
    expect(gradeLegFor(fastest('jack'), { bettor: 'fan', counter: 'pal' }, jackFastest, field, true)).toBe('won')
  })

  it('loses a party’s leg before it looks at the field, and voids a head-to-head both of them left', () => {
    // the bettor left the field before the gun and didn't ride: their own leg is still lost
    expect(gradeLegFor(under('stranger'), { bettor: 'stranger', counter: 'jack' }, results(out('stranger', 'dns')), field, true)).toBe('lost')
    // nor does the taker get out of it that way
    expect(gradeLegFor(over('stranger'), { bettor: 'ray', counter: 'stranger' }, results(out('stranger', 'dns')), field, true)).toBe('won')
    // bettor and taker against each other, both out: nobody won it
    expect(gradeLegFor(beats('ray', 'jack'), { bettor: 'ray', counter: 'jack' }, results(out('ray'), out('jack', 'dns')), field, true)).toBe('void')
  })
})

describe('the book’s caps', () => {
  const book = (legs: Leg[], stake: number, odds: number): Bet => ({ id: 'b', bettor: 'fan', counter: 'boss', via: 'book', legs, odds, stake, at: 0 })
  it('pays $500 at most on a bet', () => {
    expect(bookCapProblem([under('jack', H3, 400)], 400, 100, [])).toBeNull()
    expect(bookCapProblem([under('jack', H3, 600)], 600, 100, [])).toMatch(/500 at most/)
  })

  it('owes $1,000 at most on any one rider, counting only the book’s bets', () => {
    const taken = [book([under('jack', H3, 450)], 100, 450), book([over('jack', H3, 450)], 100, 450)]
    // $900 on Jack already: another $100 fits, $150 doesn't
    expect(bookCapProblem([beats('kim', 'jack', 100)], 100, 100, taken)).toBeNull()
    expect(bookCapProblem([beats('kim', 'jack', 150)], 150, 100, taken)).toMatch(/taken all it will/)
    // bets offered to the crew aren't the book's
    expect(bookCapProblem([beats('kim', 'jack', 150)], 150, 100, taken.map((b) => ({ ...b, via: 'offer' as const })))).toBeNull()
  })
})

describe('the book in Hogbucks', () => {
  const base: BetToCheck = { legs: [under('jack')], bettor: 'ray', via: 'offer', counter: null, bookie: 'boss', inBook: new Set(field), currency: 'hog', hogBook: true }
  const check = (b: Partial<BetToCheck>): string | null => checkBet({ ...base, ...b })
  const bet = (over: Partial<Bet>): Bet => ({ id: 'h', bettor: 'ray', counter: 'kim', via: 'offer', legs: [under('jack')], odds: 135, stake: 100, at: 0, currency: 'hog', ...over })

  it('never names the bettor or whoever takes it: their own split is their own word', () => {
    expect(check({})).toBeNull()
    // fine in dollars, refused in Hogbucks
    expect(check({ legs: [beats('ray', 'jack')], currency: 'usd' })).toBeNull()
    expect(check({ legs: [beats('ray', 'jack')] })).toBe(HOG_NAMES_PARTY)
    expect(check({ legs: [over('kim')], counter: 'kim' })).toBe(HOG_NAMES_PARTY)
    expect(check({ legs: [over('boss')], via: 'book' })).toBe(HOG_NAMES_PARTY)
  })

  it('goes to the book only once its bookie takes Hogbucks', () => {
    expect(check({ via: 'book', hogBook: false })).toBe('The bookie takes dollar bets only. Offer it to the crew in Hogbucks.')
    expect(check({ via: 'book' })).toBeNull()
  })

  it('has caps of its own, counting only Hogbucks bets', () => {
    const taken: Bet[] = [bet({ via: 'book', counter: 'boss', legs: [under('jack', H3, 450)], odds: 450, stake: 1000 }), bet({ via: 'book', counter: 'boss', legs: [over('jack', H3, 450)], odds: 450, stake: 1000 })]
    expect(bookCapProblem([under('jack', H3, 600)], 600, 1000, [], 'hog')).toMatch(/5,000 Hogbucks at most/)
    // 9,000 on Jack in Hogbucks already: 1,000 more fits, 1,500 doesn't
    expect(bookCapProblem([beats('kim', 'jack', 100)], 100, 1000, taken, 'hog')).toBeNull()
    expect(bookCapProblem([beats('kim', 'jack', 150)], 150, 1000, taken, 'hog')).toMatch(/taken all it will/)
    // and they don't count against the dollar book
    expect(bookCapProblem([beats('kim', 'jack', 100)], 100, 100, taken, 'usd')).toBeNull()
  })

  it('pays whole Hogbucks, rounded down as the database does, in exact arithmetic', () => {
    expect(hogProfit(20, 105)).toBe(21)
    expect(hogProfit(10, 130)).toBe(13)
    expect(hogProfit(3, -150)).toBe(2)
    expect(hogProfit(7, -110)).toBe(6)
    expect(hogProfit(100, 135)).toBe(135)
    expect(hogProfit(1, -5000)).toBe(0)
  })

  it('never goes into who owes whom: CrankHog pays it', () => {
    const won = () => ({ outcome: 'won' as const, profit: 135 })
    expect(ledger([bet({})], won)).toEqual([])
    expect(ledger([bet({ currency: 'usd' })], won)).toEqual([{ from: 'kim', to: 'ray', amount: 135 }])
  })
})
