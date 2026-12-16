// A rider's profile card: what friends see when they open the rider's
// profile. The rider's own device works it out from its whole History (rides
// only go up to the feed for five weeks) and puts it up with the profile.
// What goes follows Settings → Community: the card only goes at all with
// "Show my awards and totals", the power curve only with "The whole ride",
// and the next race only with "My next race".
import type { EarnedAward } from '../awards/evaluate'
import type { PmcRow } from '../metrics/pmc'
import { dateKey } from '../workout/schedule'
import type { RideExtras } from './extras'
import { cleanText } from './filter'
import type { WrappedSummary } from './wrapped'

export const CARD_VERSION = 1
/** The database refuses a card whose jsonb text is bigger than this, in UTF-8 bytes (supabase/migrations/*_community_profiles.sql). */
export const CARD_DB_BYTES = 98_304
/** What a card is cut down to, as the database counts it (jsonbBytes), leaving a margin under CARD_DB_BYTES. */
export const CARD_MAX_BYTES = 94_000
export const CURVE_DURATIONS = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600] as const
export const YEAR_DAYS = 53 * 7
export const FORM_DAYS = 90
/** Which sports a day in the year of squares had, as bits in `year.sports`. */
export const SPORT_BIT = { ride: 1, run: 2, swim: 4, other: 8 } as const

export interface PassportEntry {
  courseId: string
  name: string
  kind: 'drop' | 'grand'
  lengthM: number
  progressM: number
  finishedAt: number | null
  /** Milestones passed. */
  stamps: number
}

export interface HillTime {
  courseId: string
  climbId: string
  seconds: number
  at: number
}

export interface ProfileCard {
  v: typeof CARD_VERSION
  updatedAt: number
  /** The first real ride. */
  since: number | null
  totals: { rides: number; distanceM: number; climbM: number; movingS: number; kj: number; longestM: number; longestS: number }
  /** Hours in the last 365 days by sport. */
  sports: { ride: number; run: number; swim: number; other: number }
  /**
   * Training load each day for 53 weeks, every sport, oldest first, starting on a Monday (`from`, YYYY-MM-DD), which
   * sports each day had (SPORT_BIT; cards from 1.8.0 don't have it), and the minutes trained (moving time, every sport;
   * cards from before 2.0 don't have it).
   */
  year: { from: string; load: number[]; sports?: number[]; minutes?: number[] } | null
  /** Best power at CURVE_DURATIONS over the last 365 days; null when not shared. */
  curve: { s: number; w: number }[] | null
  /** Fitness (CTL) and fatigue (ATL) for the last 90 days, from `from`. */
  form: { from: string; ctl: number[]; atl: number[] } | null
  /** Training levels, 1–10 per category (core/progression). */
  levels: Record<string, number> | null
  coach: { id: string; name: string } | null
  passport: PassportEntry[]
  awards: EarnedAward[]
  /** Up to three award ids the rider put at the front of their trophy case. */
  pinned: string[]
  race: { name: string; date: string; priority: 'A' | 'B' | 'C' } | null
  /** The year in review, every ride counted (rides synced from intervals.icu while the rider shares them). */
  wrapped: WrappedSummary | null
  /** The same year, rides ridden in CrankHog only; missing when that's every ride (and from cards before it). */
  wrappedOwn?: WrappedSummary | null
  /** The rider's best time up each journey climb: the Hog of the hill board. */
  hills: HillTime[]
  /**
   * Friends may see the rider's Hogbucks meter (hogbucks_card checks it): only while the rider shares heart rate, since
   * the meter beside the minutes above would give their effort away. Missing on cards before Hogbucks.
   */
  meter?: boolean
  /**
   * "Includes data from Garmin Forerunner 965.": the card's totals, year, form or awards counted activities from Garmin
   * Connect (Garmin's brand rules: credit Garmin and the device wherever its data shows). Missing when none.
   */
  garmin?: string
  /**
   * Which rides that went up as totals only the profile's Activities tab lists (Settings → Community, `activityList`):
   * missing on cards from before the tab, which list both.
   */
  list?: { synced: boolean; older: boolean }
}

export interface CardRide {
  startedAt: number
  movingS: number
  distanceM: number
  elevationGainM: number | null
  kj: number
  mmp: readonly { durationS: number; watts: number }[]
  extras?: RideExtras
}

