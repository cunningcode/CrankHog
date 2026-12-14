// Hogbucks earned week by week, from the piggy bank's list: the rows that count
// in the lifetime meter (minutes paid, and taken back), by the workout's day,
// in weeks that start on Monday on the rider's own clock. The piggy bank's
// "Earned each week" and the top bar's "this week" both read it, so they agree.

/** What a week needs of a row of the piggy bank's list. */
export interface WeekRow {
  /** Counts in the lifetime meter. */
  earned: boolean
  amount: number
  /** The workout's day, ms. */
  dated: number | null
  /** When the row was written, ms. */
  at: number
}

const WEEK_MS = 7 * 86_400_000

/**
 * Monday 00:00 of the week `ms` is in, on this device's clock. Made from the date, not by setting the hour: where the
 * clocks change at midnight (Chile), the Sunday they change has no 00:00, and an hour set on it would carry to Monday.
 */
export function weekStart(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()
}

/** Earned in each of the last `weeks` weeks to the one `now` is in, oldest first. */
export function earnedByWeek(rows: readonly WeekRow[], now: number, weeks = 8): { at: number; n: number }[] {
  const thisWeek = weekStart(now)
  const out = Array.from({ length: weeks }, (_, i) => ({ at: weekStart(thisWeek - (weeks - 1 - i) * WEEK_MS + WEEK_MS / 2), n: 0 }))
  for (const r of rows) {
    if (!r.earned || r.dated === null) continue
    const w = out.find((x) => x.at === weekStart(r.dated!))
    if (w) w.n += r.amount
  }
  return out
}

/** Earned in the week `now` is in. */
export function earnedThisWeek(rows: readonly WeekRow[], now: number): number {
  const from = weekStart(now)
  let n = 0
  for (const r of rows) if (r.earned && r.dated !== null && weekStart(r.dated) === from) n += r.amount
  return n
}

/**
 * Whether the rows loaded hold every row of this week: the list comes newest first, a page at a time (`more` when
 * there's another), and a workout's row is written after its day starts, so once the oldest row loaded was written
 * before Monday, nothing of this week is left in the pages not loaded.
 */
export function coversThisWeek(rows: readonly WeekRow[], more: boolean, now: number): boolean {
  if (!more) return true
  const oldest = rows[rows.length - 1]
  return oldest !== undefined && oldest.at < weekStart(now)
}
