// Watches the ride on screen and captures its best moments: the hardest
// effort so far, and a coach line picked at random from the whole ride, in the
// coach's speech bubble on the Pixel Road, or in the banner (a caricature coach
// with their talking head, and any coach on the map, in 3D, or with no room for
// the bubble). Every view takes them; compose.ts leaves out what can't go in.
import { useEffect } from 'react'
import { MomentPicker, HARD_WINDOW_S } from '@core/ride/moment-picker'
import { PRIORITY } from '@core/persona'
import { pulledPorkOnPage } from '../brand/hog/pulled-pork-on-page'
import { coachPack } from '../coach/custom'
import { coachTalkStore } from '../coach/talk'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { formatDuration } from '../ui/format'
import { toonFor } from '../coach/toon/heads'
import { ENTER_MS } from '../coach/toon/motion'
import { composeMoment } from './compose'
import { keepMoment } from './store'

/** How long after a line appears before its bubble is on screen and worth a picture. */
export const BUBBLE_SETTLE_MS = 700
/** A caricature coach rides into the banner with their line: the picture waits this long after the banner shows it. */
export const TOON_SETTLE_MS = ENTER_MS + 150
/** A plain banner's line: the picture waits this long after the banner shows it. */
export const BANNER_SETTLE_MS = 300
/** How often to look again for a line that isn't on screen yet, and for how long before letting it go. */
const LOOK_EVERY_MS = 150
export const GIVE_UP_MS = 4000
/**
 * A picture still being made this long after it started is given up on, so one that never finishes (a window capture
 * macOS leaves unanswered) can't keep every later moment of the ride from being taken.
 */
export const STUCK_MS = 15_000

/**
 * Where the line is on screen: in the Pixel Road's bubble, placed over the coach (use-bubble-place), or in the banner
 * (a caricature coach with their talking head, or any coach on the map, in 3D or with no room for the bubble).
 */
const shownIn = (lineId: number): 'bubble' | 'banner' | null =>
  document.querySelector(`[data-testid="pixel-bubble"][data-placed][data-line="${lineId}"]`) !== null
    ? 'bubble'
    : document.querySelector(`[data-snap-toon][data-line="${lineId}"]`) !== null
      ? 'banner'
      : null

export function useRideMoments(): void {
  useEffect(() => {
    if (__CRANKHOG_WEB__) return
    let picker = new MomentPicker()
    let rideId: string | null = null
    let lastS = -1
    // when the picture being made now started, or null when none is
    let busySince: number | null = null
    const timers = new Set<ReturnType<typeof setTimeout>>()

    const capture = (kind: 'hard' | 'coach', caption: string, toonBanner = false) => {
      const id = rideId
      // the window's picture would be of the pulled pork, or the app rippling away into it: this moment goes by
      if ((busySince !== null && Date.now() - busySince < STUCK_MS) || !id || !settingsStore.getState().rideSnapshots || pulledPorkOnPage()) return
      const started = Date.now()
      busySince = started
      const title = rideStore.getState().snapshot?.name ?? 'Ride'
      void composeMoment(title, caption, { toonBanner })
        .then((bytes) => {
          if (bytes && rideStore.getState().rideId === id) keepMoment(id, { kind, bytes, caption })
        })
        .catch(() => undefined)
        .finally(() => {
          // a picture given up on that finishes late doesn't free the one made after it
          if (busySince === started) busySince = null
        })
    }

    const offRide = rideStore.subscribe((s) => {
      if (s.rideId !== rideId) {
        rideId = s.rideId
        picker = new MomentPicker()
        lastS = -1
      }
      const snap = s.snapshot
      if (!rideId || !snap || snap.state !== 'riding' || snap.movingS === lastS) return
      lastS = snap.movingS
      if (picker.onTick(snap.movingS, liveStore.getState().power3s)) {
        capture('hard', `Hardest ${HARD_WINDOW_S} s · ${picker.hardestW} W · ${formatDuration(snap.movingS)} in`)
      }
    })

    const later = (ms: number, fn: () => void) => {
      const t = setTimeout(() => {
        timers.delete(t)
        fn()
      }, ms)
      timers.add(t)
    }

    const offTalk = coachTalkStore.subscribe((s, prev) => {
      const line = s.line
      if (!line || line.id === prev.line?.id || line.personaId === null || line.priority >= PRIORITY.safety) return
      const snap = rideStore.getState().snapshot
      // whatever the view: the line is in the coach's speech bubble on the Pixel Road, or in the banner
      if (!rideId || !snap || snap.state !== 'riding' || !settingsStore.getState().coach.enabled) return
      if (!picker.onCoachLine(snap.movingS, Math.random())) return
      const toon = Boolean(toonFor(line.personaId))
      const caption = `${coachPack(line.personaId).meta.name} · ${formatDuration(snap.movingS)} in`
      const current = () => coachTalkStore.getState().line?.id === line.id
      const since = Date.now()
      // only once the line is on screen and settled, and only while it is still the coach's latest
      const look = () => {
        if (!current() || Date.now() - since > GIVE_UP_MS) return
        const where = shownIn(line.id)
        if (!where) return later(LOOK_EVERY_MS, look)
        if (where === 'bubble') return capture('coach', caption)
        // the banner has only just taken the line: let a caricature ride in (or hop) first, and a plain banner settle
        later(toon ? TOON_SETTLE_MS : BANNER_SETTLE_MS, () => {
          if (current() && shownIn(line.id) === 'banner') capture('coach', caption, true)
        })
      }
      later(toon ? 0 : BUBBLE_SETTLE_MS, look)
    })

    return () => {
      offRide()
      offTalk()
      for (const t of timers) clearTimeout(t)
    }
  }, [])
}
