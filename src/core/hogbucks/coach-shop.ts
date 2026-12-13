// Hogbucks: the shop's coach shelf (Ray's picks, December 2026). Outfits and a
// ride for the rider's own coach (the rider picks which, kept in synced kv
// `hogbucks.coach`, never a settings field, and drawn only on the rider's own
// screens), the bribe that skips today's workout, the hype man for one ride,
// and the roast for a friend's next ride (roasts.ts). Nothing here reaches the
// trainer or a ride's numbers. Item ids are persisted keys: never rename one.
import { owns, type Owned } from './shop'

/** The coach's outfits, by what they draw (core/avatar/coach-outfits.ts). */
export type CoachOutfit = 'tracksuit' | 'toga' | 'santa' | 'lifeguard'
export const COACH_OUTFITS: Readonly<Record<string, CoachOutfit>> = {
  'coach-tracksuit': 'tracksuit',
  'coach-toga': 'toga',
  'coach-santa': 'santa',
  'coach-lifeguard': 'lifeguard',
}

/** What the coach gets about the Home infield on (core/avatar/coach-rides.ts). */
export type CoachRide = 'golfcart' | 'hotdogcart' | 'segway'
export const COACH_RIDES: Readonly<Record<string, CoachRide>> = {
  'coach-golfcart': 'golfcart',
  'coach-hotdogcart': 'hotdogcart',
  'coach-segway': 'segway',
}

/** What the rider has the coach in, as kept in kv: shop ids, or null for their own clothes and on foot. */
export interface CoachChoice {
  outfit: string | null
  ride: string | null
}

export const NO_COACH_CHOICE: CoachChoice = { outfit: null, ride: null }

/** The kept choice, whatever is in kv: anything this build doesn't know is left off. */
export function readCoachChoice(v: unknown): CoachChoice {
  if (!v || typeof v !== 'object') return NO_COACH_CHOICE
  const o = v as { outfit?: unknown; ride?: unknown }
  const outfit = typeof o.outfit === 'string' && Object.hasOwn(COACH_OUTFITS, o.outfit) ? o.outfit : null
  const ride = typeof o.ride === 'string' && Object.hasOwn(COACH_RIDES, o.ride) ? o.ride : null
  return outfit === null && ride === null ? NO_COACH_CHOICE : { outfit, ride }
}

/** The choice with one item put on (or taken off): one outfit and one ride at a time. */
export function withCoachItem(c: CoachChoice, id: string, on: boolean): CoachChoice {
  if (Object.hasOwn(COACH_OUTFITS, id)) return { ...c, outfit: on ? id : c.outfit === id ? null : c.outfit }
  if (Object.hasOwn(COACH_RIDES, id)) return { ...c, ride: on ? id : c.ride === id ? null : c.ride }
  return c
}

/** What the coach wears and rides now: what the rider picked, while they own it. */
export function coachDress(c: CoachChoice, owned: readonly Owned[], now: number): { outfit: CoachOutfit | null; ride: CoachRide | null } {
  return {
    outfit: c.outfit && owns(owned, c.outfit, now) ? COACH_OUTFITS[c.outfit]! : null,
    ride: c.ride && owns(owned, c.ride, now) ? COACH_RIDES[c.ride]! : null,
  }
}

// ---------- the bribe ----------

/**
 * What a bribe skipped, as the crew is told it (the database takes only these: supabase/migrations/
 * *_hogbucks_shop_coach.sql hogbucks_bribe). Words of the app's own, never the workout's name, which is the rider's.
 */
export type SkipKind = 'intervals' | 'endurance' | 'recovery' | 'long-ride' | 'ftp-test' | 'ride' | 'run' | 'swim' | 'strength' | 'workout'

const SKIP_WORDS: Record<SkipKind, string> = {
  intervals: 'intervals',
  endurance: 'the endurance ride',
  recovery: 'the recovery spin',
  'long-ride': 'the long ride',
  'ftp-test': 'the FTP test',
  ride: 'the ride',
  run: 'the run',
  swim: 'the swim',
  strength: 'strength',
  workout: 'today’s workout',
}

export const isSkipKind = (v: unknown): v is SkipKind => typeof v === 'string' && Object.hasOwn(SKIP_WORDS, v)

/** "intervals", "the long ride". */
export const skipWords = (k: SkipKind): string => SKIP_WORDS[k]

/**
 * What kind of workout a planned session is, for the crew's line: its sport, and for a bike workout what it is from
 * its name and how long it lasts (a test, intervals, a long ride, an easy one).
 */
export function skipKind(s: { sport: 'ride' | 'run' | 'swim' | 'other'; name: string; durationS?: number | null; ftpTest?: boolean }): SkipKind {
  if (s.sport === 'run') return 'run'
  if (s.sport === 'swim') return 'swim'
  if (s.sport === 'other') return /strength|gym|weights|lift|core/i.test(s.name) ? 'strength' : 'workout'
  const n = s.name.toLowerCase()
  if (s.ftpTest || /\bftp\b|\bramp test\b|\btest\b/.test(n)) return 'ftp-test'
  if (/interval|vo2|threshold|sweet ?spot|over.?under|tabata|sprint|\bmax\b|\d+\s?x\s?\d+/.test(n)) return 'intervals'
  if (/recover|easy|spin|flush/.test(n)) return 'recovery'
  if ((s.durationS ?? 0) >= 2.5 * 3600 || /long/.test(n)) return 'long-ride'
  if (/endurance|zone 2|z2|base|aerobic/.test(n)) return 'endurance'
  return 'ride'
}

/** What the coach says taking the bribe, to the rider who paid. */
export const BRIBE_TAKEN: readonly string[] = [
  'Pleasure doing business. I never saw you.',
  'Consider it skipped. Your secret is safe with me and everyone in your crew.',
  'Done. I’ll tell your legs it was my idea.',
  'Cash in hand, workout gone. This never happened.',
]

/** The crew's line: "Ray paid me to skip intervals", in the coach's voice. */
export function bribeLine(who: string, k: SkipKind): string {
  return `${who} paid me to skip ${skipWords(k)}.`
}

// ---------- the hype man ----------

/** The hype man: the coach waits this share of the usual gaps between lines, so they shout about twice as much. */
export const HYPE_PACE = 0.5
