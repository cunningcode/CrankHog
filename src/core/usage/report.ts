// The admin page's report (supabase/migrations/*_usage_admin.sql `usage_report`), read from the database's JSON and
// put into words and series the page draws. Pure, so the sums are tested here, not by looking at the page.

import { GAME_EVENT_WORDS, GAME_PROP_WORDS, GAME_SCREENS } from '@game/core'
import type { USAGE_EVENTS, UsageName } from './usage-events'

export interface Overview {
  /** Every account, counted or not (a number only). */
  accounts: number
  /** Riders who count: an app with the switch asked, and it's on. */
  riders: number
  new30d: number
  active1d: number
  active7d: number
  active30d: number
  statsOff: number
  wallets: number
  spenders30d: number
  itemsOwned: number
  dares30d: number
  watchers30d: number
  cheers30d: number
}

export interface DailyRow {
  day: string
  riders: number
  mac: number
  web: number
  iphone: number
  sittings: number
  screens: number
  events: number
}

export interface VersionRow {
  platform: string
  version: string | null
  riders: number
}

export interface SittingRow {
  platform: string
  sittings: number
  medianMinutes: number | null
  p90Minutes: number | null
  avgScreens: number | null
}

export interface ScreenRow {
  screen: string
  tab: string | null
  riders7d: number
  visits7d: number
  riders30d: number
  visits30d: number
}

export interface EventRow {
  name: string
  riders7d: number
  events7d: number
  riders30d: number
  events30d: number
  lastAt: number | null
}

export interface PropRow {
  name: string
  key: string
  value: string
  riders30d: number
  events30d: number
}

export interface HogbucksWeekRow {
  week: string
  kind: string
  riders: number
  entries: number
  hogbucks: number
}

export interface SpendRow {
  item: string
  kind: string
  riders: number
  times: number
  hogbucks: number
  times30d: number
}

export interface ShopRow {
  item: string
  price: number | null
  owners: number
  buys: number
  lookers30d: number
}

export interface WornRow {
  slot: string
  item: string
  riders: number
}

export interface DareRow {
  week: string
  item: string
  status: string
  dares: number
  doubles: number
  senders: number
  ridersDared: number
  staked: number
}

export interface WatchRow {
  week: string
  joins: number
  watchers: number
  medianMinutes: number | null
  cheers: number
  cheerers: number
}

export interface CoachRow {
  coach: string
  /** Riders whose coach it is now (their app's last opening, 30 days). */
  riders: number
  chatters30d: number
  messages30d: number
}

/** A service riders have connected to their account (stats.connections): how many have it now, and since 30 days ago. */
export interface ConnectionRow {
  service: string
  riders: number
  /** Null where the database keeps no date for it. */
  new30d: number | null
}

export interface UsageReport {
  at: number
  overview: Overview
  daily: DailyRow[]
  versions: VersionRow[]
  sittings: SittingRow[]
  screens: ScreenRow[]
  events: EventRow[]
  coaches: CoachRow[]
  /** Accounts the reports leave out: switched off, or on an app without the switch. */
  notCounted: number
  props: PropRow[]
  /** Empty until the database has the view (a report from before it). */
  connections: ConnectionRow[]
  rides: { rides: number; medianMinutes: number | null; p90Minutes: number | null }
  hogbucksWeekly: HogbucksWeekRow[]
  hogbucks30d: { earned: number; spent: number; inBank: number }
  spending: SpendRow[]
  shop: ShopRow[]
  worn: WornRow[]
  dares: DareRow[]
  watch: WatchRow[]
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : [])
/** A count: anything that isn't a finite number is 0 (a count of nothing). */
const n = (v: unknown): number => {
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) ? x : 0
}
/** A measurement: missing stays missing, never 0. */
const maybe = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}
const s = (v: unknown): string => (typeof v === 'string' ? v : '')
const sOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const time = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}