export interface CardInput {
  now: number
  /** When the rider made their account, ms: "Riding with CrankHog since" (their first ride's day without one). */
  joinedAt?: number | null
  /** Real rides (not simulated), any order. */
  rides: readonly CardRide[]
  /** Other sports in the last 365 days. */
  activities: readonly { startedAt: number; group: 'run' | 'swim' | 'other'; movingS: number }[]
  /** One row per day up to today (core/metrics/pmc), at least YEAR_DAYS long for the full year. */
  pmc: readonly PmcRow[]
  levels: Record<string, number> | null
  coach: { id: string; name: string } | null
  passport: readonly PassportEntry[]
  awards: readonly EarnedAward[]
  pinned: readonly string[]
  race: ProfileCard['race']
  wrapped: WrappedSummary | null
  /** The year in review with only rides ridden in CrankHog, when that differs. */
  wrappedOwn?: WrappedSummary | null
  /** Settings → Community: the whole ride (the power curve goes with it). */
  shareCurve: boolean
  /** Settings → Community: heart rate, which the Hogbucks meter would give away (`meter`). */
  shareHeartRate?: boolean
  /** The credit line when anything on the card came from Garmin Connect (core/sport/garmin-activity.ts `garminDataLine`). */
  garmin?: string
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function buildProfileCard(i: CardInput): ProfileCard {
  const rides = [...i.rides].sort((a, b) => a.startedAt - b.startedAt)
  const yearAgo = i.now - 365 * 86_400_000
  const recent = rides.filter((r) => r.startedAt >= yearAgo)

  const totals = rides.reduce(
    (t, r) => ({
      rides: t.rides + 1,
      distanceM: t.distanceM + r.distanceM,
      climbM: t.climbM + (r.elevationGainM ?? 0),
      movingS: t.movingS + r.movingS,
      kj: t.kj + r.kj,
      longestM: Math.max(t.longestM, r.distanceM),
      longestS: Math.max(t.longestS, r.movingS),
    }),
    { rides: 0, distanceM: 0, climbM: 0, movingS: 0, kj: 0, longestM: 0, longestS: 0 },
  )

  const hours = (s: number) => r1(s / 3600)
  const sports = { ride: hours(recent.reduce((s, r) => s + r.movingS, 0)), run: 0, swim: 0, other: 0 }
  for (const a of i.activities) if (a.startedAt >= yearAgo) sports[a.group] = r1(sports[a.group] + a.movingS / 3600)

  // the year of squares starts on the Monday 52 weeks before this week's
  let year: ProfileCard['year'] = null
  if (i.pmc.length > 0) {
    const today = i.pmc.at(-1)!.date
    const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7 // 0 = Monday
    const take = Math.min(i.pmc.length, YEAR_DAYS - 6 + dow)
    const rows = i.pmc.slice(-take)
    // the PMC's days are local calendar dates (core/sport/daily-load.ts), so these line up with it
    const bits = new Map<string, number>()
    const seconds = new Map<string, number>()
    const mark = (at: number, bit: number, movingS: number) => {
      const day = dateKey(at)
      bits.set(day, (bits.get(day) ?? 0) | bit)
      seconds.set(day, (seconds.get(day) ?? 0) + Math.max(0, movingS))
    }
    for (const r of rides) mark(r.startedAt, SPORT_BIT.ride, r.movingS)
    for (const a of i.activities) mark(a.startedAt, SPORT_BIT[a.group], a.movingS)
    year = {
      from: rows[0]!.date,
      load: rows.map((r) => Math.max(0, Math.min(999, Math.round(r.tss)))),
      sports: rows.map((r) => bits.get(r.date) ?? 0),
      minutes: rows.map((r) => Math.min(1440, Math.round((seconds.get(r.date) ?? 0) / 60))),
    }
  }

  let curve: ProfileCard['curve'] = null
  if (i.shareCurve) {
    const best = new Map<number, number>()
    for (const r of recent) for (const m of r.mmp) if ((CURVE_DURATIONS as readonly number[]).includes(m.durationS)) best.set(m.durationS, Math.max(best.get(m.durationS) ?? 0, m.watts))
    const pts = CURVE_DURATIONS.filter((s) => best.has(s)).map((s) => ({ s, w: Math.round(best.get(s)!) }))
    curve = pts.length > 0 ? pts : null
  }

  const formRows = i.pmc.slice(-FORM_DAYS)
  const form = formRows.length > 0 ? { from: formRows[0]!.date, ctl: formRows.map((r) => r1(r.ctl)), atl: formRows.map((r) => r1(r.atl)) } : null

  const hills = new Map<string, HillTime>()
  for (const r of rides) {
    for (const c of r.extras?.climbs ?? []) {
      if (c.courseId.startsWith('route:')) continue
      const k = `${c.courseId}|${c.climbId}`
      const had = hills.get(k)
      if (!had || c.seconds < had.seconds) hills.set(k, { courseId: c.courseId, climbId: c.climbId, seconds: Math.round(c.seconds), at: r.startedAt })
    }
  }

  const card: ProfileCard = {
    v: CARD_VERSION,
    updatedAt: i.now,
    // the account's day, never the oldest ride: synced outdoor rides go back to before they used CrankHog
    since: i.joinedAt ?? rides[0]?.startedAt ?? null,
    totals: { ...totals, distanceM: Math.round(totals.distanceM), climbM: Math.round(totals.climbM), movingS: Math.round(totals.movingS), kj: Math.round(totals.kj), longestM: Math.round(totals.longestM), longestS: Math.round(totals.longestS) },
    sports,
    year,
    curve,
    form,
    levels: i.levels,
    coach: i.coach ? { id: i.coach.id.slice(0, 80), name: cleanText(i.coach.name.slice(0, 60)) } : null,
    passport: i.passport
      .filter((p) => !p.courseId.startsWith('route:'))
      .slice(0, 60)
      .map((p) => ({ ...p, name: cleanText(p.name.slice(0, 80)) })),
    // a journey award's label is the journey's name as the rider's library keeps it
    awards: [...i.awards].slice(0, 400).map((a) => (a.label ? { ...a, label: cleanText(a.label.slice(0, 80)) } : a)),
    pinned: i.pinned.filter((id) => i.awards.some((a) => a.id === id)).slice(0, 3),
    race: i.race ? { ...i.race, name: cleanText(i.race.name.slice(0, 80)) } : null,
    wrapped: i.wrapped ? cleanWrapped(i.wrapped) : null,
    ...(i.wrapped && i.wrappedOwn ? { wrappedOwn: cleanWrapped(i.wrappedOwn) } : {}),
    hills: [...hills.values()].slice(0, 200),
    ...(i.shareHeartRate ? { meter: true } : {}),
    ...(i.garmin ? { garmin: cleanText(i.garmin.slice(0, 120)) } : {}),
  }
  return fitCard(card)
}

/** Wrapped's ride titles, journeys and coach as friends get them: with listed words masked. */
function cleanWrapped(w: WrappedSummary): WrappedSummary {
  return {
    ...w,
    longest: w.longest ? { ...w.longest, name: cleanText(String(w.longest.name)) } : null,
    biggestClimb: w.biggestClimb ? { ...w.biggestClimb, name: cleanText(String(w.biggestClimb.name)) } : null,
    journeysFinished: Array.isArray(w.journeysFinished) ? w.journeysFinished.map((n) => cleanText(String(n))) : [],
    coach: typeof w.coach === 'string' ? cleanText(w.coach) : null,
  }
}

/**
 * The size the database checks a JSON value against: its jsonb text, which
 * puts a space after every ',' and ':' between items, in UTF-8 bytes.
 * JSON.stringify's length counts neither the spaces nor the extra bytes of
 * anything beyond ASCII.
 */
export function jsonbBytes(value: unknown): number {
  const s = JSON.stringify(value) ?? 'null'
  let bytes = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff) {
      // a pair of surrogates: one character, four bytes
      bytes += 4
      i++
      continue
    }
    bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : 3
    if (inString) {
      if (escaped) escaped = false
      else if (c === 0x5c) escaped = true
      else if (c === 0x22) inString = false
    } else if (c === 0x22) inString = true
    else if (c === 0x2c || c === 0x3a) bytes += 1
  }
  return bytes
}

