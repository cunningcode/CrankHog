// The crew race book's rules and its settling up. A bet goes against the
// crew's bookie or to a crew-mate who takes it, and either way nobody may
// stand to be paid for riding slowly (the slow-ride rule below). Once the
// results are in, each leg is graded, a bet stands or falls on its legs, and
// what each pair of riders won off each other is netted into one sum owed.
// A bet in Hogbucks (never on the iPhone) is graded the same way by the
// database itself, which holds both sides and pays them
// (supabase/migrations/*_hogbucks_bets.sql hogbucks_settle_race), so it never
// goes into the sums owed; and it never names either party.
import { PARLAY_CAP, parlayOdds, profit } from './odds'
import type { Bet, Leg, Outcome, Owed, RaceResult } from './types'

const MAX_LEGS = 6

/** The riders a leg names: a head-to-head names two. */
export function legRiders(leg: Leg): string[] {
  return leg.market === 'h2h' ? [leg.rider, leg.other] : [leg.rider]
}

/** The named riders whose slower ride wins a leg for the bettor, and for whoever is on the other side. */
export interface SlowPays {
  bettor: string[]
  counter: string[]
}

/**
 * The slow-ride rule: nobody may be paid by their own slow ride on a line that names them. These are the riders who
 * would be: under (or fastest) pays the other side if the rider is slow, over pays the bettor, and a head-to-head pays
 * the bettor if the other rider is slow and the other side if the backed rider is.
 */
export function paysIfSlow(leg: Leg): SlowPays {
  switch (leg.market) {
    case 'ou':
      return leg.side === 'under' ? { bettor: [], counter: [leg.rider] } : { bettor: [leg.rider], counter: [] }
    case 'h2h':
      return { bettor: [leg.other], counter: [leg.rider] }
    case 'fastest':
      return { bettor: [], counter: [leg.rider] }
  }
}

/** A bet as it's placed or taken, with what the rules need to know about the crew. */
export interface BetToCheck {
  legs: readonly Leg[]
  bettor: string
  via: Bet['via']
  /** Who took an offer; null until someone does (and for a bet with the book). */
  counter: string | null
  /** The crew's bookie, if it has one. */
  bookie: string | null
  /** Everyone in the book: the riders with a line. */
  inBook: ReadonlySet<string>
  /** Dollars (the default) or Hogbucks. */
  currency?: 'usd' | 'hog'
  /** Hogbucks with the book: whether its bookie said it takes them. */
  hogBook?: boolean
}

/** The most the book (the bookie, matched without asking) pays on a bet, and owes on any one rider: the database's caps. */
export const BOOK_MAX_PAYOUT = 500
export const BOOK_MAX_ON_RIDER = 1000
/** The same in Hogbucks, where the bookie's side is held as each bet is placed. */
export const BOOK_MAX_PAYOUT_HOG = 5_000
export const BOOK_MAX_ON_RIDER_HOG = 10_000
/** A bet's stake, at least and at most: dollars and Hogbucks. */
export const STAKE_MAX_USD = 100
export const STAKE_MAX_HOG = 1_000

/** What a Hogbucks bet's other side holds, and what it wins: whole Hogbucks, rounded down (the database's own sum). */
export function hogProfit(stake: number, odds: number): number {
  if (!Number.isFinite(odds) || Math.abs(odds) < 100) return 0
  // whole numbers divided: exact wherever the answer is whole, as the database's numeric sum is
  return Math.floor(odds > 0 ? (stake * odds) / 100 : (stake * 100) / Math.abs(odds))
}

/**
 * Why the book won't take this bet for its size (place_bet's caps), or null. `bets` is the book's bets this rider can
 * see; the database counts every one, so this is the app saying so first, not the last word. Each currency has its
 * own caps and counts only its own bets.
 */
