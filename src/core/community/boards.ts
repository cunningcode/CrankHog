// Friends leaderboards and monthly challenges, worked out from the feed's ride
// summaries. The cloud keeps only who joined which challenge; the challenges
// themselves are defined here, the same three every month.
//
// The boards count every sport (December 2026; rides alone before): rides from the feed,
// and the runs, swims and everything else friends share from Garmin Connect (sport_shares). All sports together are
// ranked by time and sessions only: a mile swum and a mile ridden don't add up. Work, training load and FTP are the
// bike's, since the other sports go to friends without them. Challenges are still rides alone.
import { SPORT_GROUPS, type SportGroup } from '../sport/group'
import type { FeedActivity } from './activity'
import type { SportShare } from './garmin-share'

export interface Rider {
  userId: string
  name: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
}

// ---- windows -----------------------------------------------------------------

/** Monday 00:00 of the week `ms` falls in, local time. */
export function weekStart(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

/** The 1st, 00:00, of the month `ms` falls in, local time. */
export function monthStart(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}

export function nextMonthStart(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
}

/** '2026-12' */
export function monthKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthOfKey(key: string): number {
  const [y, m] = key.split('-').map(Number)
  return new Date(y!, m! - 1, 1).getTime()
}

// ---- leaderboards --------------------------------------------------------------

export type BoardMetric = 'time' | 'sessions' | 'distance' | 'kj' | 'tss' | 'wkg'
export type BoardPeriod = 'week' | 'month'

export const BOARD_METRICS: { id: BoardMetric; label: string }[] = [
  { id: 'time', label: 'Time' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'distance', label: 'Distance' },
  { id: 'kj', label: 'Work' },
  { id: 'tss', label: 'Training load' },
  { id: 'wkg', label: 'FTP W/kg' },
]

/** Every sport together, or one. */
export type BoardSport = 'all' | SportGroup

export const BOARD_SPORTS: { value: BoardSport; label: string }[] = [
  { value: 'all', label: 'All sports' },
  { value: 'ride', label: 'Ride' },
  { value: 'run', label: 'Run' },
  { value: 'swim', label: 'Swim' },
  { value: 'other', label: 'Other' },
]

const METRICS_FOR: Record<BoardSport, readonly BoardMetric[]> = {
  all: ['time', 'sessions'],
  ride: ['time', 'sessions', 'distance', 'kj', 'tss', 'wkg'],
  run: ['time', 'sessions', 'distance'],
  swim: ['time', 'sessions', 'distance'],
  // squash, strength, yoga: no distance to speak of
  other: ['time', 'sessions'],
}

/** What a sport can be ranked by, in the order shown. */
export const metricsFor = (sport: BoardSport) => BOARD_METRICS.filter((m) => METRICS_FOR[sport].includes(m.id))

/** A session as the boards count it. */
export interface BoardEntry {
  userId: string
  startedAt: number
  sport: SportGroup
  movingS: number
  distanceM: number
  kj: number
  tss: number | null
}

/** The feed's rides and friends' shared runs, swims and the rest, as the boards count them. */
export function boardEntries(rides: readonly FeedActivity[], sports: readonly SportShare[]): BoardEntry[] {
  return [
    ...rides.map((a) => ({ userId: a.userId, startedAt: a.startedAt, sport: 'ride' as const, movingS: a.movingS, distanceM: a.distanceM, kj: a.kj, tss: a.tss })),
    ...sports.map((s) => ({ userId: s.userId, startedAt: s.startedAt, sport: s.sport, movingS: s.movingS, distanceM: s.distanceM, kj: 0, tss: null })),
  ]
}

const NOUN: Record<BoardSport, [one: string, many: string]> = {
  all: ['session', 'sessions'],
  ride: ['ride', 'rides'],
  run: ['run', 'runs'],
  swim: ['swim', 'swims'],
  other: ['session', 'sessions'],
}

/** "3 runs". */
export const countWords = (n: number, sport: BoardSport): string => `${n} ${NOUN[sport][n === 1 ? 0 : 1]}`

/** With every sport together, how many of each: "2 rides · 1 run · 3 other"; null with nothing. */
export function mixWords(counts: Record<SportGroup, number>): string | null {
  const parts = SPORT_GROUPS.filter((g) => counts[g] > 0).map((g) => (g === 'other' ? `${counts[g]} other` : countWords(counts[g], g)))
  return parts.length > 0 ? parts.join(' · ') : null
}

export interface BoardRow {
  rider: Rider
  /** Seconds, sessions, metres, kJ, TSS, or W/kg; null for no FTP or weight. */
  value: number | null
  /** Sessions counted, and how many of each sport. */
  sessions: number
  counts: Record<SportGroup, number>
  rank: number
}

export function periodWindow(period: BoardPeriod, now: number): { from: number; to: number } {
  return period === 'week' ? { from: weekStart(now), to: weekStart(now) + 7 * 86_400_000 } : { from: monthStart(now), to: nextMonthStart(now) }
}

const inWindow = (a: { startedAt: number }, from: number, to: number) => a.startedAt >= from && a.startedAt < to

const total = (acts: BoardEntry[], metric: Exclude<BoardMetric, 'wkg'>): number =>
  acts.reduce((sum, a) => sum + (metric === 'time' ? a.movingS : metric === 'sessions' ? 1 : metric === 'distance' ? a.distanceM : metric === 'kj' ? a.kj : (a.tss ?? 0)), 0)

/**
 * Everyone, ranked: totals over the window of one sport, or all of them,
 * for time, sessions, distance, work and training load; current FTP per kilo for W/kg. Riders with nothing to show
 * come last, unranked by value but still listed, so the board shows everyone.
 */
export function leaderboard(riders: readonly Rider[], entries: readonly BoardEntry[], sport: BoardSport, metric: BoardMetric, from: number, to: number): BoardRow[] {
  const rows = riders.map((rider) => {
    const mine = entries.filter((a) => a.userId === rider.userId && (sport === 'all' || a.sport === sport) && inWindow(a, from, to))
    const counts: Record<SportGroup, number> = { ride: 0, run: 0, swim: 0, other: 0 }
    for (const a of mine) counts[a.sport]++
    const value = metric === 'wkg' ? (rider.ftpW && rider.weightKg ? rider.ftpW / rider.weightKg : null) : total(mine, metric)
    return { rider, value, sessions: mine.length, counts, rank: 0 }
  })
  rows.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.rider.name.localeCompare(b.rider.name))
  let rank = 0
  let prev: number | null | undefined
  rows.forEach((r, i) => {
    if (r.value !== prev) rank = i + 1
    prev = r.value
    r.rank = r.value === null || r.value === 0 ? 0 : rank
  })
  return rows
}

