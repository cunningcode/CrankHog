// A rider's activities, as their profile's Activities tab lists them (as Strava's
// profile does): every ride they've shared (`activities`, the feed's rows, and
// the ones that went up as totals only, as the rider allows: `hiddenKinds`) and
// every Garmin run, swim and the rest (`sport_shares`), newest first, a page at a
// time, by sport, grouped by month. Friends already read all of these rows (the
// feed reads five weeks of them); this pages back through the rest.
import { GARMIN_RIDE_PREFIX, OLDER_RIDE_KIND, SYNCED_RIDE_KIND, TOTALS_ONLY_KINDS, type FeedActivity } from './activity'
import { GARMIN_KIND, type SportShare } from './garmin-share'
import { garminCredit } from '../sport/garmin-activity'

/** Which sport the list shows: everything, rides (the feed's rows) or one of Garmin's other sports. */
export const ACTIVITY_FILTERS = ['all', 'ride', 'run', 'swim', 'other'] as const
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number]

export type ActivitySport = Exclude<ActivityFilter, 'all'>

/** The rides that go up as their totals only, which a rider may keep off their list: synced from elsewhere, and older. */
export const TOTALS_KINDS = [SYNCED_RIDE_KIND, OLDER_RIDE_KIND] as const
export type TotalsKind = (typeof TOTALS_KINDS)[number]

/**
 * Which totals-only rides a rider's list leaves out (December 2026, Ray: "put them in, let users opt out"): what they
 * turned off in Settings → Community (`activityList`, on their profile card), and both while their card is down
 * ("Show my awards and totals" off: they keep their totals to themselves). A card from before the switches lists both.
 * Either way those rides still count on the boards and in crew hours.
 */
export function hiddenKinds(card: { list?: { synced: boolean; older: boolean } } | null): TotalsKind[] {
  if (!card) return [...TOTALS_KINDS]
  const l = card.list ?? { synced: true, older: true }
  return TOTALS_KINDS.filter((k) => (k === SYNCED_RIDE_KIND ? !l.synced : !l.older))
}

/** Where an activity's page is, when it has one a friend may open. */
export type ActivityPage =
  /** CrankHog's ride page for friends (`/community/ride/$activityId`). */
  | { to: 'ride'; activityId: string }
  /** The rider's own ride in History (`/history/$rideId`): their own list opens their own ride. */
  | { to: 'history'; rideId: string }
  /** A Garmin activity's page (`/community/garmin/$activityId`), a ride by its feed card, anything else `t=sport`. */
  | { to: 'garmin'; activityId: string; sport: boolean }

/** One line of the list. */
export interface RiderActivity {
  /** Unique across both tables: the row's own id, prefixed by where it's from. */
  key: string
  userId: string
  startedAt: number
  /** Its title: a Garmin activity's without the device, which goes under it as `credit`. */
  name: string
  /** "Garmin Forerunner 265" under a Garmin activity's title, as Garmin's brand rules ask; null on CrankHog's own rides. */
  credit: string | null
  sport: ActivitySport
  movingS: number
  distanceM: number
  climbM: number | null
  /** A ride's average power, where the rider shares it. */
  avgPower: number | null
  /** Only its totals went up (synced from elsewhere, or older than the feed): no page, no power, no kudos. */
  totalsOnly: boolean
  page: ActivityPage | null
  /** Kudos and comments on it; null where there's no card to give them on (totals). */
  kudos: number | null
  comments: number | null
}

/** A page of the list and where the next one starts (null: that was all of it). */
export interface ActivitiesPage {
  items: RiderActivity[]
  /** Ask for the next page with `before` this: activities that started before it. */
  before: number | null
}

export const ACTIVITIES_PAGE = 30

/**
 * A Garmin activity's title and credit, from its name. Its row is named "Run · Garmin Forerunner 265" (garmin-share.ts
 * garminShareName; `sport_shares` names are set by the database the same way), the device after the dot, as the friend's
 * Garmin page reads it; a name without one is credited to Garmin alone, so no Garmin row ever goes uncredited.
 */
export function garminTitle(name: string): { title: string; credit: string } {
  const i = name.indexOf(' · Garmin')
  if (i > 0) return { title: name.slice(0, i), credit: garminCredit(name.slice(i + 3)) }
  return { title: name, credit: garminCredit(null) }
}

/** A run's, swim's or other session's title and credit: Garmin's as garminTitle has it, one the rider logged with none (its name says no Garmin). */
export function sportTitle(name: string): { title: string; credit: string | null } {
  return name.includes(' · Garmin') ? garminTitle(name) : { title: name, credit: null }
}

