// Hogbucks bets (Ray's picks, December 2026): a head to head with a friend, a
// bounty anyone in a crew can enter by putting up the same stake (Ray's tweak),
// and calling your shot before a workout, for pride. Stakes are held when a bet
// is made or taken, 1 to 1,000 a bet (Ray: no cap on what's held at once, since
// it's earned through sweat), only by a rider who could tip (1,000 on the
// lifetime meter and an account a week old), never from tips or from what they
// won from other riders in the last 30 days, and nobody takes more than 1,500 a
// UTC day from other riders, bets and dares together (the rest goes back). The
// database settles every bet from what it can see itself, so nobody can award
// themselves a win (supabase/migrations/*_hogbucks_bets.sql). What's here is
// what the app shows and checks first, so it can say why before the database
// does.
//
// What each bet measures, and how the database checks it:
// - zone minutes: the seconds each paid workout was paid for in each zone
//   (after the database's own caps), each minute counting what its zone pays by
//   default: 1, 2, 3, 5 and 7 in Garmin's five zones (1 to 7 for a workout a
//   2.3.0 app paid by Friel's seven). The rider's own heart rate decides, so
//   it's level whatever course or sport.
// - days trained: UTC days with 10 paid minutes or more.
// - the longest ride: a paid ride's paid time.
// - 20-minute power: the 1,200 s point of a paid CrankHog ride's own power
//   curve, never over its maximum power or 600 W, as the earn kept it when it
//   paid (not the record read again later).
// - kilojoules: a paid ride's work (or an activity's average watts by its
//   time), its share for the time paid and never more than 600 W for it, kept
//   the same way.
// - a called shot's zone minutes count only on a workout paid by heart rate,
//   and its average power only on an outdoor ride from intervals.icu: ERG
//   fixes the watts, so indoors your average would be known before you start
//   (Ray's catch). Nobody stakes against a call, so landing one gives the stake
//   back and the crew hears about it; it never pays more.
// Bets are left out of the iPhone build (`bookShown`), for App Review.

/** Under every Hogbucks stake: the day's cap on what a rider takes from others (bets and dares together). */
export const HOG_CAP_LINE = 'You can take 1,500 a day from other riders; past that it goes back to them.'
/** What can be staked, plainly (hogbucks_wagerable). */
export const WAGERABLE_LINE = 'Tips and what you’ve won in the last 30 days can’t be staked.'
/** Words the iPhone build never shows (App Review): no betting words outside the book and the Bets card. */
export const BETTING_WORDS = /\b(bets?|betting|bettors?|wagers?|wagered|wagerable|stakes?|staked|staking|odds|bookies?|gambl\w*|winnings|parlays?|payouts?)\b/i

export type BetKind = 'h2h' | 'bounty' | 'call'
export type BetMetric = 'zone' | 'days' | 'longest' | 'ftp20' | 'kj' | 'power'
export type BetStatus = 'asked' | 'open' | 'on' | 'settled' | 'void' | 'declined' | 'cancelled'

export interface BetRider {
  userId: string
  name: string
  status: 'asked' | 'in' | 'declined'
  /** What they measured, once settled. */
  score: number | null
  /** What they were paid (their stake back and winnings), once settled. */
  payout: number | null
  /** Where they came, once settled: crew-mates who aren't friends see this, never the score. */
  rank: number | null
}

export interface HogBet {
  id: string
  kind: BetKind
  metric: BetMetric
  owner: string
  crewId: string | null
  stake: number
  /** A 20-minute power head to head's mark, or a call, as called. */
  target: number | null
  /** The window measured, ms. */
  startsAt: number
  endsAt: number
  status: BetStatus
  result: Record<string, unknown> | null
  createdAt: number
  settledAt: number | null
  riders: BetRider[]
}

/** The rider's bets, from hogbucks_my_bets. */
export interface MyBets {
  /** What can go on a bet: the piggy bank less recent tips. */
  wagerable: number
  /** On the line now, in bets, the crew book and hype trains. */
  held: number
  /** The house hog: 5 % of winnings to the Big Hog. */
  house: boolean
  bets: HogBet[]
  /** Bets that may settle now (the app asks the database for each). */
  due: string[]
  /** Crew races whose Hogbucks bets may settle now. */
  races: string[]
  /** Hype trains the rider is in that may settle. */
  hype: string[]
}

