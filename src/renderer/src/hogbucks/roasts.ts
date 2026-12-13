// Coach roasts a friend paid for (core/hogbucks/roasts.ts), played in the middle of this rider's next ride: the first
// four minutes in and the rest three minutes apart (three a ride at most; the others wait for the next), each only
// when the coach has room for it (coach/runtime.ts offerLine: in banter's place, never muted, in an FTP test or a hard
// step, in the supportive window after distress or over a safety line), in the
// payer's coach's voice where this build has that coach, with a note naming who paid. Only canned lines, by number,
// ever come: nothing anyone typed. A rider whose Dares are Off or Pranks and gifts only takes none, and the database is
// told, so friends are refused before they pay; a roast that never plays goes back to its sender.
import { isDareMode, type DareMode } from '@core/hogbucks/tray'
import { roastText } from '@core/hogbucks/roasts'
import { cloudStore } from '../cloud/runtime'
import { offerCoachLine } from '../coach/runtime'
import { pushToast, rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { hogbucksCloud } from './client'
import { coachLabel } from './coach-label'

/** When the first roast plays, s of moving time, and how far apart the rest are. */
export const FIRST_ROAST_S = 240
export const ROAST_GAP_S = 180
/** No more than this many on one ride. */
export const ROASTS_A_RIDE = 3

/** Whether a roast is due: `moving` seconds into the ride, `played` so far, the last at `lastAt` seconds (or null). */
export function roastDue(moving: number, played: number, lastAt: number | null): boolean {
  if (played >= ROASTS_A_RIDE) return false
  return lastAt === null ? moving >= FIRST_ROAST_S : moving - lastAt >= ROAST_GAP_S
}

/** Whether a rider with these Dares takes roasts: not with them Off, nor with Pranks and gifts only. */
export const takesRoasts = (mode: DareMode): boolean => mode !== 'off' && mode !== 'pranks'

const dares = (): DareMode => settingsStore.getState().community.watchers.dares

export function startRoasts(opts: { simulated?: boolean } = {}): void {
  let played = 0
  let lastAt: number | null = null
  let ride: string | null = null
  let busy = false
  // this ride's: none for a simulated ride (but in a development build, to try them), or signed out, or without the
  // terms agreed, or with Dares that take none
  let on = false

  // the roast offered to the coach and not yet said: no other is offered meanwhile
  let offered: string | null = null
  const tryOne = async () => {
    const s = rideStore.getState()
    if (!on || busy || offered || !s.active || s.rideId !== ride || !takesRoasts(dares())) return
    const moving = s.snapshot?.movingS ?? 0
    if (!roastDue(moving, played, lastAt)) return
    busy = true
    try {
      // asked fresh when one's due, so nothing gone stale (unfriended, blocked, played on another device) plays
      const waiting = await hogbucksCloud.roastsWaiting().catch(() => [])
      // a line this build doesn't have (a newer app's) is left waiting, never counted as played
      const r = waiting.find((w) => roastText(w.line, w.name) !== null)
      const forRide = ride
      if (!r || rideStore.getState().rideId !== forRide) return
      const coach = coachLabel(r.coach)
      // the coach says it once there's room (never in a hard step, after distress or over a safety line): only then is
      // it played; a ride that ends first leaves it waiting
      const took = offerCoachLine(roastText(r.line, r.name)!, coach.known ? r.coach : null, () => {
        offered = null
        if (ride !== forRide) return
        played += 1
        lastAt = rideStore.getState().snapshot?.movingS ?? moving
        pushToast({ tone: 'hogbucks', title: `${r.name} paid for that roast`, body: coach.known ? `${coach.name} did the honours.` : 'Their coach did the honours.' })
        void hogbucksCloud.roastPlayed(r.id).catch(() => false)
      })
      if (took) offered = r.id
    } finally {
      busy = false
    }
  }
  setInterval(() => void tryOne(), 5_000)

  rideStore.subscribe((s, prev) => {
    if (!s.active || s.rideId === prev.rideId) return
    ride = s.rideId
    played = 0
    lastAt = null
    offered = null
    const c = settingsStore.getState().community
    on = !(opts.simulated && !import.meta.env.DEV) && cloudStore.getState().status.signedIn && !!(c.termsAgreed || c.termsAccepted)
  })

  // the database is told this rider's Dares, for the roasts friends may send: after signing in and as they change
  let told: string | null = null
  const tell = () => {
    const mode = dares()
    const key = cloudStore.getState().status.signedIn ? mode : null
    if (key === told) return
    told = key
    if (key && isDareMode(mode)) void hogbucksCloud.roastMode(mode).catch(() => (told = null))
  }
  cloudStore.subscribe(tell)
  settingsStore.subscribe((s, prev) => {
    if (s.community.watchers.dares !== prev.community.watchers.dares) tell()
  })
  tell()
}