/** The report as the page uses it; null when there's none (not an admin, or not a report at all). */
export function readReport(raw: unknown): UsageReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Obj
  const at = time(r.at)
  if (at === null) return null
  const o = obj(r.overview)
  const rides = obj(r.rides)
  const hb = obj(r.hogbucks_30d)
  return {
    at,
    overview: {
      accounts: n(o.accounts),
      riders: n(o.riders),
      new30d: n(o.new_30d),
      active1d: n(o.active_1d),
      active7d: n(o.active_7d),
      active30d: n(o.active_30d),
      statsOff: n(o.stats_off),
      wallets: n(o.hogbucks_wallets),
      spenders30d: n(o.spenders_30d),
      itemsOwned: n(o.items_owned),
      dares30d: n(o.dares_30d),
      watchers30d: n(o.watchers_30d),
      cheers30d: n(o.cheers_30d),
    },
    daily: rows(r.daily).map((d) => ({ day: s(d.day), riders: n(d.riders), mac: n(d.mac), web: n(d.web), iphone: n(d.iphone), sittings: n(d.sittings), screens: n(d.screens), events: n(d.events) })),
    versions: rows(r.versions).map((v) => ({ platform: s(v.platform), version: sOrNull(v.version), riders: n(v.riders) })),
    sittings: rows(r.sittings).map((x) => ({ platform: s(x.platform), sittings: n(x.sittings), medianMinutes: maybe(x.median_minutes), p90Minutes: maybe(x.p90_minutes), avgScreens: maybe(x.avg_screens) })),
    screens: rows(r.screens).map((x) => ({ screen: s(x.screen), tab: sOrNull(x.tab), riders7d: n(x.riders_7d), visits7d: n(x.visits_7d), riders30d: n(x.riders_30d), visits30d: n(x.visits_30d) })),
    events: rows(r.events).map((x) => ({ name: s(x.name), riders7d: n(x.riders_7d), events7d: n(x.events_7d), riders30d: n(x.riders_30d), events30d: n(x.events_30d), lastAt: time(x.last_at) })),
    coaches: rows(r.coaches).map((x) => ({ coach: s(x.coach), riders: n(x.riders), chatters30d: n(x.chatters_30d), messages30d: n(x.messages_30d) })),
    notCounted: n(r.not_counted),
    props: rows(r.props).map((x) => ({ name: s(x.name), key: s(x.key), value: s(x.value), riders30d: n(x.riders_30d), events30d: n(x.events_30d) })),
    connections: rows(r.connections).map((x) => ({ service: s(x.service), riders: n(x.riders), new30d: maybe(x.new_30d) })),
    rides: { rides: n(rides.rides), medianMinutes: maybe(rides.median_minutes), p90Minutes: maybe(rides.p90_minutes) },
    hogbucksWeekly: rows(r.hogbucks_weekly).map((x) => ({ week: s(x.week), kind: s(x.kind), riders: n(x.riders), entries: n(x.entries), hogbucks: n(x.hogbucks) })),
    hogbucks30d: { earned: n(hb.earned), spent: n(hb.spent), inBank: n(hb.in_bank) },
    spending: rows(r.spending).map((x) => ({ item: s(x.item), kind: s(x.kind), riders: n(x.riders), times: n(x.times), hogbucks: n(x.hogbucks), times30d: n(x.times_30d) })),
    shop: rows(r.shop).map((x) => ({ item: s(x.item), price: maybe(x.price), owners: n(x.owners), buys: n(x.buys), lookers30d: n(x.lookers_30d) })),
    worn: rows(r.worn).map((x) => ({ slot: s(x.slot), item: s(x.item), riders: n(x.riders) })),
    dares: rows(r.dares).map((x) => ({ week: s(x.week), item: s(x.item), status: s(x.status), dares: n(x.dares), doubles: n(x.doubles), senders: n(x.senders), ridersDared: n(x.riders_dared), staked: n(x.staked) })),
    watch: rows(r.watch).map((x) => ({ week: s(x.week), joins: n(x.joins), watchers: n(x.watchers), medianMinutes: maybe(x.median_minutes), cheers: n(x.cheers), cheerers: n(x.cheerers) })),
  }
}

