// Feed the Big Hog (Ray's picks, December 2026): one giant community hog that
// everyone feeds, any amount, from the shop's Silly shelf. It's also where the
// house hog's 5 % of bet winnings goes. The database keeps the one total
// (`hogbucks_big_hog`, supabase/migrations/*_hogbucks_bets.sql); how big the
// hog is follows the total, through the stages below. Brown and gold, never
// pink: only Sir Loin is pink.

export interface BigHog {
  /** Everything fed to it, by everyone, ever. */
  total: number
  /** How many times it's been fed. */
  feeds: number
  /** What this rider has fed it. */
  mine: number
}

export interface BigHogStage {
  /** Persisted key: never rename. */
  id: 'piglet' | 'porker' | 'hog' | 'big' | 'huge' | 'colossal'
  name: string
  /** Total fed to reach it. */
  from: number
  /** How big it's drawn, relative to the first stage's size. */
  scale: number
}

export const BIG_HOG_STAGES: readonly BigHogStage[] = [
  { id: 'piglet', name: 'A hungry piglet', from: 0, scale: 0.5 },
  { id: 'porker', name: 'A porker', from: 10_000, scale: 0.65 },
  { id: 'hog', name: 'A proper hog', from: 50_000, scale: 0.8 },
  { id: 'big', name: 'The Big Hog', from: 250_000, scale: 1 },
  { id: 'huge', name: 'The Huge Hog', from: 1_000_000, scale: 1.2 },
  { id: 'colossal', name: 'The Colossal Hog', from: 5_000_000, scale: 1.4 },
]

/** The stage a total stands at, how big to draw it (growing smoothly within a stage), and the way to the next one. */
export function bigHogSize(total: number): { stage: BigHogStage; scale: number; next: BigHogStage | null; toGo: number; share: number } {
  const t = Math.max(0, Number.isFinite(total) ? total : 0)
  let i = 0
  for (let k = 0; k < BIG_HOG_STAGES.length; k++) if (t >= BIG_HOG_STAGES[k]!.from) i = k
  const stage = BIG_HOG_STAGES[i]!
  const next = BIG_HOG_STAGES[i + 1] ?? null
  const share = next ? Math.min(1, (t - stage.from) / (next.from - stage.from)) : 1
  const scale = next ? stage.scale + (next.scale - stage.scale) * share : stage.scale
  return { stage, scale, next, toGo: next ? next.from - t : 0, share }
}

/** At most, in one go (the database's own bound). */
export const FEED_MAX = 10_000_000

/** hogbucks_big_hog's answer. */
export function readBigHog(v: unknown): BigHog {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && Number.isFinite(Number(x)) ? Number(x) : 0)
  return { total: Math.max(0, Math.round(num(o.total))), feeds: Math.max(0, Math.round(num(o.feeds))), mine: Math.max(0, Math.round(num(o.mine))) }
}

/** Why a feed can't go, or null: at least 1, never more than the piggy bank, never while owed. */
export function feedProblem(amount: number, balance: number, owed: number): string | null {
  if (!Number.isInteger(amount) || amount < 1 || amount > FEED_MAX) return 'Feed it at least 1.'
  if (owed > 0) return `You owe ${owed.toLocaleString('en-US')} from a deleted workout. Your next workouts pay it off first.`
  if (balance < amount) return `You only have ${Math.max(0, balance).toLocaleString('en-US')} to feed it.`
  return null
}