export const STAKE_MIN = 1
export const STAKE_MAX = 1_000
/** Staking needs what tipping does: this much on the lifetime meter (and an account a week old, which the database checks). */
export const STAKE_SENDER_EARNED = 1_000
/** The most the other side of a Hogbucks book bet, or an offer's taker, risks. */
export const TAKER_MAX = 5_000
/** A called shot lands within this share of the call. */
export const CALL_WITHIN = 0.03
/** The house hog's share of winnings past the stake. */
export const HOUSE_SHARE = 0.05
/** Late uploads count for this long after a window ends, then it settles. */
export const SETTLE_GRACE_MS = 2 * 86_400_000
/** A call waits this long for its workout to start. */
export const CALL_WINDOW_MS = 86_400_000

export const H2H_METRICS: readonly BetMetric[] = ['zone', 'days', 'longest', 'ftp20']
export const BOUNTY_METRICS: readonly BetMetric[] = ['zone', 'kj']
export const CALL_METRICS: readonly BetMetric[] = ['zone', 'power']

export const METRIC_WORDS: Readonly<Record<BetMetric, { name: string; challenge: string; unit: string; blurb: string }>> = {
  zone: {
    name: 'Zone minutes',
    challenge: 'Most zone minutes',
    unit: 'zone min',
    blurb: 'Your paid minutes by zone, each counting what it pays: 3 in Zone 3, 7 in Zone 5. Your own heart rate decides, so it’s level whatever you ride.',
  },
  days: { name: 'Days trained', challenge: 'Most days trained', unit: 'days', blurb: 'Days with 10 minutes or more of training that paid.' },
  longest: { name: 'Longest ride', challenge: 'Longest ride', unit: 'min', blurb: 'The longest ride that paid, in minutes.' },
  ftp20: {
    name: '20-minute power',
    challenge: 'Beat my 20-minute power',
    unit: 'W',
    blurb: 'Your best 20 minutes on a ride CrankHog paid for in the last 90 days. They have to beat it by the end of the week.',
  },
  kj: { name: 'Kilojoules', challenge: 'Most kilojoules', unit: 'kJ', blurb: 'The work your rides did, from their power.' },
  power: { name: 'Average power', challenge: 'Average power', unit: 'W', blurb: 'An outdoor ride’s average power. Outdoors only: in ERG you’d know your average before you start.' },
}

export const KIND_WORDS: Readonly<Record<BetKind, string>> = { h2h: 'Head to head', bounty: 'Bounty', call: 'Called shot' }

const n = (x: number) => x.toLocaleString('en-US')

/**
 * Why a stake can't go on a bet, in the database's words, or null: 1 to 1,000 (`max`: 5,000 for a taker's side), only
 * with 1,000 earned, never while the piggy bank is below zero or a deleted workout is owed for, never from tips or
 * recent winnings (`wagerable`), never below zero.
 */
export function stakeProblem(stake: number, w: { wagerable: number; balance: number; owed: number; earned?: number }, max: number = STAKE_MAX): string | null {
  if (!Number.isInteger(stake) || stake < STAKE_MIN || stake > max) return max === STAKE_MAX ? `A bet is ${STAKE_MIN} to ${n(STAKE_MAX)} Hogbucks.` : `A Hogbucks bet can win ${n(max)} at most.`
  if (w.earned !== undefined && w.earned < STAKE_SENDER_EARNED) return 'Bets open once you’ve earned 1,000 Hogbucks training.'
  if (w.balance < 0) return 'You lost a dare. Earn it back before you bet anything.'
  if (w.owed > 0) return `You owe ${n(w.owed)} from a deleted workout. Your next workouts pay it off first.`
  if (w.wagerable < stake) return w.balance >= stake ? `Tips and what you’ve won in the last 30 days can’t go on a bet. You’ve got ${n(Math.max(0, w.wagerable))} you can stake.` : `${n(stake - w.balance)} to go.`
  return null
}

/** Whether a called shot landed: within 3 % of the call (the stake comes back; nothing more). */
export const callLands = (called: number, got: number): boolean => called > 0 && Math.abs(got - called) <= CALL_WITHIN * called