/** Keeps a card under the database's limit, dropping the bulkiest extras first. */
export function fitCard(card: ProfileCard): ProfileCard {
  const size = jsonbBytes
  let c = card
  if (size(c) <= CARD_MAX_BYTES) return c
  // the CrankHog-only year first, then the year itself
  c = { ...c, wrappedOwn: null }
  if (size(c) <= CARD_MAX_BYTES) return c
  c = { ...c, wrapped: null }
  if (size(c) <= CARD_MAX_BYTES) return c
  c = { ...c, hills: c.hills.slice(0, 50), passport: c.passport.slice(0, 25) }
  if (size(c) <= CARD_MAX_BYTES) return c
  return { ...c, awards: c.awards.slice(-150), year: null }
}

// ---- reading a card -------------------------------------------------------------------------

/** How the rider is going, from fitness and fatigue: what the form gauge says. */
export function formWord(ctl: number, atl: number): { word: 'Fresh' | 'Building' | 'Steady' | 'Cooked'; tsb: number } {
  const tsb = ctl - atl
  if (tsb > 5) return { word: 'Fresh', tsb }
  if (tsb >= -10) return { word: 'Steady', tsb }
  if (tsb >= -30) return { word: 'Building', tsb }
  return { word: 'Cooked', tsb }
}

