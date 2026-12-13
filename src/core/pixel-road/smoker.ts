// Smoking a hog: the Pixel Road's secret, the way cranking Sir Loin is
// Home's. Click the boar on a hog rider's billboard and its pipes smoke a
// little more; keep at it and the board fills with smoke, and a hog smoked
// that long comes out as pulled pork (`PulledPork`): the app washes away in a
// wave and the picture comes up through it. It winds up and back
// down exactly as cranking him does (`@core/mascot/crank`): stop clicking and
// the smoke clears. Only the first click has to land on a board; after that a
// click anywhere on the road keeps that board smoking while it's on screen.
// A click on a rider never counts: they ride in front of the boards, so a
// click on Sir Loin is a click on him, never on the board behind him.
//
// Sir Loin is never in it (BRAND.md: him *being* lunch is never the joke).
// It's the boars on the boards, in the builds that have the joke boards.
import { CRANK_FIRES_AT, CRANK_IDLE, crankHog, crankLevel, type Crank } from '../mascot/crank'
import { LIMELIGHT, type BoardInView } from './billboards'
import type { Rect } from './layout'

export interface Smoker {
  /** The stretch of the board being smoked, if one is. */
  n: number | null
  crank: Crank
}

export const SMOKER_IDLE: Smoker = { n: null, crank: CRANK_IDLE }

/** How long a board stands full of smoke before the curtain comes down. */
export const SMOKE_HOLD_MS = 1_000

/** How smoked board `n` is now, 0 to 1. */
export function smokeOn(s: Smoker, n: number, nowMs: number): number {
  return s.n === n ? Math.min(1, crankLevel(s.crank, nowMs) / CRANK_FIRES_AT) : 0
}

/** How far round a rider's pixels a click still lands on them, art px. */
export const RIDER_MARGIN = 2

/** Whether a click at (x, y), art px, lands on one of the riders (`FrameShown.cast`), or close enough. */
export function onARider(riders: readonly Rect[], x: number, y: number): boolean {
  const m = RIDER_MARGIN
  return riders.some((r) => x >= r.x - m && x < r.x + r.w + m && y >= r.y - m && y < r.y + r.h + m)
}

/** The hog rider's board a click at (x, y), in art px, lands on, if any. Only the hog riders have a hog to smoke. */
export function hogBoardAt(boards: readonly BoardInView[], x: number, y: number): BoardInView | null {
  // a friend's board is never smoked
  return boards.find((b) => b.friend === undefined && LIMELIGHT.includes(b.id) && x >= b.rect.x && x < b.rect.x + b.rect.w && y >= b.rect.y && y < b.rect.y + b.rect.h) ?? null
}

/**
 * One click on the road at (x, y), art px, with these boards and riders on screen. A hit on a hog rider's board smokes
 * it (a new board starts from clear); a miss keeps the board already smoking going, if it's still on screen. A click on
 * a rider does neither: they're in front of the boards. `fired` on the click that fills it.
 */
export function smokeClick(
  s: Smoker,
  boards: readonly BoardInView[],
  x: number,
  y: number,
  nowMs: number,
  riders: readonly Rect[] = [],
): { smoker: Smoker; fired: boolean } {
  if (onARider(riders, x, y)) return { smoker: s, fired: false }
  const hit = hogBoardAt(boards, x, y)
  const going = s.n !== null && crankLevel(s.crank, nowMs) > 0 && boards.some((b) => b.n === s.n)
  const n = hit ? hit.n : going ? s.n : null
  if (n === null) return { smoker: s, fired: false }
  const r = crankHog(n === s.n ? s.crank : CRANK_IDLE, nowMs)
  return { smoker: { n, crank: r.crank }, fired: r.fired }
}

/** What the picture says, for screen readers. */
export const PULLED_PORK = 'Pulled pork? Yeah, I cranked my hog today too.'

/**
 * How the pulled pork washes in, ms. The whole app swells, tilts and churns away like water over `waveMs`, its colours
 * running as it goes; the picture starts coming up through it at `pictureAtMs`, covers the app over `fadeMs`, and
 * sloshes about until it settles `settleMs` after it started. The ripples reach `rippleMaxPx` at their deepest, the
 * colours turn up to `hueMaxDeg` round the wheel and the tilt reaches `tiltMaxDeg`.
 */
export const PORK_WAVE = { waveMs: 1_400, pictureAtMs: 550, fadeMs: 700, settleMs: 2_000, rippleMaxPx: 260, hueMaxDeg: 220, tiltMaxDeg: 4 } as const

export interface WaveLayer {
  /** How far the ripples push the pixels, px. */
  ripple: number
  /** How far round the colour wheel, degrees. */
  hue: number
  /** How far it leans, degrees. */
  tilt: number
  /** How big it's drawn, 1 being its own size. */
  zoom: number
}

const unit = (v: number) => Math.min(1, Math.max(0, v))

/**
 * The wave at `t` ms in: the swells' frequencies (they churn as it goes), the app washing away, and the picture
 * coming up and sloshing until it lies flat and still, its own size, colours true.
 */
export function porkWaveAt(t: number): { swell: readonly [number, number]; app: WaveLayer; picture: WaveLayer; done: boolean } {
  const W = PORK_WAVE
  const rise = unit(t / W.waveMs) ** 2
  const p = unit((t - W.pictureAtMs) / W.settleMs)
  const calm = (1 - p) ** 1.6
  // the picture sloshes back and forth as it settles
  const slosh = 0.65 + 0.35 * Math.cos(p * Math.PI * 5)
  return {
    swell: [0.003 + 0.0015 * Math.sin(t / 130), 0.016 + 0.006 * Math.sin(t / 90)],
    app: { ripple: W.rippleMaxPx * rise, hue: W.hueMaxDeg * rise, tilt: W.tiltMaxDeg * rise * Math.sin(t / 140), zoom: 1 + 0.05 * rise },
    picture: { ripple: W.rippleMaxPx * calm * slosh, hue: W.hueMaxDeg * calm, tilt: 2 * W.tiltMaxDeg * calm * Math.sin(t / 110), zoom: 1 + 0.35 * calm },
    done: t >= W.pictureAtMs + W.settleMs,
  }
}

/**
 * The other way in, off the bike: ask its own question. "Pulled pork?" typed into the coach chat or a workout or route
 * search plays it instead (any case, a space or none). The chat needs the question mark, because "pulled pork" is
 * also an answer to the coach asking what you ate; a search takes it with or without.
 */
export function asksForPulledPork(text: string, where: 'chat' | 'search'): boolean {
  return (where === 'chat' ? /^\s*pulled\s*pork\s*\?+\s*$/i : /^\s*pulled\s*pork\s*\?*\s*$/i).test(text)
}