/** What the house hog takes from what was won from other riders (5 %, rounded down). */
export const houseCut = (profit: number): number => Math.max(0, Math.floor(profit * HOUSE_SHARE))

const DAY = 86_400_000
const WEEK = 7 * DAY

/** The Monday 00:00 UTC that starts the week `at` is in, ms. */
export function weekStart(at: number): number {
  const d = new Date(at)
  const day = (d.getUTCDay() + 6) % 7
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - day * DAY
}

/** When a head to head taken at `at` ends: the end of its UTC week, or of the next when fewer than three days are left (hogbucks_week_end). */
export function weekEnd(at: number): number {
  const e = weekStart(at) + WEEK
  return e - at < 3 * DAY ? e + WEEK : e
}

/** A bounty posted at `at` runs over the next UTC week, and takes entries until it starts. */
export function bountyWeek(at: number): { startsAt: number; endsAt: number } {
  const startsAt = weekStart(at) + WEEK
  return { startsAt, endsAt: startsAt + WEEK }
}

/** A measure as words: "214 zone min", "5 days", "286 W". */
export function scoreText(metric: BetMetric, score: number | null): string {
  if (score === null || !Number.isFinite(score)) return '—'
  const w = METRIC_WORDS[metric]
  const v = metric === 'days' ? Math.round(score) : Math.round(score)
  if (metric === 'days') return `${v} ${v === 1 ? 'day' : 'days'}`
  return `${n(v)} ${w.unit}`
}

/** What a bet is about, for its row: "Head to head with Dana · most zone minutes", "Called shot · 300 zone min". */
export function betTitle(b: HogBet, me: string): string {
  const w = METRIC_WORDS[b.metric]
  switch (b.kind) {
    case 'h2h': {
      const other = b.riders.find((r) => r.userId !== me)?.name ?? 'a friend'
      if (b.metric === 'ftp20') return b.owner === me ? `Head to head with ${other} · beat your ${Math.round(b.target ?? 0)} W` : `Head to head with ${other} · beat their ${Math.round(b.target ?? 0)} W`
      return `Head to head with ${other} · ${w.challenge.toLowerCase()}`
    }
    case 'bounty':
      return `Bounty · ${w.challenge.toLowerCase()} next week`
    case 'call':
      return `Called shot · ${scoreText(b.metric, b.target)}`
  }
}

/** Where a missed call's stake went: the crew's pot, or the Big Hog (no crew, or its owner left it). */
function missedTo(b: HogBet): string {
  const to = b.result?.to
  return to === 'bighog' || (to === undefined && b.crewId === null) ? 'the Big Hog' : 'the crew’s pot'
}

/**
 * Who won a settled head to head or bounty, from what the ledger paid (each rider's payout, their stake back and what
 * they took), and whether the day's 1,500 cut it: "Won 1,500 of 2,000 today; the rest went back."
 */
/** A settled bet's winners: as the database named them (one the cap left nothing on top of their stake still won), else by what they were paid. */
export function betWinners(b: HogBet): string[] {
  return Array.isArray(b.result?.winners) ? b.result.winners.filter((x): x is string => typeof x === 'string') : b.riders.filter((r) => (r.payout ?? 0) > b.stake).map((r) => r.userId)
}

function wonWords(b: HogBet, me: string): string {
  const winners = betWinners(b)
  const want = typeof b.result?.want === 'number' ? b.result.want : null
  if (winners.includes(me)) {
    const paid = Math.max(0, (b.riders.find((r) => r.userId === me)?.payout ?? b.stake) - b.stake)
    if (want !== null && paid < want) return paid > 0 ? `Won ${n(paid)} of ${n(want)} today; the rest went back` : `Won, but you’d taken 1,500 today already, so it went back`
    return `You won ${n(paid)}`
  }
  const names = winners.map((id) => b.riders.find((r) => r.userId === id)?.name ?? 'A rider')
  return names.length ? `${names.join(' and ')} won` : 'Settled'
}