export function bookCapProblem(legs: readonly Leg[], odds: number, stake: number, bets: readonly Bet[], currency: 'usd' | 'hog' = 'usd'): string | null {
  const hog = currency === 'hog'
  const wins = hog ? hogProfit(stake, odds) : profit(stake, odds)
  if (wins > (hog ? BOOK_MAX_PAYOUT_HOG : BOOK_MAX_PAYOUT)) return hog ? 'The book pays 5,000 Hogbucks at most on a bet. Stake less, or offer it to the crew.' : 'The book pays $500 at most on a bet. Stake less, or offer it to the crew.'
  for (const rider of new Set(legs.flatMap(legRiders))) {
    const owed = bets
      .filter((b) => b.via === 'book' && (b.currency ?? 'usd') === currency && b.legs.some((l) => legRiders(l).includes(rider)))
      .reduce((sum, b) => sum + profit(b.stake, b.odds), 0)
    if (owed + wins > (hog ? BOOK_MAX_ON_RIDER_HOG : BOOK_MAX_ON_RIDER)) return 'The book has taken all it will on one of those riders. Offer it to the crew.'
  }
  return null
}

/** Why a Hogbucks bet can't name you or whoever takes it: a rider's own split is their own word. */
export const HOG_NAMES_PARTY = 'A Hogbucks bet can’t be on you or whoever takes it: your own split is your own word.'

/** Why a fastest bike split can't go in a parlay: the legs aren't independent, so multiplying them pays too much. */
export const FASTEST_ALONE = 'A fastest bike split bet goes on its own, not in a parlay.'

/** A fastest bet's other side in the book (crew_check_bet), dollars or Hogbucks: they'd settle it by how they rode. */
export const FASTEST_BOOKIE = 'The bookie is in the book, so a bet on who’s fastest goes to the crew.'
export const FASTEST_TAKER = 'You’re in the book yourself, so you can’t take a bet on who’s fastest.'

/** Null when the bet may stand, or why not in plain words. */
export function checkBet(b: BetToCheck): string | null {
  if (b.legs.length < 1 || b.legs.length > MAX_LEGS) return 'A bet has one to six legs.'
  if (b.via === 'book' && !b.bookie) return 'This crew has no bookie, so bets go person to person.'
  if (b.via === 'book' && b.bettor === b.bookie) return 'The bookie bets person to person.'
  // a rider's own line is theirs to set, so the book never takes a bet on them from them
  if (b.via === 'book' && b.legs.some((l) => legRiders(l).includes(b.bettor))) return 'A bet on yourself goes person to person, not to the book.'
  const named = b.legs.flatMap(legRiders)
  if (!named.every((r) => b.inBook.has(r))) return 'One of those riders isn’t in the book.'
  if (b.legs.some((l) => l.market === 'h2h' && l.rider === l.other)) return 'A head-to-head needs two different riders.'
  if (new Set(named).size < named.length) return 'Each leg of a parlay has to be about a different rider.'
  if (b.legs.length > 1 && b.legs.some((l) => l.market === 'fastest')) return FASTEST_ALONE
  // a rider in the book backing someone else to be fastest wins by riding slowly themselves
  if (b.legs.some((l) => l.market === 'fastest') && b.inBook.has(b.bettor)) return 'You’re in the book yourself, so you can’t bet on who’s fastest.'
  if (parlayOdds(b.legs.map((l) => l.odds)) > PARLAY_CAP) return 'That pays more than the book takes. Take a leg off.'
  const slow = b.legs.map(paysIfSlow)
  if (slow.some((s) => s.bettor.includes(b.bettor))) return 'You can’t bet on yourself going slower.'
  const other = b.via === 'book' ? b.bookie : b.counter
  if (b.currency === 'hog') {
    // nobody is paid in Hogbucks by what they report about themselves (place_bet, take_bet)
    if (named.includes(b.bettor) || (other !== null && named.includes(other))) return HOG_NAMES_PARTY
  }
  if (b.currency === 'hog' && b.via === 'book' && !b.hogBook) return 'The bookie takes dollar bets only. Offer it to the crew in Hogbucks.'
  if (other === null) return null
  if (other === b.bettor) return 'You can’t take your own bet.'
  if (slow.some((s) => s.counter.includes(other))) {
    return b.via === 'book' ? 'That bet names the bookie, so it has to go person to person.' : 'You can’t take a bet you’d win by riding slower.'
  }
  // nor by how they ride: whoever takes a fastest bet (the bookie, or a crew-mate) mustn't be in the book either
  if (b.legs.some((l) => l.market === 'fastest') && b.inBook.has(other)) return b.via === 'book' ? FASTEST_BOOKIE : FASTEST_TAKER
  return null
}