// Words --------------------------------------------------------------------------------------------------------------

const SCREENS: Record<string, string> = {
  '/': 'Home',
  '/ride': 'Ride',
  '/workouts': 'Workouts',
  '/builder': 'Workout builder',
  '/gym': 'Gym',
  '/routes': 'Routes',
  '/devices': 'Devices',
  '/history': 'History',
  '/history/$rideId': 'A saved ride',
  '/history/journey/$journeyId': 'A journey’s history',
  '/history/activity/$activityId': 'A Garmin activity',
  '/settings': 'Settings',
  '/calendar': 'Calendar',
  '/fitness': 'Fitness',
  '/coach': 'Coach chat',
  '/you': 'You',
  '/trough': 'Trough',
  '/wardrobe': 'Wardrobe (now the Locker)',
  '/pokehog': 'Hoggeymon',
  '/pokehog/campaign': 'Hoggeymon campaign',
  ...GAME_SCREENS,
  '/community': 'Community',
  '/community/ride/$activityId': 'A friend’s ride',
  '/community/garmin/$activityId': 'A friend’s Garmin activity',
  '/community/rider/$userId': 'A rider’s profile',
  '/community/watch/$userId': 'Watching a ride',
  '/community/crew/$crewId': 'A crew',
  '/community/join/$code': 'Joining a crew',
  '/community/add/$code': 'Opening a friend’s invite',
  '/community/wrapped': 'Year in review',
  '/admin': 'Admin',
}

const TABS: Record<string, string> = { hogbucks: 'Piggy bank', smack: 'Smack board', ftp: 'FTP', ai: 'AI', road: 'Your road', cloud: 'Your cloud' }

const sentence = (w: string): string => {
  const t = w.replace(/[-_]+/g, ' ').trim()
  return t ? t[0]!.toUpperCase() + t.slice(1) : t
}

/** A screen and its tab in words: "Community · Crews", "You · Piggy bank". */
export function screenLabel(screen: string, tab: string | null): string {
  const base = SCREENS[screen] ?? screen
  return tab ? `${base} · ${TABS[tab] ?? sentence(tab)}` : base
}

/** Every event in words. Typed by the events themselves, so a new one won't build until it has its words here. */
const EVENTS: Record<UsageName | 'watch.join' | 'watch.left' | 'watch.cheer', string> = {
  'app.open': 'Opened the app',
  screen: 'Opened a screen',
  'ride.start': 'Started a ride',
  'ride.end': 'Saved a ride',
  'ride.view': 'Changed the ride view',
  'ride.friends': 'Rode beside friends',
  'friends.invite': 'Invited a friend',
  'ride.shield': 'Put their shield up',
  'wardrobe.wear': 'Put something on',
  'shop.look': 'Looked at a shop item',
  'coach.chat': 'Messaged the coach',
  'coach.health': 'Answered about sharing Garmin or WHOOP with the coach',
  connect: 'Connected something',
  'whoop.connect': 'Connected WHOOP',
  'fuel.log': 'Logged their fuel',
  'gym.log': 'Finished a gym session',
  'load.warning': 'Was warned about their load',
  'load.seen': 'Pressed Got it on a load warning',
  'remote.start': 'Started the phone remote',
  'remote.shift': 'Shifted from the phone remote',
  'minihud.open': 'Opened the mini-HUD',
  'zones.source': 'Picked where zones come from',
  'nav.tabs': 'Changed the phone’s bottom row',
  ...GAME_EVENT_WORDS,
  'watch.join': 'Joined a watch-along',
  'watch.left': 'Left a watch-along',
  'watch.cheer': 'Cheered a rider they watched',
}

/** An event's name in words; one this build doesn't know shows as itself. */
export const eventLabel = (name: string): string => (Object.hasOwn(EVENTS, name) ? EVENTS[name as keyof typeof EVENTS] : name)

