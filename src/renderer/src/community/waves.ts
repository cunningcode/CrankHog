// Waves, for the life of the page: asks the cloud for friends' waves (every
// 15 s while a ride records, every minute otherwise while the app is on
// screen) and pops each up once with a wave back; and sends this rider's own,
// remembering who they just waved at so the button can say so.
import { createStore, useStore } from 'zustand'
import type { Wave } from '@cloud/community'
import { askFrom, oncePerFriend, startWaves as firstSeen, takeWaves, WAVE_GAP_MS, WAVE_POLL_IDLE_MS, WAVE_POLL_RIDING_MS, type WaveSeen } from '@core/community/waves'
import { cloudStore } from '../cloud/runtime'
import { pushToast, rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { windowShown } from '../stores/window-shown'
import { goldNow } from '@core/hogbucks/flair'
import { noteFlair } from '../hogbucks/flair'
import { community } from './client'

/** When this rider last waved at each friend, ms: the buttons say "Waved" for a little while after. */
export const wavedStore = createStore<Record<string, number>>(() => ({}))
export const useWavedAt = (userId: string): number | null => useStore(wavedStore, (s) => s[userId] ?? null)

/** Waves at a friend (or back at one). Throws with the cloud's reason when it didn't go. */
export async function sendWave(userId: string, back = false): Promise<void> {
  await community.wave(userId, back)
  wavedStore.setState({ [userId]: Date.now() })
}

/** Whether a wave to this friend went too recently for another (the database refuses one within 20 s). */
export const justWaved = (at: number | null, now: number): boolean => at !== null && now - at < WAVE_GAP_MS

/** After a database without waves says so, wait this long before asking again; after anything else (no network), less. */
const BACK_OFF_MS = 10 * 60_000
const RETRY_MS = 60_000
/** What PostgREST says for a function the database doesn't have (a database from before waves). */
const NO_WAVES = /PGRST202|could not find the function|waves_since/i

function show(w: Wave): void {
  const title = w.back ? `${w.name} waved back` : `${w.name} waved at you`
  noteFlair([{ userId: w.from, flair: w.flair }])
  pushToast({ tone: 'wave', title, wave: { from: w.from, avatar: w.avatar, back: w.back, style: w.flair?.wave ?? null, name: w.name, gold: w.flair ? goldNow(w.flair, Date.now()) : false } })
  // with CrankHog behind another window (a film on while riding, say), the note in it goes unseen: say it in the
  // system's notifications too, where they're allowed: the Mac app's are; the web and iPhone apps never ask, so there
  // it's the note in the app alone
  if (typeof document !== 'undefined' && !document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const n = new Notification(title, { body: w.back ? undefined : 'Open CrankHog to wave back.', silent: true, tag: `wave-${w.from}` })
      n.onclick = () => window.focus()
    } catch {
      // some browsers only make notifications from a service worker: the note in the app is enough
    }
  }
}

export function startWaves(): void {
  let seen: WaveSeen = firstSeen()
  let busy = false
  let quietUntil = 0
  let last = 0
  const tick = async () => {
    const now = Date.now()
    const riding = rideStore.getState().active
    const c = settingsStore.getState().community
    if (busy || now < quietUntil) return
    if (!cloudStore.getState().status.signedIn || !c.waves || !(c.termsAgreed || c.termsAccepted)) return
    // out of sight and not riding, nobody's there to see a wave (main says when the Mac app's window is minimized or
    // hidden: its page can't tell, frame-pace.ts)
    if (!riding && (!windowShown() || (typeof document !== 'undefined' && document.hidden))) return
    if (now - last < (riding ? WAVE_POLL_RIDING_MS : WAVE_POLL_IDLE_MS) - 1000) return
    busy = true
    last = now
    try {
      const taken = takeWaves(seen, await community.waves(askFrom(seen)), Date.now())
      seen = taken.seen
      for (const w of oncePerFriend(taken.show)) show(w)
    } catch (e) {
      // a database from before waves waits a while; no network, a minute
      quietUntil = Date.now() + (NO_WAVES.test(e instanceof Error ? e.message : String(e)) ? BACK_OFF_MS : RETRY_MS)
    } finally {
      busy = false
    }
  }
  setInterval(() => void tick(), 5_000)
  // a ride starting asks straight away rather than at the next minute
  rideStore.subscribe((s, prev) => {
    if (s.active && !prev.active) {
      last = 0
      void tick()
    }
  })
  cloudStore.subscribe((s, prev) => {
    if (s.status.signedIn && !prev.status.signedIn) seen = firstSeen()
  })
}