// A rider's split: the time, 'out' when they didn't finish or start, null while it isn't in (a finish without a time
// counts as not in yet).
function split(r: RaceResult | undefined): number | 'out' | null {
  if (!r) return null
  if (r.status !== 'finished') return 'out'
  return r.seconds
}

// Won when a is strictly faster than b, a push when they're level.
const faster = (a: number, b: number): Outcome => (a < b ? 'won' : a > b ? 'lost' : 'push')

/** How one leg came out. `field` is everyone in the book: the fastest bike split waits for all of them. */
export function gradeLeg(leg: Leg, results: ReadonlyMap<string, RaceResult>, field: readonly string[]): Outcome {
  const mine = split(results.get(leg.rider))
  switch (leg.market) {
    case 'ou':
      if (mine === null) return 'pending'
      if (mine === 'out') return 'void'
      return leg.side === 'under' ? faster(mine, leg.lineS) : faster(leg.lineS, mine)
    case 'h2h': {
      const theirs = split(results.get(leg.other))
      if (mine === null || theirs === null) return 'pending'
      if (mine === 'out' || theirs === 'out') return 'void'
      return faster(mine, theirs)
    }
    case 'fastest': {
      if (mine === null) return 'pending'
      if (mine === 'out') return 'void'
      const others = field.filter((id) => id !== leg.rider).map((id) => split(results.get(id)))
      if (others.includes(null)) return 'pending'
      // nobody else finishing leaves Infinity, which the rider beats
      return faster(mine, Math.min(...others.filter((t): t is number => typeof t === 'number')))
    }
  }
}

/**
 * From `dueAt` (ms) on, every rider in the field or named on a bet who never gave a result counts as not starting, so
 * the book can settle (a leg on a rider who has gone is void, not pending forever).
 */
export function withMissingAsDns(results: ReadonlyMap<string, RaceResult>, riders: readonly string[], now: number, dueAt: number): ReadonlyMap<string, RaceResult> {
  if (now < dueAt) return results
  const all = new Map(results)
  for (const id of riders) if (!all.has(id)) all.set(id, { userId: id, status: 'dns', seconds: null })
  return all
}

/** How a bet came out, the odds it's paid at and what the bettor makes (or loses: −stake). */
export interface BetGrade {
  outcome: Outcome
  odds: number
  profit: number
}

/**
 * How a leg came out for this bet's two sides. Beyond gradeLeg:
 * - a rider who is a party to the bet and didn't finish, didn't start or never gave a result loses the leg that names
 *   them: the bettor's leg is lost, the other side's is won (both out: void). Nobody gets out of a bet on themselves
 *   by not reporting;
 * - then, once the field is closed (written down at the start), a leg naming a rider outside it is void, and so is a
 *   fastest leg from either side inside it (they'd settle it by how they rode), as crew_grade_leg has it.
 */
export function gradeLegFor(leg: Leg, bet: Pick<Bet, 'bettor' | 'counter'>, results: ReadonlyMap<string, RaceResult>, field: readonly string[], closed: boolean): Outcome {
  const named = legRiders(leg)
  // a party's own non-finish first: nobody gets out of a bet on themselves by leaving the field either
  const bettorOut = named.includes(bet.bettor) && split(results.get(bet.bettor)) === 'out'
  const counterOut = !!bet.counter && named.includes(bet.counter) && split(results.get(bet.counter)) === 'out'
  if (bettorOut && counterOut) return 'void'
  if (bettorOut) return 'lost'
  if (counterOut) return 'won'
  if (closed && !named.every((r) => field.includes(r))) return 'void'
  if (leg.market === 'fastest' && closed && (field.includes(bet.bettor) || (!!bet.counter && field.includes(bet.counter)))) return 'void'
  return gradeLeg(leg, results, field)
}

/**
 * Grades a bet. An offer nobody took is pending until betting closes and void from then on. Any leg lost loses the
 * bet; otherwise it waits for every leg. Legs that pushed or were void drop out of a parlay and the legs that won set
 * the odds (a single one keeps its own); with none won the bet is a push if a leg pushed, void if not. `closed` says
 * the field is the one written down at the start (see gradeLegFor).
 */
