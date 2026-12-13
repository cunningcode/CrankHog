// A crew race: one race the whole crew trains for, with a countdown, every
// rider's predicted bike split, a betting book on those splits (play money,
// settled between riders outside the app) and, once it's over, a podium.
// These are the shapes the pure parts share; the database keeps them in
// supabase/migrations/*_crew_races.sql.

/** What kind of race: it sets how hard the bike is ridden (core/crew-race/predict.ts). */
export type RaceKind = 'road' | 'gran-fondo' | 'gravel' | 'time-trial' | 'tri-sprint' | 'tri-olympic' | 'tri-70.3' | 'tri-full' | 'other'

export const RACE_KINDS: readonly RaceKind[] = ['road', 'gran-fondo', 'gravel', 'time-trial', 'tri-sprint', 'tri-olympic', 'tri-70.3', 'tri-full', 'other']

export const RACE_KIND_LABEL: Record<RaceKind, string> = {
  road: 'Road race',
  'gran-fondo': 'Gran fondo',
  gravel: 'Gravel',
  'time-trial': 'Time trial',
  'tri-sprint': 'Sprint triathlon',
  'tri-olympic': 'Olympic triathlon',
  'tri-70.3': '70.3',
  'tri-full': 'Full distance triathlon',
  other: 'Other',
}

export const isTriathlon = (k: RaceKind): boolean => k.startsWith('tri-')

/** A rider's race result as they gave it: their bike split, or that they didn't finish or start. */
export interface RaceResult {
  userId: string
  status: 'finished' | 'dnf' | 'dns'
  /** The bike split, s; null unless finished. */
  seconds: number | null
}

/**
 * A rider's line: the bike split their own device predicts (core/crew-race/predict.ts, nudged by their AI coach when
 * they have one) and how sure it is, as a normal distribution's centre and spread. The book's odds come from these.
 */
export interface Line {
  userId: string
  /** Predicted bike split, s. */
  centerS: number
  /** One standard deviation, s. */
  sigmaS: number
}

/**
 * One leg of a bet (a single bet has one leg, a parlay several, each about different riders):
 * - `ou`: the rider's bike split under or over `lineS`;
 * - `h2h`: the rider's bike split faster than `other`'s;
 * - `fastest`: the rider has the fastest bike split of everyone in the book.
 * `odds` is American (+135, -140), as offered when the bet was placed.
 */
export type Leg =
  | { market: 'ou'; rider: string; side: 'under' | 'over'; lineS: number; odds: number }
  | { market: 'h2h'; rider: string; other: string; odds: number }
  | { market: 'fastest'; rider: string; odds: number }

/**
 * A bet. `via` says who's on the other side: `book` is the crew's bookie (matched as it's placed); `offer` is a
 * crew-mate who takes it (`counter` is null until someone does).
 */
export interface Bet {
  id: string
  bettor: string
  counter: string | null
  via: 'book' | 'offer'
  legs: Leg[]
  /** American odds of the whole bet (a parlay's legs multiplied). */
  odds: number
  /** Whole dollars (play money, settled outside the app), or Hogbucks (`currency` hog). */
  stake: number
  /**
   * Dollars (`usd`, the default: older rows and tests leave it out) or Hogbucks (`hog`: held when placed and taken,
   * graded and paid by the database, never on the iPhone).
   */
  currency?: 'usd' | 'hog'
  /** What the other side of a Hogbucks bet holds: its winnings at its odds. */
  held?: number | null
  /** How the database paid a Hogbucks bet out, once it has. */
  hogOutcome?: 'won' | 'lost' | 'push' | 'void' | null
  /** What the winner of a Hogbucks bet was paid (the ledger's `win`), and what they'd have had without the day's 1,500 cap. */
  hogPaid?: number | null
  hogWanted?: number | null
  at: number
  /** When someone took an offer (or the book matched it); null while nobody has. Optional: older rows and tests leave it out. */
  takenAt?: number | null
}

/** How a leg or a bet came out. `pending` while results it needs aren't in. */
export type Outcome = 'won' | 'lost' | 'push' | 'void' | 'pending'

/** One pair of riders' net after the race: `from` owes `to` `amount` dollars. */
export interface Owed {
  from: string
  to: string
  amount: number
}
