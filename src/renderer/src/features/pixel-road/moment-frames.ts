// The Pixel Road's frames for a ride moment (moments/compose.ts): while the window is captured the road holds still
// on the frame it last drew, and the moment gets that frame twice, as shown and drawn again with none of the rider's
// road packs, so the packs (and the friends' names on the fans' signs) never reach a moment, nor the shop's silly shelf
// (named stars, statues, named climbs, friends' boards), nor friends riding alongside (Ride with friends: the moment
// is kept with the ride and can be shared, so who was out, and their watts, stay out of it; the loop hides their
// tags as it holds, `onHold`). A hold lasts HOLD_MS at most, so a capture that never comes back can't stop the road.
import { Raster, renderFrame, type FrameCaches, type SceneInput, type WeatherNow } from '@core/pixel-road'

/** The longest the road holds still for a capture, ms. */
export const HOLD_MS = 2_500

export interface RoadSource {
  raster: Raster
  caches: FrameCaches
  /** The scene the raster shows now, and the ride's own weather (no weather pack) at that moment. */
  scene: SceneInput | null
  natural: WeatherNow | null
  heldUntil: number
  /** Called as a moment holds the road: the loop takes its friends' tags off the page. */
  onHold?: () => void
}

export interface RoadMomentFrames {
  el: HTMLCanvasElement
  /** What the canvas shows, and the same frame with no packs, art px, `w` across. */
  shown: Uint32Array
  plain: Uint32Array
  w: number
  h: number
  release(): void
}

const sources = new Map<HTMLCanvasElement, RoadSource>()

/** A Pixel Road loop's canvas, for moments to find; forgotten when the loop stops. */
export function roadSource(el: HTMLCanvasElement, raster: Raster, caches: FrameCaches): { source: RoadSource; forget: () => void } {
  const source: RoadSource = { raster, caches, scene: null, natural: null, heldUntil: 0 }
  sources.set(el, source)
  return { source, forget: () => sources.get(el) === source && sources.delete(el) }
}

/** Whether the loop should leave the canvas as it is (a moment is being taken). */
export const roadHeld = (s: RoadSource, now: number): boolean => now < s.heldUntil

/**
 * Holds the road on `el` still and hands back its frame as shown and with no packs and no friends, or null when it
 * shows none of them (or isn't a Pixel Road): then there's nothing to take out of the picture, and nothing holds.
 */
export function holdRoadForMoment(el: HTMLCanvasElement, now = performance.now()): RoadMomentFrames | null {
  const s = sources.get(el)
  const scene = s?.scene
  const friends = !!scene?.cast.some((k) => k.kind === 'friend')
  if (!s || !scene || !(scene.packs || scene.silly || friends)) return null
  s.heldUntil = now + HOLD_MS
  s.onHold?.()
  const { w, h } = s.raster
  const plain = new Raster(w, h)
  // with no packs, none of the shop's silly shelf (friends' names and words on stars, signs, statues and boards), and
  // no friends riding alongside
  const cast = friends ? scene.cast.filter((k) => k.kind !== 'friend') : scene.cast
  renderFrame(plain, { ...scene, cast, packs: null, silly: null, billboards: scene.billboards ? { ...scene.billboards, friends: [] } : scene.billboards, weather: s.natural ?? scene.weather }, s.caches)
  return { el, shown: s.raster.px.slice(), plain: plain.px, w, h, release: () => (s.heldUntil = 0) }
}

/** The Pixel Road canvases a moment could show: the full window's while it's up, never the ride screen's under it. */
export function roadCanvases(): HTMLCanvasElement[] {
  const within = document.querySelector('[data-testid="ride-expanded"]') ?? document
  return [...within.querySelectorAll<HTMLCanvasElement>('canvas[data-testid="pixel-road"]')].filter((c) => sources.has(c))
}