/** Lifetime totals as things people can picture. */
export function funFacts(t: Pick<ProfileCard['totals'], 'distanceM' | 'climbM' | 'kj'>): { everests: number; earthLaps: number; moonShare: number; pizzas: number; houseDays: number } {
  return {
    everests: t.climbM / 8_849,
    earthLaps: t.distanceM / 40_075_000,
    moonShare: t.distanceM / 384_400_000,
    // a ride's kilojoules of work come to about the same number of kilocalories burned; a margherita is about 1,100 kcal (as Wrapped counts it)
    pizzas: t.kj / 1_100,
    // an average American home uses about 29 kWh a day
    houseDays: t.kj / (29 * 3_600),
  }
}

/** A card from the cloud, checked enough to draw: anything malformed is null. */
/** Days in the year of squares with training, with a ride, and with other sports only (null on a card without `sports`). */
export function yearDays(year: NonNullable<ProfileCard['year']>): { days: number; rideDays: number | null; otherDays: number | null } {
  const { load, sports } = year
  const trained = load.map((v, i) => v > 0 || (sports?.[i] ?? 0) > 0)
  const days = trained.filter(Boolean).length
  if (!sports) return { days, rideDays: null, otherDays: null }
  const rideDays = trained.filter((t, i) => t && (sports[i]! & SPORT_BIT.ride) !== 0).length
  return { days, rideDays, otherDays: days - rideDays }
}

function readYear(y: unknown): ProfileCard['year'] {
  if (!y || typeof y !== 'object') return null
  const { from, load, sports, minutes } = y as { from?: unknown; load?: unknown; sports?: unknown; minutes?: unknown }
  if (typeof from !== 'string' || !Array.isArray(load)) return null
  const loads = load.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0))
  // each of the newer lists only when it lines up with the days
  const sameLength = (xs: unknown): xs is unknown[] => Array.isArray(xs) && xs.length === loads.length
  return {
    from,
    load: loads,
    ...(sameLength(sports) ? { sports: sports.map((v) => (typeof v === 'number' && Number.isInteger(v) ? v & 15 : 0)) } : {}),
    ...(sameLength(minutes) ? { minutes: minutes.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1440, Math.round(v))) : 0)) } : {}),
  }
}

export function readCard(raw: unknown): ProfileCard | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<ProfileCard>
  if (c.v !== CARD_VERSION || !c.totals || typeof c.totals.distanceM !== 'number') return null
  return {
    ...(c as ProfileCard),
    awards: Array.isArray(c.awards)
      ? c.awards.filter((a) => a && typeof a.id === 'string' && typeof a.at === 'number').map((a) => (a.label === undefined ? a : { ...a, label: cleanText(String(a.label)) }))
      : [],
    pinned: Array.isArray(c.pinned) ? c.pinned.filter((p) => typeof p === 'string') : [],
    year: readYear(c.year),
    passport: Array.isArray(c.passport) ? c.passport.filter((p) => p && typeof p.courseId === 'string').map((p) => ({ ...p, name: cleanText(String(p.name ?? '')) })) : [],
    hills: Array.isArray(c.hills) ? c.hills : [],
    race: c.race && typeof c.race.name === 'string' ? { ...c.race, name: cleanText(c.race.name) } : null,
    coach: c.coach && typeof c.coach.name === 'string' ? { ...c.coach, name: cleanText(c.coach.name) } : null,
    wrapped: c.wrapped && typeof c.wrapped === 'object' ? cleanWrapped(c.wrapped) : null,
    wrappedOwn: c.wrapped && c.wrappedOwn && typeof c.wrappedOwn === 'object' ? cleanWrapped(c.wrappedOwn) : null,
    ...(typeof c.garmin === 'string' && /^Includes data from Garmin/.test(c.garmin) ? { garmin: cleanText(c.garmin.slice(0, 120)) } : { garmin: undefined }),
    // only ever two switches, whatever else a card carries there
    list: c.list && typeof c.list === 'object' ? { synced: c.list.synced !== false, older: c.list.older !== false } : undefined,
  }
}
