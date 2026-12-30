// requestAnimationFrame for anything that moves, asking for no frames at all while they'd be for nobody. A loop that
// asks for the next frame and then draws nothing still keeps the computer's screen and graphics working 60 times a
// second, and the Mac app's page always counts as visible, so those loops ran all night behind other windows
// (December 2026: Home, left open, was most of a CrankHog that wasn't riding). A loop's next frame waits here instead,
// and comes once there's somebody to see it. The ride itself never runs on these, only its pictures.
import { rideStore } from '../../stores/ride'
import { onWindowShown } from '../../stores/window-shown'
import { currentPace, GLIMPSE_MS } from './frame-pace'

/** A decoration rests this long after the window stops being the one in use (ms), unless the pointer moves over it. */
export const UNFOCUSED_REST_MS = 15_000
/** And this long after the last touch of the mouse, trackpad, keys or screen. */
export const UNTOUCHED_REST_MS = 120_000
/** A new picture always gets this long to draw itself, whatever the window is doing (as long as it can be seen). */
export const FRESH_MS = 15_000

/** Decorations at about 30 frames a second are drawn on one shared beat (ms): two taking turns would fill all 60. */
const BEAT_MS = 1000 / 30

/** A timer ends this much before its time (ms), so the display frame asked for then is the one wanted. */
const EARLY_MS = 4
/**
 * When a frame stamped `now` is drawn for, wanted at `dueAt` (both ms); null if it's too soon. Asked for a frame when
 * none was wanted before, Chromium may answer at once, stamped with the display frame just gone: that's the one wanted,
 * and its stamp would set the next one early and have two drawn for every one meant.
 */
export function frameTime(now: number, dueAt: number, clock: number): number | null {
  if (now >= dueAt - 8) return now
  return clock >= dueAt - EARLY_MS - 1 ? dueAt : null
}

type Draw = (now: number) => void
interface Frame {
  draw: Draw
  decoration: boolean
  /** From `performance.now()`, when it's wanted; waited for with a timer, so no frames are asked for meanwhile. */
  dueAt: number
  /** Drawn on the shared beat, not before `dueAt`. */
  beat: boolean
  raf: number
  timer: ReturnType<typeof setTimeout> | null
}

const frames = new Map<number, Frame>()
let ids = 0
/** The time of the display frame being drawn, while it is: the next one's wait is counted from it. */
let drawing: number | null = null
/** The frames waiting for somebody to see them. */
const held = new Set<number>()
const firstAsked = new WeakMap<Draw, number>()

let touchedAt = performance.now()
let blurredAt = performance.now()

/** Whether a decoration has had its time: nobody using the window. Never during a ride, when nobody touches a thing. */
export function decorationRests(w: { now: number; riding: boolean; focused: boolean; blurredAt: number; touchedAt: number; since: number }): boolean {
  if (w.riding || w.now - w.since < FRESH_MS) return false
  if (w.now - w.touchedAt >= UNTOUCHED_REST_MS) return true
  return !w.focused && w.now - Math.max(w.blurredAt, w.touchedAt) >= UNFOCUSED_REST_MS
}

function mayDraw(f: Frame): boolean {
  const pace = currentPace()
  if (pace === 'paused') return false
  if (!f.decoration) return true
  if (pace === 'glimpse') return false
  const now = performance.now()
  return !decorationRests({ now, riding: rideStore.getState().active, focused: document.hasFocus(), blurredAt, touchedAt, since: firstAsked.get(f.draw) ?? now })
}

function ask(id: number, f: Frame): void {
  if (!mayDraw(f)) {
    held.add(id)
    return
  }
  if (f.beat) {
    onBeat.add(id)
    startBeat()
    return
  }
  const wait = Math.max(f.dueAt - performance.now(), currentPace() === 'glimpse' ? GLIMPSE_MS : 0) - EARLY_MS
  if (wait > 17) {
    f.timer = setTimeout(() => {
      f.timer = null
      show(id, f)
    }, wait)
  } else show(id, f)
}

function show(id: number, f: Frame): void {
  f.raf = requestAnimationFrame((now) => {
    f.raf = 0
    const at = frameTime(now, f.dueAt, performance.now())
    if (at === null) show(id, f)
    else drawNow(id, f, at)
  })
}