/** What each prop of each event says, as a heading; typed by the events' own props, as EVENTS is. */
const PROPS: { [N in UsageName]: Record<(typeof USAGE_EVENTS)[N][number], string> } = {
  'app.open': { coach: 'Coach at the opening' },
  screen: { screen: 'Screen', tab: 'Tab' },
  'ride.start': {
    view: 'Ride view',
    workout: 'Workout or free ride',
    course: 'Where they rode',
    journey: 'Journeys',
    flat: 'Flat courses',
    kind: 'Kind of ride',
    shifter: 'Shifter connected',
    mission: 'Hidden missions',
  },
  'ride.end': { min: 'Minutes' },
  'ride.friends': { n: 'Friends beside them' },
  'friends.invite': { how: 'Sent by' },
  'ride.view': { view: 'Changed to', made: 'On a ride with no real map' },
  'wardrobe.wear': { slot: 'Wardrobe slots', item: 'Things put on' },
  'shop.look': { item: 'Shop items opened' },
  'coach.chat': { coach: 'Coaches messaged', photo: 'Sent with a picture' },
  'coach.health': { source: 'Whose data', on: 'Allowed' },
  connect: { service: 'Services connected' },
  'whoop.connect': {},
  'fuel.log': {},
  'gym.log': {},
  'load.warning': { kinds: 'Load warnings shown' },
  'load.seen': { kinds: 'Load warnings put away' },
  'remote.start': {},
  'remote.shift': {},
  'minihud.open': {},
  'zones.source': { source: 'Heart-rate zones from' },
  'nav.tabs': { one: 'First tab', two: 'Second tab', three: 'Third tab' },
  'ride.shield': {},
  ...GAME_PROP_WORDS,
}

const SERVICES: Record<string, string> = {
  garmin: 'Garmin Connect',
  strava: 'Strava (web and iPhone)',
  whoop: 'WHOOP',
  'whoop-morning': 'WHOOP morning check-in',
  intervals: 'intervals.icu (web and iPhone)',
  claude: 'Claude on the web and phone',
  'claude-code': 'Claude Code',
  workouts: 'Other workout apps',
  'alerts-web': 'Friend alerts, browser',
  'alerts-iphone': 'Friend alerts, iPhone',
  texts: 'Friend ride texts',
  'ai-hosted': 'AI set up for you',
}
/** A service of `stats.connections` in words; one this build doesn't know shows as itself. */
export const serviceLabel = (id: string): string => SERVICES[id] ?? sentence(id)

const RIDE_KINDS: Record<string, string> = { free: 'Free ride', workout: 'Workout', route: 'Ride for time', 'ftp-test': 'FTP test' }
const COURSES: Record<string, string> = { journey: 'On a journey', route: 'On a route', scenery: 'Random scenery', flat: 'Flat' }
/** Where a ride was, in words. */
export const courseLabel = (v: string): string => COURSES[v] ?? sentence(v)

/** A prop's value in words where core knows it (yes/no, views, kinds of ride); the page names items, coaches and courses first. */
export function valueLabel(name: string, key: string, value: string): string {
  if (name === 'ride.start' && key === 'workout') return value === 'true' ? 'Workout' : 'Free ride'
  if (value === 'true') return 'Yes'
  if (value === 'false') return 'No'
  if (key === 'view') return viewLabel(value)
  if (key === 'kind') return RIDE_KINDS[value] ?? sentence(value)
  if (key === 'course') return courseLabel(value)
  if (key === 'service') return value === 'calendar' ? 'Plan around my calendar' : value === 'google' ? 'Google Calendar' : value === 'strava' ? 'Strava' : value === 'intervals' ? 'intervals.icu' : sentence(value)
  if (key === 'kinds') return value.split(',').map(sentence).join(', ')
  return sentence(value)
}

