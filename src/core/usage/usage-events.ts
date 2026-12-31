// Usage stats (supabase/migrations/*_usage_stats.sql): what the apps tell CrankHog about how a signed-in rider uses
// them, so updates go where riders are. An event is a name and a few short ids, numbers or yes/no: never a ride's
// power, heart rate, speed, distance or where it went, never words anyone wrote, never a name. The database adds
// watch-alongs itself (watch.join, watch.left, watch.cheer: names no app may send). Ray reads them through the stats
// schema's views (docs/CLOUD.md, "Usage stats").
import { GAME_EVENTS } from '@game/core'

/** What the apps send. A new event goes here first, with the props it may carry. */
export const USAGE_EVENTS = {
  /** The app opened (or a rider signed in), once a launch: the coach they have picked (a rider's own coach is `custom`). */
  'app.open': ['coach'],
  /** A screen, and its tab where it has them: the route's pattern, never an id in it (`/community/rider/$userId`). */
  screen: ['screen', 'tab'],
  /**
   * A ride started recording: the ride view, whether it's a workout, what course it's on (`journey`, `route`, `scenery`
   * with Journeys off, or `flat`; older builds left a flat ride’s out) and which shipped journey (its public id,
   * never a rider's own route's). `flat`: the flat course a Flat ride goes round, or `none` with no map. `kind`: free,
   * workout, route or ftp-test. `shifter`: whether a Zwift Click was connected. `mission`: which hidden mission it is.
   */
  'ride.start': ['view', 'workout', 'course', 'journey', 'flat', 'kind', 'shifter', 'mission'],
  /** A real ride was saved: how long it lasted, its moving time in whole minutes (never a simulated or thrown-away one). */
  'ride.end': ['min'],
  /** A ride first had friends riding beside it (Ride with friends): how many were out then. */
  'ride.friends': ['n'],
  /** The rider sent their invite link: `share`, `copy` or `qr` (shown to someone with them). Never who to. */
  'friends.invite': ['how'],
  /** The rider changed the ride view (the Pixel Road, the map or 3D); `made` when it was on a ride whose 3D country is made up on the device. */
  'ride.view': ['view', 'made'],
  /** The rider put something on in the wardrobe: the slot and the item's id. */
  'wardrobe.wear': ['slot', 'item'],
  /** The rider opened an item in the shop. */
  'shop.look': ['item'],
  /** The rider sent the coach chat a message (never what it said): the coach's id, and whether a picture went with it. */
  'coach.chat': ['coach', 'photo'],
  /** The rider answered the coach chat's question about their Garmin or WHOOP data: which, and whether they allowed it (never a number from it). */
  'coach.health': ['source', 'on'],
  /**
   * The rider connected something the database can't see for itself: `google` (Google Calendar), `calendar` (Plan around
   * my calendar), `strava` or `intervals` on a Mac, which keeps its own keys. Those kept with the account (Garmin,
   * WHOOP, Claude…) are read from its links instead (`stats.connections`).
   */
  connect: ['service'],
  /** The rider connected WHOOP (never a number from it). */
  'whoop.connect': [],
  /** The rider logged what they ate and drank on a session (never the amounts, or how it sat). */
  'fuel.log': [],
  /** The rider finished a gym session set by set (never what they lifted). */
  'gym.log': [],
  /** Home warned about training load, once a day for the same warnings: their kinds (`long-run,run-volume`), never the numbers. */
  'load.warning': ['kinds'],
  /** The rider pressed Got it on them: the same kinds. */
  'load.seen': ['kinds'],
  // Hoggeymon's, where the build has it
  ...GAME_EVENTS,
  /** The rider started the phone remote. */
  'remote.start': [],
  /** The rider shifted from the phone remote, once a ride. */
  'remote.shift': [],
  /** The rider opened the mini-HUD. */
  'minihud.open': [],
  /** The rider picked where their heart-rate zones come from: the source (`garmin`, `whoop`…), never a heart rate. */
  'zones.source': ['source'],
  /** The rider changed the phone's bottom row (More → Edit bottom row): the page in each of its three places, left to right (`home` for Home). */
  'nav.tabs': ['one', 'two', 'three'],
  /** The rider put their shield up against dares. */
  'ride.shield': [],
} as const satisfies Record<string, readonly string[]>

export type UsageName = keyof typeof USAGE_EVENTS
export type UsageValue = string | number | boolean
export type UsageProps = Record<string, UsageValue>

export interface UsageEvent {
  name: UsageName
  /** When, ms. */
  at: number
  props: UsageProps
}