function drawNow(id: number, f: Frame, now: number): void {
  if (!mayDraw(f)) {
    held.add(id)
    return
  }
  frames.delete(id)
  drawing = now
  try {
    f.draw(now)
  } finally {
    drawing = null
  }
}

/** The frames waiting for the shared beat, and the beat itself: a timer, then one display frame for all of them. */
const onBeat = new Set<number>()
let beatAt = -Infinity
let beatTimer: ReturnType<typeof setTimeout> | null = null
let beatRaf = 0

function startBeat(): void {
  if (beatTimer !== null || beatRaf || onBeat.size === 0) return
  beatTimer = setTimeout(
    () => {
      beatTimer = null
      beatRaf = requestAnimationFrame(beat)
    },
    Math.max(0, beatAt + BEAT_MS - EARLY_MS - performance.now()),
  )
}

function beat(stamp: number): void {
  const now = frameTime(stamp, beatAt + BEAT_MS, performance.now())
  if (now === null) {
    beatRaf = requestAnimationFrame(beat)
    return
  }
  beatAt = now
  try {
    for (const id of [...onBeat]) {
      const f = frames.get(id)
      // one just drawn between beats waits for the next
      if (f && f.dueAt > now) continue
      onBeat.delete(id)
      if (f) drawNow(id, f, now)
    }
  } finally {
    // whatever they asked for while they were drawn waits for the next beat
    beatRaf = 0
    startBeat()
  }
}

function stopBeat(): void {
  if (onBeat.size > 0) return
  if (beatTimer !== null) clearTimeout(beatTimer)
  if (beatRaf) cancelAnimationFrame(beatRaf)
  beatTimer = null
  beatRaf = 0
}

function wake(): void {
  if (held.size === 0) return
  const waiting = [...held]
  held.clear()
  for (const id of waiting) {
    const f = frames.get(id)
    if (f) ask(id, f)
  }
}

/** Main says how the window stands: back in sight counts as a touch, and a covered ride's second isn't waited out. */
function sightChanged(): void {
  if (currentPace() === 'full' || currentPace() === 'reduced') touchedAt = performance.now()
  for (const [id, f] of frames) {
    if (f.timer === null || currentPace() === 'glimpse') continue
    clearTimeout(f.timer)
    f.timer = null
    ask(id, f)
  }
  wake()
}

function request(draw: Draw, waitMs: number, decoration: boolean): number {
  const now = drawing ?? performance.now()
  if (decoration && !firstAsked.has(draw)) firstAsked.set(draw, now)
  const id = ++ids
  const beat = decoration && Math.abs(waitMs - BEAT_MS) < 8
  // a beat is a display frame or so early or late, never two
  const f: Frame = { draw, decoration, beat, dueAt: now + (beat ? waitMs - 12 : waitMs), raf: 0, timer: null }
  frames.set(id, f)
  ask(id, f)
  return id
}

/** The next frame of something the rider is watching (the road, the map), at least `waitMs` from now. */
export const nextFrame = (draw: Draw, waitMs = 0): number => request(draw, waitMs, false)

/** The next frame of a decoration, which also rests while nobody is using the window. */
export const nextDecorationFrame = (draw: Draw, waitMs = 0): number => request(draw, waitMs, true)

/** Takes back a frame asked for; 0, or one already drawn, does nothing. */
export function dropFrame(id: number): void {
  const f = frames.get(id)
  if (!f) return
  frames.delete(id)
  held.delete(id)
  if (onBeat.delete(id)) stopBeat()
  if (f.timer !== null) clearTimeout(f.timer)
  if (f.raf) cancelAnimationFrame(f.raf)
}

const touched = () => {
  touchedAt = performance.now()
  wake()
}
// a resize too: a canvas sized again is blank until it's drawn
if (typeof window !== 'undefined') {
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'focus', 'resize'] as const) {
    window.addEventListener(e, touched, { passive: true, capture: true })
  }
  window.addEventListener('blur', (e) => {
    if (e.target === window) blurredAt = performance.now()
  })
  document.addEventListener('visibilitychange', wake)
}
onWindowShown(sightChanged)
rideStore.subscribe((s, before) => {
  if (s.active !== before.active) wake()
})