const LEDGER: Record<string, string> = {
  earn: 'Earned from workouts',
  ftp: 'FTP jackpot',
  side: 'Side earnings',
  win: 'Won from riders',
  dare_won: 'Won on dares',
  tip: 'Tips received',
  refund: 'Refunds',
  stake_back: 'Stakes back',
  buy: 'Shop',
  burn: 'Burned',
  send: 'Sent to friends',
  stake: 'Staked',
  pool: 'Storm pool',
  dues: 'Crew dues',
  bighog: 'Fed the Big Hog',
  hungry: 'Hungry hog',
  fed: 'Hungry hog fed',
  clawback: 'Taken back (deleted workouts)',
  floor: 'Floor',
  repay: 'Repaid',
  adjust: 'Adjusted',
  dare_lost: 'Lost on dares',
}

export const ledgerLabel = (kind: string): string => LEDGER[kind] ?? sentence(kind)

const DARE_STATUS: Record<string, string> = {
  passed: 'Survived',
  failed: 'Grounded',
  void: 'Called off',
  declined: 'Declined',
  expired: 'Expired',
  reflected: 'Reflected',
  blocked: 'Blocked',
  played: 'Played',
  held: 'Waiting',
  running: 'Playing now',
  pool: 'Storm filling',
}
export const dareStatusLabel = (status: string): string => DARE_STATUS[status] ?? sentence(status)

const PLATFORMS: Record<string, string> = { mac: 'Mac', web: 'Web', iphone: 'iPhone' }
export const platformLabel = (p: string | null): string => (p ? (PLATFORMS[p] ?? p) : 'Unknown')

const VIEWS: Record<string, string> = { road: 'Pixel Road', map: 'Map', '3d': '3D' }
export const viewLabel = (v: string): string => VIEWS[v] ?? v

// Sums ---------------------------------------------------------------------------------------------------------------

const DAY = 86_400_000
const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** The last `days` UTC days up to `now`, oldest first, a day with nothing as zeros (no events is no riders). */
export function dailySeries(daily: readonly DailyRow[], days: number, now: number): DailyRow[] {
  const by = new Map(daily.map((d) => [d.day, d]))
  const out: DailyRow[] = []
  for (let i = days - 1; i >= 0; i--) {
    const day = ymd(now - i * DAY)
    out.push(by.get(day) ?? { day, riders: 0, mac: 0, web: 0, iphone: 0, sittings: 0, screens: 0, events: 0 })
  }
  return out
}

/** Hogbucks in and out each week (oldest first): everything that came into piggy banks and everything that left. */
export function hogbucksFlow(weekly: readonly HogbucksWeekRow[]): { week: string; in: number; out: number }[] {
  const by = new Map<string, { in: number; out: number }>()
  for (const r of weekly) {
    const w = by.get(r.week) ?? { in: 0, out: 0 }
    if (r.hogbucks >= 0) w.in += r.hogbucks
    else w.out -= r.hogbucks
    by.set(r.week, w)
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, v]) => ({ week, ...v }))
}

/** Hogbucks by kind of entry over the report's weeks, biggest first. */
export function hogbucksByKind(weekly: readonly HogbucksWeekRow[]): { kind: string; hogbucks: number; riders: number; entries: number }[] {
  const by = new Map<string, { hogbucks: number; riders: number; entries: number }>()
  for (const r of weekly) {
    const k = by.get(r.kind) ?? { hogbucks: 0, riders: 0, entries: 0 }
    k.hogbucks += r.hogbucks
    k.riders = Math.max(k.riders, r.riders)
    k.entries += r.entries
    by.set(r.kind, k)
  }
  return [...by.entries()].map(([kind, v]) => ({ kind, ...v })).sort((a, b) => Math.abs(b.hogbucks) - Math.abs(a.hogbucks))
}

