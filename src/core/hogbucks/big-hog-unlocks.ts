// The Big Hog's size unlocks (Ray's picks, December 2026, silly-bighog): when
// the community's total reaches set sizes, everyone unlocks something.
// - A golden hog statue on every road, from the first: still, gold (never
//   pink: it's a hog statue, not Sir Loin), standing back from the road and
//   never over the riders, on the Pixel Road and in 3D.
// - A Hog Day weekend at each bigger size: double side earnings (hog of the
//   week, a crew race finish, the FTP jackpot) for the UTC Saturday and Sunday
//   after the size is reached. Never minutes earned riding: the lifetime meter
//   is untouched.
// The sizes live in the database (`hogbucks_bighog_unlocks`,
// supabase/migrations/*_hogbucks_bighog.sql), so they can be tuned, and the
// database decides when each is reached and pays the doubling itself; these
// are what the app shows until it reads them.

export type UnlockKind = 'statue' | 'hogday'

export interface BigHogUnlock {
  /** Persisted key (the database's row): never rename. */
  id: string
  kind: UnlockKind
  /** The community total it unlocks at. */
  atTotal: number
  /** When the database saw the total reach it, ms; null until then. */
  reachedAt: number | null
  /** A Hog Day's weekend: the UTC Saturday it starts (YYYY-MM-DD); null until reached. */
  weekend: string | null
}

/** The sizes as the migration seeds them (tunable there): the statue at 50,000, a Hog Day at 250,000, 1,000,000 and 5,000,000, the Big Hog's own stages. */
export const DEFAULT_UNLOCKS: readonly BigHogUnlock[] = [
  { id: 'statue', kind: 'statue', atTotal: 50_000, reachedAt: null, weekend: null },
  { id: 'hogday-1', kind: 'hogday', atTotal: 250_000, reachedAt: null, weekend: null },
  { id: 'hogday-2', kind: 'hogday', atTotal: 1_000_000, reachedAt: null, weekend: null },
  { id: 'hogday-3', kind: 'hogday', atTotal: 5_000_000, reachedAt: null, weekend: null },
]

const DAY = 86_400_000

const weekendStart = (weekend: string): number | null => {
  const t = Date.parse(`${weekend}T00:00:00Z`)
  return Number.isFinite(t) ? t : null
}

/** Whether the golden statue stands on every road: the database saw the community reach its size. */
export const statueUnlocked = (u: readonly BigHogUnlock[]): boolean => u.some((x) => x.kind === 'statue' && x.reachedAt !== null)

/** The Hog Day weekend on now (UTC Saturday 00:00 to Monday 00:00), as its start and end, or null. */
export function hogDayNow(u: readonly BigHogUnlock[], now: number): { from: number; to: number } | null {
  for (const x of u) {
    if (x.kind !== 'hogday' || !x.weekend) continue
    const from = weekendStart(x.weekend)
    if (from !== null && now >= from && now < from + 2 * DAY) return { from, to: from + 2 * DAY }
  }
  return null
}

/** The next Hog Day weekend still to come, reached already, or null. */
export function nextHogDay(u: readonly BigHogUnlock[], now: number): { from: number; to: number } | null {
  let best: number | null = null
  for (const x of u) {
    const from = x.kind === 'hogday' && x.weekend ? weekendStart(x.weekend) : null
    if (from !== null && from + 2 * DAY > now && (best === null || from < best)) best = from
  }
  return best === null ? null : { from: best, to: best + 2 * DAY }
}

/** The next size still to reach, and how far off it is, or null when everything is unlocked. */
export function nextUnlock(u: readonly BigHogUnlock[], total: number): { unlock: BigHogUnlock; toGo: number } | null {
  const left = u.filter((x) => x.reachedAt === null).sort((a, b) => a.atTotal - b.atTotal)
  const next = left[0]
  return next ? { unlock: next, toGo: Math.max(0, next.atTotal - total) } : null
}

/** hogbucks_bighog_unlocks' answer; the defaults when it's out of shape. */
export function readUnlocks(v: unknown): BigHogUnlock[] {
  if (!Array.isArray(v)) return DEFAULT_UNLOCKS.map((x) => ({ ...x }))
  const out = v.flatMap((r): BigHogUnlock[] => {
    if (!r || typeof r !== 'object') return []
    const o = r as Record<string, unknown>
    const atTotal = typeof o.at_total === 'number' ? o.at_total : typeof o.at_total === 'string' ? Number(o.at_total) : NaN
    if (typeof o.id !== 'string' || (o.kind !== 'statue' && o.kind !== 'hogday') || !Number.isFinite(atTotal)) return []
    const reachedAt = typeof o.reached_at === 'string' ? Date.parse(o.reached_at) : NaN
    return [
      {
        id: o.id,
        kind: o.kind,
        atTotal: Math.round(atTotal),
        reachedAt: Number.isFinite(reachedAt) ? reachedAt : null,
        weekend: typeof o.weekend === 'string' && /^\d{4}-\d{2}-\d{2}/.test(o.weekend) ? o.weekend.slice(0, 10) : null,
      },
    ]
  })
  return out.sort((a, b) => a.atTotal - b.atTotal)
}

/** What an unlock is, in the Big Hog's panel. */
export const unlockWords = (u: BigHogUnlock): string => (u.kind === 'statue' ? 'A golden hog statue on every road' : 'A Hog Day weekend: double side earnings')

/** A Hog Day weekend's days, in words: the database's UTC Saturday and Sunday, shown as the dates they are. */
export function weekendDays(weekend: string): string {
  const from = weekendStart(weekend)
  if (from === null) return ''
  const d = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${d(from)} and ${d(from + DAY)} (UTC)`
}

/** Where an unlock stands, under its words in the Big Hog's panel. */
export function unlockState(u: BigHogUnlock, total: number, now: number): string {
  if (u.reachedAt === null) {
    const toGo = Math.max(0, u.atTotal - total)
    return `At ${u.atTotal.toLocaleString('en-US')}: ${toGo.toLocaleString('en-US')} to go`
  }
  if (u.kind === 'statue') return 'Unlocked: it stands on every road'
  const from = u.weekend ? weekendStart(u.weekend) : null
  if (from === null || !u.weekend) return 'Unlocked'
  if (now < from) return `Unlocked: ${weekendDays(u.weekend)}`
  if (now < from + 2 * DAY) return 'On now: side earnings pay double until the weekend ends (UTC)'
  return `Had its weekend: ${weekendDays(u.weekend)}`
}

/** A Hog Day double's piggy bank words (the database's second row for a side earning in a Hog Day weekend). */
export const hogDayDouble = (detail: Record<string, unknown> | null | undefined, words: string): string => (detail?.hogday === true ? `Hog Day double · ${words}` : words)