// ---- monthly challenges ----------------------------------------------------------

export type ChallengeKind = 'distance' | 'time' | 'climb'

export interface Challenge {
  /** '2026-12:distance', as the cloud keeps it. */
  id: string
  month: string
  kind: ChallengeKind
  title: string
  blurb: string
  /** Metres, seconds or metres climbed. */
  goal: number
}

const CHALLENGES: { kind: ChallengeKind; title: string; blurb: string; goal: number }[] = [
  { kind: 'distance', title: '500 km', blurb: 'Ride 500 km this month.', goal: 500_000 },
  { kind: 'time', title: '20 hours', blurb: 'Spend 20 hours in the saddle this month.', goal: 20 * 3600 },
  { kind: 'climb', title: 'Everest', blurb: 'Climb 8,849 m this month, the height of Everest.', goal: 8_849 },
]

export function challengesFor(month: string): Challenge[] {
  return CHALLENGES.map((c) => ({ ...c, id: `${month}:${c.kind}`, month }))
}

/** How far a rider got towards a challenge, from their rides that month. */
export function challengeProgress(c: Challenge, activities: readonly FeedActivity[], userId: string): number {
  const from = monthOfKey(c.month)
  const to = nextMonthStart(from)
  return activities
    .filter((a) => a.userId === userId && inWindow(a, from, to))
    .reduce((sum, a) => sum + (c.kind === 'distance' ? a.distanceM : c.kind === 'time' ? a.movingS : (a.climbM ?? 0)), 0)
}

/** Whole days left in the challenge's month, today included. */
export function daysLeft(c: Challenge, now: number): number {
  return Math.max(0, Math.ceil((nextMonthStart(monthOfKey(c.month)) - now) / 86_400_000))
}

/** 'just now', '5 min ago', '3 h ago', 'yesterday', '4 days ago', then the date. */
export function timeAgo(ms: number, now: number): string {
  const s = Math.max(0, (now - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** 'ABCD-EFGH' */
export const formatFriendCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code)