/** How the report's dares went: counts by outcome, by item, and the share survived of those that played out. */
export function dareSummary(dares: readonly DareRow[]): { total: number; survivedPct: number | null; byStatus: { status: string; dares: number }[]; byItem: { item: string; dares: number }[] } {
  const status = new Map<string, number>()
  const item = new Map<string, number>()
  let total = 0
  for (const d of dares) {
    total += d.dares
    status.set(d.status, (status.get(d.status) ?? 0) + d.dares)
    item.set(d.item, (item.get(d.item) ?? 0) + d.dares)
  }
  const passed = status.get('passed') ?? 0
  const failed = status.get('failed') ?? 0
  const desc = <T extends { dares: number }>(a: T, b: T) => b.dares - a.dares
  return {
    total,
    survivedPct: passed + failed > 0 ? Math.round((passed / (passed + failed)) * 100) : null,
    byStatus: [...status.entries()].map(([s2, c]) => ({ status: s2, dares: c })).sort(desc),
    byItem: [...item.entries()].map(([i, c]) => ({ item: i, dares: c })).sort(desc),
  }
}

/** What riders wear now, slot by slot, the most worn first in each. */
export function wornBySlot(worn: readonly WornRow[]): { slot: string; items: { item: string; riders: number }[] }[] {
  const by = new Map<string, { item: string; riders: number }[]>()
  for (const w of worn) {
    const list = by.get(w.slot) ?? []
    list.push({ item: w.item, riders: w.riders })
    by.set(w.slot, list)
  }
  return [...by.entries()].map(([slot, items]) => ({ slot, items: items.sort((a, b) => b.riders - a.riders) }))
}

/** One prop of one event, counted by value: the ride views of `ride.start`, say. */
export function propCounts(props: readonly PropRow[], name: string, key: string): { value: string; events: number; riders: number }[] {
  return props
    .filter((p) => p.name === name && p.key === key)
    .map((p) => ({ value: p.value, events: p.events30d, riders: p.riders30d }))
    .sort((a, b) => b.events - a.events)
}

/**
 * A catalogue counted: every id in it, the ones nobody picked as 0, so a new one shows up the day it ships; then any id
 * the report has that this build doesn't (a newer app's). Most picked first, the catalogue's own order between equals.
 */
export function countCatalogue(counts: readonly { value: string; events: number; riders: number }[], ids: readonly string[]): { value: string; events: number; riders: number }[] {
  const by = new Map(counts.map((c) => [c.value, c]))
  const all = [...ids.map((id) => by.get(id) ?? { value: id, events: 0, riders: 0 }), ...counts.filter((c) => !ids.includes(c.value))]
  return all.sort((a, b) => b.events - a.events)
}

export interface Choice {
  id: string
  name: string
  key: string
  label: string
  rows: { value: string; events: number; riders: number }[]
}

/**
 * Every choice the events carry, by event and prop: whatever arrives, so an event or prop added to USAGE_EVENTS is on
 * the page with no work there (one from a newer app too, under its own name).
 */
export function choices(props: readonly PropRow[]): Choice[] {
  const by = new Map<string, Choice>()
  for (const p of props) {
    const id = `${p.name}:${p.key}`
    if (by.has(id)) continue
    const known = (Object.hasOwn(PROPS, p.name) ? PROPS[p.name as UsageName] : {}) as Record<string, string>
    by.set(id, { id, name: p.name, key: p.key, label: known[p.key] ?? `${eventLabel(p.name)}: ${sentence(p.key).toLowerCase()}`, rows: propCounts(props, p.name, p.key) })
  }
  return [...by.values()].sort((a, b) => a.label.localeCompare(b.label))
}

const parts = (v: string): number[] => v.replace(/[-+].*$/, '').split('.').map((x) => Number(x) || 0)
const newer = (a: string, b: string): number => {
  const pa = parts(a)
  const pb = parts(b)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pb[i] ?? 0) - (pa[i] ?? 0)
  return 0
}

/** The newest version seen on each platform. */
export function latestVersions(versions: readonly VersionRow[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const v of versions) {
    if (!v.version) continue
    const best = out.get(v.platform)
    if (!best || newer(best, v.version) > 0) out.set(v.platform, v.version)
  }
  return out
}

/** A share in whole per cent; null when there's nothing to share out. */
export const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null)
