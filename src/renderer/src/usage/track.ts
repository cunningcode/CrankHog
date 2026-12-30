// Usage stats (core/usage/usage-events.ts, supabase/migrations/*_usage_stats.sql): screens opened and a few actions, sent in
// batches while the rider is signed in with "Share how you use CrankHog" on (Settings → Account). Only release builds
// with real devices count: development and simulated rides would only muddy the numbers. The switch lives in the
// database, so it holds for every device and for what the database records itself; this device asks it at sign-in
// (which, the first time, writes it on: the rider counts from then), and until it has an answer nothing goes.
import type { AnyRouter } from '@tanstack/react-router'
import { createStore, useStore } from 'zustand'
import { screenOf, usagePlatform, type UsageName } from '@core/usage/usage-events'
import { SLOTS, type Outfit } from '@core/wardrobe'
import { CUSTOM_COACH_PREFIX } from '@core/coach/custom-coach'
import type { CommunityOp } from '@shared/ipc/contract'
import { cloudStore } from '../cloud/runtime'
import { bridge } from '../platform/bridge'
import { isNative } from '../platform/native'
import { devicesStore } from '../stores/devices'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { shieldStore } from '../hogbucks/shield'
import { wardrobeStore } from '../wardrobe/store'
import { rideWithFriendsStore } from '../community/ride-with-friends'
import { DEFAULT_TABS } from '../app/nav'
import { UsageTracker } from './tracker'

const FLUSH_MS = 30_000
/** A change counts as the rider's own (not a sync from another device) when they touched this one this recently. */
const TOUCHED_MS = 5_000

interface UsageState {
  /** Whether the rider shares usage stats; null until the database has said (or signed out). */
  on: boolean | null
}

export const usageStore = createStore<UsageState>(() => ({ on: null }))
export const useUsage = <T,>(selector: (s: UsageState) => T): T => useStore(usageStore, selector)

async function call<T>(op: CommunityOp): Promise<T> {
  const r = await bridge().invoke('community', op)
  if (!r.ok) throw new Error(r.error ?? 'The cloud refused that.')
  return r.data as T
}

/** A random id for each time the app opens, and each account signed in on it, so two accounts never share one. */
const newSession = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

let live = false
let session = newSession()
/** The account the switch was asked for (by email, as the cloud's status names it); null signed out. */
let account: string | null = null
/** Whether this account's opening has been counted, this launch. */
let opened = false
/** Counts the screen the rider is on (set by startUsage, once the router is known). */
let countScreen: () => void = () => undefined
const version = typeof __CRANKHOG_VERSION__ === 'string' ? __CRANKHOG_VERSION__ : '0.0.0'
const platform = () => usagePlatform(__CRANKHOG_WEB__, __CRANKHOG_WEB__ && isNative())

/** A coach as the stats name it: a rider's own coach is `custom`, never its id. */
export const coachForStats = (id: string): string => (id.startsWith(CUSTOM_COACH_PREFIX) ? 'custom' : id)

/** What the database said about this account's switch: on, the opening (once) and the screen they're on count. */
function learn(on: boolean): void {
  usageStore.setState({ on })
  if (!on) {
    tracker.clear()
    return
  }
  if (!opened) {
    opened = true
    tracker.track('app.open', { coach: coachForStats(settingsStore.getState().coach.personaId) })
    countScreen()
  }
}

/** Asks the database whether the signed-in rider counts; a failure leaves it unknown, to ask again. */
async function ask(): Promise<void> {
  const who = account
  if (who === null) return
  try {
    const on = await call<boolean>({ op: 'usageOn' })
    if (account === who) learn(on)
  } catch {
    // offline, or a database without usage stats: still unknown, so nothing goes; the next flush or Settings asks again
  }
}

const tracker = new UsageTracker({
  enabled: () => live && cloudStore.getState().status.signedIn && usageStore.getState().on !== false,
  counted: () => usageStore.getState().on,
  ask,
  send: (events) => call<number>({ op: 'usageTrack', platform: platform(), version, session, events }),
  off: () => usageStore.setState({ on: false }),
})

/** Keeps something the rider did, to go with the next batch (nothing outside a release build, signed out or switched off). */
export function track(name: UsageName, props: Record<string, unknown> = {}): void {
  tracker.track(name, props)
}

/** Asks the database again when the switch isn't known yet (Settings → Account does, on opening). */
export function askUsageAgain(): void {
  if (usageStore.getState().on === null) void ask()
}

/** Turns usage stats on or off for the rider's account, every device; off deletes what was recorded. */
export async function setUsageOn(on: boolean): Promise<void> {
  const now = await call<boolean>({ op: 'usageSet', on })
  learn(now)
}

let lastInput = 0
const touched = () => {
  lastInput = Date.now()
}
const byRider = () => Date.now() - lastInput < TOUCHED_MS

const slotsOf = (o: Outfit): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const s of SLOTS as readonly string[]) {
    const id = (o as unknown as Record<string, unknown>)[s]
    if (typeof id === 'string') out[s] = id
  }
  return out
}

