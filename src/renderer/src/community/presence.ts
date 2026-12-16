// "On CrankHog" (core/community/presence.ts): this device stamps the rider as on
// CrankHog every couple of minutes while they use the app (on screen and touched
// lately, or riding), by the database's clock, and clears the stamp once when
// they turn it off (Settings → Community, community.showActive), haven't agreed
// to the current terms, have sharing paused, or sign out. Friends read it
// through friends_now (runtime.ts, fresh-presence.ts).
import { inUse, seenBeat, type SeenTold } from '@core/community/presence'
import { agreedToTerms } from '@core/community/safety'
import { cloudStore } from '../cloud/runtime'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { windowShown } from '../stores/window-shown'
import { community } from './client'
import { dropAlertsHere } from './friend-alerts'

const BACK_OFF_MS = 30 * 60_000
const RETRY_MS = 60_000
/** A database from before *_on_crankhog.sql. */
const NO_SEEN = /PGRST202|could not find the function|mark_seen/i

let lastInput = Date.now()
const touched = () => {
  lastInput = Date.now()
}
/** What this device last told the database, this launch and sign-in. */
let told: SeenTold | null = null

/** Whether friends may see this rider on CrankHog: their switch, the current terms, and sharing not paused. */
const showing = (c: { showActive: boolean; termsAgreed: string | null; termsAccepted?: string | null; sharingPaused: boolean }): boolean =>
  c.showActive && agreedToTerms(c) && !c.sharingPaused

export function startPresence(): void {
  // a click, tap, key or scroll anywhere says someone's there (opening the app counts, from the start); a cursor only
  // passing over a window left open on another screen doesn't
  if (typeof window !== 'undefined') {
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(ev, touched, { passive: true, capture: true })
  }
  let busy = false
  let quietUntil = 0
  const tick = async () => {
    const now = Date.now()
    if (busy || now < quietUntil) return
    if (!cloudStore.getState().status.signedIn) {
      // a rider signing in again (maybe as someone else) starts afresh
      told = null
      return
    }
    const c = settingsStore.getState().community
    // never in Community on this device: nothing to show, or to clear
    if (!(c.termsAgreed || c.termsAccepted)) return
    // main says when the Mac app's window is minimized or hidden: its page can't tell (frame-pace.ts)
    const onScreen = windowShown() && !(typeof document !== 'undefined' && document.hidden)
    // turned off, the current terms not agreed (an earlier version's yes, then "Not now"), or sharing paused: clear once
    const next = seenBeat(told, showing(c), inUse({ recording: rideStore.getState().active, onScreen, lastInput }, now), now)
    if (next === null) return
    busy = true
    try {
      await community.markSeen(next)
      told = { on: next, at: now }
    } catch (e) {
      quietUntil = Date.now() + (NO_SEEN.test(e instanceof Error ? e.message : String(e)) ? BACK_OFF_MS : RETRY_MS)
    } finally {
      busy = false
    }
  }
  setInterval(() => void tick(), 15_000)
  // turned off (or on) here: say so at once rather than at the next tick
  settingsStore.subscribe((s, prev) => {
    if (showing(s.community) !== showing(prev.community)) void tick()
  })
  void tick()
}

/**
 * Before signing out: take the stamp down, so friends don't see "Active 3 days
 * ago" from a device that's left. A few seconds at most, and sign-out goes on
 * whatever happens.
 */
export async function clearPresence(): Promise<void> {
  // this device's alerts when friends ride go too, so the next person here never gets this account's friends
  await dropAlertsHere()
  if (!cloudStore.getState().status.signedIn) return
  told = null
  await Promise.race([community.markSeen(false).catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 3000))])
}