export function gradeBet(bet: Bet, results: ReadonlyMap<string, RaceResult>, field: readonly string[], at: { now: number; closesAt: number; closed?: boolean }): BetGrade {
  const flat = (outcome: Outcome): BetGrade => ({ outcome, odds: bet.odds, profit: 0 })
  if (bet.counter === null) return flat(at.now < at.closesAt ? 'pending' : 'void')
  const outcomes = bet.legs.map((leg) => gradeLegFor(leg, bet, results, field, !!at.closed))
  if (outcomes.includes('lost')) return { outcome: 'lost', odds: bet.odds, profit: -bet.stake }
  if (outcomes.includes('pending')) return flat('pending')
  const won = bet.legs.filter((_, i) => outcomes[i] === 'won').map((leg) => leg.odds)
  if (won.length === 0) return flat(outcomes.includes('push') ? 'push' : 'void')
  const odds = won.length === 1 ? won[0]! : parlayOdds(won)
  return { outcome: 'won', odds, profit: profit(bet.stake, odds) }
}

const cents = (x: number): number => Math.round(x * 100) / 100

/**
 * Who owes whom once the bets are graded. A won bet has the other side owe the bettor its profit, a lost one the
 * bettor owe the stake; anything else settles nothing. Each pair of riders is netted into one sum, one way, to the
 * cent, biggest first.
 */
export function ledger(bets: readonly Bet[], grade: (b: Bet) => { outcome: Outcome; profit: number }): Owed[] {
  // per pair (a before b): what a owes b, less what b owes a
  const pairs = new Map<string, { a: string; b: string; net: number }>()
  const owe = (from: string, to: string, amount: number): void => {
    const [a, b] = from < to ? [from, to] : [to, from]
    const key = JSON.stringify([a, b])
    const pair = pairs.get(key) ?? { a, b, net: 0 }
    pair.net += from === a ? amount : -amount
    pairs.set(key, pair)
  }
  for (const bet of bets) {
    // Hogbucks bets are paid by the database, never settled between riders
    if (bet.counter === null || bet.counter === bet.bettor || bet.currency === 'hog') continue
    const g = grade(bet)
    if (g.outcome === 'won') owe(bet.counter, bet.bettor, g.profit)
    else if (g.outcome === 'lost') owe(bet.bettor, bet.counter, bet.stake)
  }
  return [...pairs.values()]
    .map(({ a, b, net }): Owed => (net >= 0 ? { from: a, to: b, amount: cents(net) } : { from: b, to: a, amount: cents(-net) }))
    .filter((o) => o.amount > 0)
    .sort((x, y) => y.amount - x.amount || x.from.localeCompare(y.from) || x.to.localeCompare(y.to))
}

const two = (n: number): string => String(n).padStart(2, '0')

/**
 * A bike split as a clock. Without seconds (lines) it's always hours and minutes, to the nearest minute: 3:00, and
 * 0:52 for 52 minutes, so the minutes always sit after the colon and a short line can't be read as minutes and
 * seconds. With seconds (results) it's 3:02:41, and under an hour 52:07, as a stopwatch shows it.
 */
export function formatSplit(s: number, withSeconds = false): string {
  const t = Number.isFinite(s) ? Math.max(0, s) : 0
  if (!withSeconds) {
    const m = Math.round(t / 60)
    return `${Math.floor(m / 60)}:${two(m % 60)}`
  }
  const whole = Math.round(t)
  const h = Math.floor(whole / 3600)
  const m = Math.floor(whole / 60) % 60
  return h > 0 ? `${h}:${two(m)}:${two(whole % 60)}` : `${m}:${two(whole % 60)}`
}

/** 'Ray under 3:00', 'Ray over 3:00', 'Ray to beat Jack', 'Ray fastest bike split'. */
export function describeLeg(leg: Leg, name: (id: string) => string): string {
  switch (leg.market) {
    case 'ou':
      return `${name(leg.rider)} ${leg.side} ${formatSplit(leg.lineS)}`
    case 'h2h':
      return `${name(leg.rider)} to beat ${name(leg.other)}`
    case 'fastest':
      return `${name(leg.rider)} fastest bike split`
  }
}

/** A bet's legs, described and joined: 'Ray under 3:00, Jack to beat Kim'. */
export function describeBet(bet: { legs: readonly Leg[] }, name: (id: string) => string): string {
  return bet.legs.map((leg) => describeLeg(leg, name)).join(', ')
}