export type UsagePlatform = 'mac' | 'web' | 'iphone'

/** At most this many events wait to go; past it the oldest go first (an app offline for days). */
export const QUEUE_MAX = 200
/** The most one call takes (`usage_track`). */
export const BATCH_MAX = 50

const KEY = /^[a-z][a-z0-9_]{0,23}$/
const MAX_KEYS = 8
const MAX_STRING = 60

/**
 * Props the database will keep: only the keys the event names, each a string of 1–60 characters (trimmed), a finite
 * number or yes/no; anything else is left out, never the whole event. Matches `usage_clean_props`.
 */
export function cleanProps(name: UsageName, props: Record<string, unknown> = {}): UsageProps {
  const allowed: readonly string[] = USAGE_EVENTS[name]
  const out: UsageProps = {}
  let n = 0
  for (const key of allowed) {
    if (n >= MAX_KEYS || !KEY.test(key)) continue
    const v = props[key]
    if (typeof v === 'string') {
      const s = v.trim().slice(0, MAX_STRING).trim()
      if (!s) continue
      out[key] = s
    } else if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue
      out[key] = v
    } else if (typeof v === 'boolean') {
      out[key] = v
    } else {
      continue
    }
    n++
  }
  return out
}

/** The tabs each screen has (its `?tab=`, or the search key `TAB_KEY` names); a tab not listed here is left out, whatever the link said. */
export const SCREEN_TABS: Readonly<Record<string, readonly string[]>> = {
  // the Locker, the piggy bank and the rider's profile (the Wardrobe and the shop redirect, so never land here)
  '/you': ['profile', 'locker', 'hogbucks'],
  // the Trough's parts (renderer features/wardrobe/trough-search.ts TROUGH_PARTS, which a test keeps the same)
  '/trough': ['body', 'helmet', 'hat', 'eyewear', 'face', 'jersey', 'back', 'pants', 'bike', 'bits', 'wheels', 'pet', 'trail', 'aura', 'road', 'cloud', 'coach', 'profile', 'stash', 'silly'],
  '/community': ['feed', 'inbox', 'boards', 'challenges', 'crews', 'friends'],
  '/community/rider/$userId': ['activities'],
  '/history': ['journeys'],
  '/community/crew/$crewId': ['home', 'book', 'board', 'smack', 'race'],
  '/settings': ['account', 'athlete', 'connections', 'trainer', 'coach', 'community', 'journeys', 'full-window', 'group-rides', 'ai', 'remote', 'appearance', 'data', 'about', 'profiles', 'integrations'],
}

/** A screen whose tab is in another search key: the Trough's part is `?slot=`, a profile's Activities `?view=`. */
const TAB_KEY: Readonly<Record<string, string>> = { '/trough': 'slot', '/community/rider/$userId': 'view' }

/**
 * The screen a route is, as the stats count it: the route's pattern (ids stay `$userId`, never the id) and the tab its
 * search names, where it's one of that screen's own. Null for the root route's own match.
 */
export function screenOf(routeId: string, search: unknown): { screen: string; tab?: string } | null {
  if (!routeId || routeId === '__root__') return null
  const screen = routeId.length > MAX_STRING ? routeId.slice(0, MAX_STRING) : routeId
  const tab = search && typeof search === 'object' ? (search as Record<string, unknown>)[TAB_KEY[screen] ?? 'tab'] : undefined
  return typeof tab === 'string' && SCREEN_TABS[screen]?.includes(tab) ? { screen, tab } : { screen }
}

/** Which app this is. */
export const usagePlatform = (web: boolean, native: boolean): UsagePlatform => (!web ? 'mac' : native ? 'iphone' : 'web')

/** The events waiting to go: oldest first, never more than QUEUE_MAX, a screen opened again straight after itself counted once. */
export class UsageQueue {
  private items: UsageEvent[] = []

  get size(): number {
    return this.items.length
  }

  add(e: UsageEvent): void {
    const last = this.items[this.items.length - 1]
    if (e.name === 'screen' && last?.name === 'screen' && last.props.screen === e.props.screen && last.props.tab === e.props.tab) return
    this.items.push(e)
    if (this.items.length > QUEUE_MAX) this.items.splice(0, this.items.length - QUEUE_MAX)
  }

  /** The next batch to send, still held until `done`. */
  peek(max = BATCH_MAX): UsageEvent[] {
    return this.items.slice(0, max)
  }

  /** The first `n` went (or were refused for good): drop them. */
  done(n: number): void {
    this.items.splice(0, n)
  }

  clear(): void {
    this.items = []
  }
}