/** How a bet stands or came out, for the rider: "Waiting for Dana", "You won 600", "All back: a tie". */
export function betState(b: HogBet, me: string, now: number): string {
  const why = typeof b.result?.why === 'string' ? b.result.why : null
  switch (b.status) {
    case 'asked':
      return b.owner === me ? `Waiting for ${b.riders.find((r) => r.userId !== me)?.name ?? 'them'} to take it` : 'They challenged you'
    case 'open': {
      const ins = b.riders.filter((r) => r.status === 'in').length
      return `${ins} in · entries close ${new Date(b.startsAt).toLocaleDateString(undefined, { weekday: 'short' })}`
    }
    case 'on':
      if (b.kind === 'call') return 'Your next workout decides it'
      return now < b.endsAt ? `On until ${new Date(b.endsAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}` : 'Waiting two days for late uploads'
    case 'settled':
      if (b.kind === 'call') {
        if (b.result?.won === true) return `Called it: ${scoreText(b.metric, Number(b.result.got))}. Your stake came back`
        const to = missedTo(b)
        return b.result?.counted === false ? `That workout didn’t count for this call. The stake went to ${to}` : `Missed: ${scoreText(b.metric, Number(b.result?.got ?? 0))}. The stake went to ${to}`
      }
      return wonWords(b, me)
    case 'void':
      return why === 'a tie'
        ? 'All back: a tie'
        : why === 'nobody trained'
          ? 'All back: nobody trained'
          : why === 'no workout'
            ? 'All back: no workout in time'
            : why === 'not judged'
              ? 'All back: that workout couldn’t be judged for this call'
              : 'All back'
    case 'declined':
      return 'Turned down. Your stake came back'
    case 'cancelled':
      return 'Called off. Your stake came back'
  }
}

const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const KINDS: readonly BetKind[] = ['h2h', 'bounty', 'call']
const METRICS: readonly BetMetric[] = ['zone', 'days', 'longest', 'ftp20', 'kj', 'power']
const STATUSES: readonly BetStatus[] = ['asked', 'open', 'on', 'settled', 'void', 'declined', 'cancelled']
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)

/** One bet as the database sends it (hogbucks_my_bets, hogbucks_crew), or null when it's out of shape. */
export function readBet(v: unknown): HogBet | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const startsAt = ms(o.starts_at)
  const endsAt = ms(o.ends_at)
  if (!uuid(o.id) || !uuid(o.owner) || !KINDS.includes(o.kind as BetKind) || !METRICS.includes(o.metric as BetMetric) || startsAt === null || endsAt === null) return null
  const status = STATUSES.includes(o.status as BetStatus) ? (o.status as BetStatus) : 'on'
  const riders = Array.isArray(o.riders)
    ? o.riders.flatMap((r): BetRider[] => {
        if (!r || typeof r !== 'object') return []
        const x = r as Record<string, unknown>
        if (!uuid(x.user_id)) return []
        return [
          {
            userId: x.user_id,
            name: typeof x.name === 'string' ? x.name : 'Rider',
            status: x.status === 'asked' || x.status === 'declined' ? x.status : 'in',
            score: num(x.score),
            payout: num(x.payout),
            rank: num(x.rank),
          },
        ]
      })
    : []
  return {
    id: o.id,
    kind: o.kind as BetKind,
    metric: o.metric as BetMetric,
    owner: o.owner,
    crewId: uuid(o.crew) ? o.crew : null,
    stake: Math.max(0, Math.round(num(o.stake) ?? 0)),
    target: num(o.target),
    startsAt,
    endsAt,
    status,
    result: o.result && typeof o.result === 'object' ? (o.result as Record<string, unknown>) : null,
    createdAt: ms(o.created_at) ?? startsAt,
    settledAt: ms(o.settled_at),
    riders,
  }
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter(uuid) : [])

/** hogbucks_my_bets' answer. */
export function readMyBets(v: unknown): MyBets {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  return {
    wagerable: Math.max(0, Math.round(num(o.wagerable) ?? 0)),
    held: Math.max(0, Math.round(num(o.held) ?? 0)),
    house: o.house === true,
    bets: (Array.isArray(o.bets) ? o.bets : []).flatMap((b) => readBet(b) ?? []),
    due: ids(o.due),
    races: ids(o.races),
    hype: ids(o.hype),
  }
}

/** Bets waiting on the rider's answer: a friend's challenge. */
export const waitingOnMe = (bets: readonly HogBet[], me: string): HogBet[] => bets.filter((b) => b.status === 'asked' && b.riders.some((r) => r.userId === me && r.status === 'asked'))