/** A ride's line. `mine`: the rider's own list, where their own rides open in History. */
export function rideLine(a: FeedActivity, mine: boolean, social?: { kudos: number; comments: number }): RiderActivity {
  const totalsOnly = TOTALS_ONLY_KINDS.includes(a.kind)
  const garmin = a.kind === GARMIN_KIND
  // a Garmin ride's card, or its totals ("Ride · Garmin Edge 840", under its garmin-… id): credited either way
  const named = garmin || a.rideId.startsWith(GARMIN_RIDE_PREFIX) ? garminTitle(a.name) : { title: a.name, credit: null }
  const page: ActivityPage | null = totalsOnly
    ? null
    : garmin
      ? a.hasStreams
        ? { to: 'garmin', activityId: a.id, sport: false }
        : null
      : mine
        ? { to: 'history', rideId: a.rideId }
        : a.hasDetail
          ? { to: 'ride', activityId: a.id }
          : null
  return {
    key: `ride:${a.id}`,
    userId: a.userId,
    startedAt: a.startedAt,
    name: named.title,
    credit: named.credit,
    sport: 'ride',
    movingS: a.movingS,
    distanceM: a.distanceM,
    climbM: a.climbM,
    avgPower: totalsOnly ? null : a.avgPower,
    totalsOnly,
    page,
    kudos: totalsOnly ? null : (social?.kudos ?? 0),
    comments: totalsOnly ? null : (social?.comments ?? 0),
  }
}

/** A run's, swim's or other sport's line, from Garmin or logged by the rider. */
export function sportLine(s: SportShare, social?: { kudos: number; comments: number }): RiderActivity {
  const named = sportTitle(s.name)
  return {
    key: `sport:${s.id}`,
    userId: s.userId,
    startedAt: s.startedAt,
    name: named.title,
    credit: named.credit,
    sport: s.sport,
    movingS: s.movingS,
    distanceM: s.distanceM,
    climbM: s.climbM,
    avgPower: null,
    totalsOnly: false,
    page: s.hasPage ? { to: 'garmin', activityId: s.id, sport: true } : null,
    kudos: social?.kudos ?? 0,
    comments: social?.comments ?? 0,
  }
}

/** Which tables a filter reads. */
export const readsRides = (f: ActivityFilter): boolean => f === 'all' || f === 'ride'
export const readsSports = (f: ActivityFilter): boolean => f !== 'ride'

/**
 * A page from what the tables gave, each asked for `limit + 1` activities that started before the cursor, newest first
 * (`pageAsk`): the page is the newest `limit` of them all, and anything over says there's more.
 *
 * The next page starts where this one stops. A table's unread rows are no newer than the extra one it gave, so the only
 * activities the next page could miss or repeat are ones at the very millisecond this page stops at; when one left over
 * shares it, the page stops short of that millisecond and the next one starts with all of them.
 */
export function pageOf<T extends { key: string; startedAt: number }>(given: readonly T[], limit: number): { items: T[]; before: number | null } {
  const all = [...given].sort((a, b) => b.startedAt - a.startedAt || a.key.localeCompare(b.key))
  const items = all.slice(0, limit)
  const left = all.slice(limit)
  if (left.length === 0 || items.length === 0) return { items, before: null }
  const t = items.at(-1)!.startedAt
  if (left[0]!.startedAt === t) {
    const sure = items.filter((x) => x.startedAt > t)
    // (a whole page in one millisecond can't happen; if it did, list it and move on rather than stall)
    if (sure.length > 0) return { items: sure, before: t + 1 }
  }
  return { items, before: t }
}

/** How many rows to ask each table for, for a page of `limit`. */
export const pageAsk = (limit: number): number => limit + 1

/** A month of the list, with its totals once the whole month is in. */
export interface MonthGroup {
  /** `YYYY-MM` on the reader's clock. */
  key: string
  /** The month's first instant on the reader's clock, for its heading. */
  start: number
  items: RiderActivity[]
  /** The month's totals; null while older pages may still add to it. */
  totals: { count: number; movingS: number; distanceM: number; climbM: number } | null
}

const monthKey = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/**
 * The list by month, newest first. `complete`: every page is in (no `before`), so the oldest month is whole too;
 * otherwise only months the list has gone past are, and the oldest month waits for its totals.
 */
export function byMonth(items: readonly RiderActivity[], complete: boolean): MonthGroup[] {
  const groups: MonthGroup[] = []
  for (const x of items) {
    const key = monthKey(x.startedAt)
    let g = groups.at(-1)
    if (!g || g.key !== key) {
      const d = new Date(x.startedAt)
      g = { key, start: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), items: [], totals: null }
      groups.push(g)
    }
    g.items.push(x)
  }
  groups.forEach((g, i) => {
    if (i < groups.length - 1 || complete)
      g.totals = {
        count: g.items.length,
        movingS: g.items.reduce((s, x) => s + x.movingS, 0),
        distanceM: g.items.reduce((s, x) => s + x.distanceM, 0),
        climbM: g.items.reduce((s, x) => s + (x.climbM ?? 0), 0),
      }
  })
  return groups
}

/** Adds a page to what's listed, keeping each activity once, newest first. */
export function withPage(listed: readonly RiderActivity[], page: readonly RiderActivity[]): RiderActivity[] {
  const seen = new Set(listed.map((x) => x.key))
  return [...listed, ...page.filter((x) => !seen.has(x.key))].sort((a, b) => b.startedAt - a.startedAt || a.key.localeCompare(b.key))
}
