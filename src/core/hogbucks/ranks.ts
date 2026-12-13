// Hogbucks: ranks by the lifetime meter (Hogbucks earned from minutes, never
// spending), shown on profiles with a pixel badge. A 6 h/week rider earns about
// 40,000 a year, so Hog God takes ten years or more.

export interface Rank {
  /** Persisted key: never rename. */
  id: 'piglet' | 'shoat' | 'porker' | 'hog' | 'boar' | 'razorback' | 'war-hog' | 'hog-god'
  name: string
  /** Lifetime Hogbucks earned to reach it. */
  from: number
}

export const RANKS: readonly Rank[] = [
  { id: 'piglet', name: 'Piglet', from: 0 },
  { id: 'shoat', name: 'Shoat', from: 2_500 },
  { id: 'porker', name: 'Porker', from: 10_000 },
  { id: 'hog', name: 'Hog', from: 25_000 },
  { id: 'boar', name: 'Boar', from: 50_000 },
  { id: 'razorback', name: 'Razorback', from: 100_000 },
  { id: 'war-hog', name: 'War Hog', from: 250_000 },
  { id: 'hog-god', name: 'Hog God', from: 500_000 },
]

/** The rank a lifetime meter reading stands at. */
export function rankFor(earned: number): Rank {
  let r = RANKS[0] as Rank
  for (const x of RANKS) if (earned >= x.from) r = x
  return r
}

/** The next rank and how far along the way to it the rider is (0–1), or null at the top. */
export function nextRank(earned: number): { rank: Rank; toGo: number; share: number } | null {
  const now = rankFor(earned)
  const i = RANKS.indexOf(now)
  const next = RANKS[i + 1]
  if (!next) return null
  return { rank: next, toGo: next.from - earned, share: Math.max(0, Math.min(1, (earned - now.from) / (next.from - now.from))) }
}

/** Whether `before` → `after` crossed into a new rank (for the coach's announcement and the confetti). */
export const rankedUp = (before: number, after: number): Rank | null => (rankFor(after).from > rankFor(before).from ? rankFor(after) : null)

/** Hogbucks as the app writes them: 1,240, and a minus sign for less than none. */
export const hogbucks = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`