/** Starts counting: screens from the router, rides, the ride view and the wardrobe from their stores. */
export function startUsage(router: AnyRouter, opts: { simulated?: boolean } = {}): void {
  // the switch is read in every build, so Settings shows it; only events wait on `live` (the tracker's `enabled`)
  live = import.meta.env.PROD && !opts.simulated
  if (typeof window !== 'undefined') {
    for (const ev of ['pointerdown', 'keydown', 'touchstart'] as const) window.addEventListener(ev, touched, { passive: true, capture: true })
  }

  let lastScreen = ''
  countScreen = () => {
    const matches = router.state.matches
    const leaf = matches[matches.length - 1]
    const s = leaf ? screenOf(leaf.routeId, router.state.location.search) : null
    // the admin page reading the stats isn't riders using the app
    if (!s || s.screen === '/admin') return
    const key = `${s.screen}?${s.tab ?? ''}`
    if (key === lastScreen) return
    lastScreen = key
    tracker.track('screen', s)
  }
  router.subscribe('onResolved', () => {
    if (usageStore.getState().on) countScreen()
  })

  // signing in (this launch, or into another account) starts a new session and asks the switch; signing out forgets
  const onAccount = () => {
    const { signedIn, email } = cloudStore.getState().status
    const who = signedIn ? (email ?? '') : null
    if (who === account) return
    account = who
    session = newSession()
    opened = false
    lastScreen = ''
    tracker.clear()
    usageStore.setState({ on: null })
    void ask().then(() => tracker.flush())
  }

  rideStore.subscribe((s, prev) => {
    if (s.active && !prev.active) {
      const course = s.journeyCourse
      const isRoute = !!course && course.id.startsWith('route:')
      // with Journeys off a ride still goes somewhere at random, for the view: scenery, never a journey
      const scenery = !!course && !isRoute && !settingsStore.getState().journeys.enabled
      tracker.track('ride.start', {
        view: settingsStore.getState().journeys.view,
        workout: !!s.workout,
        // a route with no road to show (a demo route, a shared track) has no course, and is a route all the same
        course: isRoute || s.kind === 'route' ? 'route' : scenery ? 'scenery' : course ? 'journey' : 'flat',
        // a shipped journey's id is public; a rider's own route's never goes
        ...(course && !isRoute && !scenery ? { journey: course.id } : {}),
        // the flat course a Flat ride goes round (one of CrankHog's own), or none
        ...(!course && s.kind !== 'route' ? { flat: s.flatCourse ?? 'none' } : {}),
        ...(s.kind ? { kind: s.kind } : {}),
        shifter: devicesStore.getState().devices.some((d) => d.role === 'shifter' && d.state === 'connected'),
        ...(s.mission ? { mission: s.mission } : {}),
      })
    }
  })

  // a real ride saved: how long it lasted (its moving time); a thrown-away or simulated ride never counts
  let savedId: string | null = null
  rideStore.subscribe((s, prev) => {
    const saved = s.lastSaved?.summary
    if (!saved || s.lastSaved === prev.lastSaved || saved.id === savedId || saved.simulated) return
    savedId = saved.id
    tracker.track('ride.end', { min: Math.round(saved.movingS / 60) })
  })

  // friends riding beside a ride as ghosts: once a ride, as the first of them shows up
  let friendsRide: string | null = null
  rideWithFriendsStore.subscribe((s) => {
    if (s.friends.length === 0 || s.rideId === null || s.rideId === friendsRide) return
    friendsRide = s.rideId
    tracker.track('ride.friends', { n: s.friends.length })
  })

  settingsStore.subscribe((s, prev) => {
    if (s.journeys.view !== prev.journeys.view && byRider()) tracker.track('ride.view', { view: s.journeys.view })
    if (s.tabBar !== prev.tabBar && s.tabBar.join() !== prev.tabBar.join() && byRider()) {
      const [one, two, three] = DEFAULT_TABS.map((to, i) => (s.tabBar[i] ?? to).replace(/^\//, '') || 'home')
      tracker.track('nav.tabs', { one, two, three })
    }
    // on a ride whose 3D is made up on the device (no real map), picking 3D or back to the Pixel Road
    if (s.journeys.madeView !== prev.journeys.madeView && byRider()) tracker.track('ride.view', { view: s.journeys.madeView, made: true })
  })

  // only the rider ever puts it up; it comes down by itself as a ride ends
  shieldStore.subscribe((s, prev) => {
    if (s.on && !prev.on) tracker.track('ride.shield')
  })

  wardrobeStore.subscribe((s, prev) => {
    if (s.worn === prev.worn || !byRider()) return
    const now = slotsOf(s.worn)
    const before = slotsOf(prev.worn)
    for (const [slot, item] of Object.entries(now)) if (before[slot] !== item) tracker.track('wardrobe.wear', { slot, item })
  })

  cloudStore.subscribe(onAccount)
  onAccount()
  setInterval(() => void tracker.flush(), FLUSH_MS)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void tracker.flush()
    })
  }
}
