// Where things sit on the Pixel Road's screen. The art is always 216 pixels
// tall and as wide as the panel needs, scaled by a whole number of device
// pixels so every art pixel is the same size. The metric boxes float in a band
// across the top of the sky; the riders live in the lower part of the frame,
// and the tests prove the two never meet. In the full-window view the art
// fills the window instead (pixelFillLayout), at the same whole-pixel scale.
import { MAX_GAP_M } from '../coach/ride-along'
import { clamp } from './noise'
import { ROAD_HEIGHT_MAX } from './road'
import type { CastKind, Sprite } from './sprites'

export const ART_H = 216
export const ART_W_MIN = 288
export const ART_W_MAX = 960

/** Vertical bands of the scene, art px. */
export const HORIZON = 116
export const MID_BASE = 146
export const OBJ_BASE = 152
export const ROAD_BASE = 174
export const BAND = 12
/**
 * Lanes: how far down the road band each rider's wheels touch. The coach and Sir Loin take the far one; a friend's
 * ghost rides between, just behind your shoulder when you're level, drawn before you, and so do friends riding at the
 * same time.
 */
export const LANE: Readonly<Record<CastKind, number>> = { rider: 10, coach: 5, hog: 5, ghost: 7, friend: 7 }

/** The floating metric boxes, in CSS px. */
export const HUD_CSS = {
  wide: { inset: 10, boxH: 46, gap: 8 },
  narrow: { inset: 6, boxH: 34, gap: 4 },
  narrowBelowCssW: 560,
} as const

/** Sir Loin is drawn while he is within this many metres (as in the ride-along). */
export const HOG_IN_SHOT_M = 70
/** A friend's ghost is drawn while it is within this many metres; level with you it rides where you do. */
export const GHOST_IN_SHOT_M = 80

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface PixelLayout {
  artW: number
  /** The panel's width, CSS px. */
  cssW: number
  /** The art's height, CSS px: the panel's, on the ride screen. */
  cssH: number
  /** CSS pixels per art pixel: a whole number of device pixels, except on panels past the art's width limits. */
  cssPerArt: number
  /** The canvas's width, CSS px: the panel's, or up to one art pixel wider and centred, so every art pixel is the same size. */
  canvasCssW: number
  /** Where the canvas's left edge sits in the panel, CSS px (zero or a little negative). */
  offsetX: number
  /**
   * Where the canvas's top edge sits in the panel, CSS px: zero on the ride screen. Filling a window, the art stands on
   * its bottom edge, so this is the sky going over the top (negative), or the room left above art too narrow to be any
   * bigger (positive).
   */
  offsetY: number
  /** The band the metric boxes float in, art px (none filling a window, which has its own numbers). The coach's bubble stays under it. */
  hud: Rect
  hudCss: { inset: number; boxH: number; gap: number }
  /** Where the rider rides, art px from the left. */
  riderX: number
}

/** Lays the scene out for a panel `cssW` wide on a screen with `dpr` device pixels per CSS pixel. */
export function pixelLayout(cssW: number, dpr: number): PixelLayout {
  const w = Math.max(1, cssW)
  const d = dpr > 0 ? dpr : 1
  const targetH = clamp(w * 0.4, 200, 340)
  // a whole number of device pixels per art pixel, never much under one CSS pixel, and big enough that the art
  // never needs to be wider than its widest
  const k = Math.max(Math.ceil(d * 0.95), Math.round((d * targetH) / ART_H), Math.ceil((d * w) / ART_W_MAX), 1)
  const exact = k / d
  const fit = Math.ceil(w / exact)
  const artW = clamp(fit, ART_W_MIN, ART_W_MAX)
  // at the exact scale the canvas overhangs the panel by under one art pixel, split between the two sides; only a
  // panel too narrow for the narrowest art stretches instead
  const cssPerArt = artW === fit ? exact : w / artW
  const canvasCssW = artW * cssPerArt
  const hudCss = w < HUD_CSS.narrowBelowCssW ? HUD_CSS.narrow : HUD_CSS.wide
  return {
    artW,
    cssW: w,
    cssH: ART_H * cssPerArt,
    cssPerArt,
    canvasCssW,
    offsetX: (w - canvasCssW) / 2,
    offsetY: 0,
    hud: { x: 0, y: 0, w: artW, h: (hudCss.inset + hudCss.boxH) / cssPerArt },
    hudCss,
    riderX: riderXFor(artW),
  }
}

/**
 * Filling a window, at most this many rows off the top of the sky go over the top: above the sun, the moon and the
 * stars. Rather than lose more, the art is a size smaller, with sky above it, unless that size is too small or too
 * wide (a short, wide window on a screen of big pixels).
 */
export const SKY_CROP_MAX = 24

/**
 * Lays the scene out to fill a box `cssW` by `cssH` (the full-window view), every art pixel still a whole number of
 * device pixels. The art stands on the box's bottom edge, so the riders and the road are never cut off (in any box up
 * to four times as wide as it is tall: past that, the art's widest is too tall for it), and is made
 * big enough to cover its height, unless that would put more than the top of the sky over the top (SKY_CROP_MAX): then
 * it's a size smaller, with room above it that the page fills with sky. Its width is the box's, to under one art
 * pixel, as on the ride screen; a box too narrow for the narrowest art at that size gets smaller art, as wide as the
 * box, with room above it too. There are no metric boxes: the full window has its own numbers, and keeps the coach's
 * bubble under its controls itself (BubbleFloor).
 */
export function pixelFillLayout(cssW: number, cssH: number, dpr: number): PixelLayout {
  const w = Math.max(1, cssW)
  const h = Math.max(1, cssH)
  const d = dpr > 0 ? dpr : 1
  const least = Math.max(1, Math.ceil(d * 0.95))
  // device pixels per art pixel: enough to cover the height, never much under one CSS pixel, and big enough that the
  // art never needs to be wider than its widest
  let k = Math.max(least, Math.ceil((d * h) / ART_H), Math.ceil((d * w) / ART_W_MAX))
  // covering it would lose more than the top of the sky: a size smaller, if that's allowed
  if ((k * ART_H - d * h) / k > SKY_CROP_MAX && k - 1 >= least && Math.ceil((d * w) / (k - 1)) <= ART_W_MAX) k -= 1
  // a tall, narrow box: the narrowest art must fit across it (overhanging by under one art pixel), the riders spread
  // over all of it
  if (Math.ceil((w * d) / k) < ART_W_MIN) k = Math.max(least, Math.ceil((d * w) / (ART_W_MIN - 1)) - 1)
  const exact = k / d
  const fit = Math.ceil(w / exact)
  const artW = clamp(fit, ART_W_MIN, ART_W_MAX)
  // only a box too narrow for the narrowest art even at one CSS pixel stretches, as on the ride screen
  const cssPerArt = artW === fit ? exact : w / artW
  const canvasCssW = artW * cssPerArt
  const artH = ART_H * cssPerArt
  const offsetY = h - artH
  return {
    artW,
    cssW: w,
    cssH: artH,
    cssPerArt,
    canvasCssW,
    offsetX: (w - canvasCssW) / 2,
    offsetY,
    hud: { x: 0, y: 0, w: artW, h: 0 },
    hudCss: w < HUD_CSS.narrowBelowCssW ? HUD_CSS.narrow : HUD_CSS.wide,
    riderX: riderXFor(artW),
  }
}

/** Whether two layouts put everything in the same place, so a resize that changes nothing redraws nothing. */
export function sameLayout(a: PixelLayout, b: PixelLayout): boolean {
  return a.artW === b.artW && a.cssW === b.cssW && a.cssPerArt === b.cssPerArt && a.offsetY === b.offsetY && a.hud.h === b.hud.h
}

/** Where the rider rides, art px from the left: a third of the way across, so there's road ahead to see. */
function riderXFor(artW: number): number {
  return Math.round(clamp(artW * 0.32, 96, 260))
}

/** Where a rider sits across the screen, art px, from their gap to you in metres (positive is ahead). */
export function castScreenX(l: PixelLayout, kind: CastKind, gapM: number): number {
  if (kind === 'rider') return l.riderX
  // level with you, the coach rides a wheel ahead in the far lane and Sir Loin a little further, so nobody is drawn on top of anyone
  if (kind === 'coach') return l.riderX + 26 + clamp(gapM / MAX_GAP_M, -1, 1) * l.artW * 0.28
  if (kind === 'ghost') return l.riderX + clamp(gapM / GHOST_IN_SHOT_M, -1, 1) * l.artW * 0.5
  // friends riding at the same time ride level with you for now (the frame loop spreads them, friendOffsetPx)
  if (kind === 'friend') return l.riderX
  return l.riderX + 56 + clamp(gapM / HOG_IN_SHOT_M, -1.2, 1.2) * l.artW * 0.46
}

/**
 * The screen rectangle a rider's pixels cover, art px, and the secret rider's photo head over them (the whole pixels it
 * touches). `roadHeight` is the drawn road's height there; `bob` lifts a standing rider.
 */
export function castBox(kind: CastKind, screenX: number, roadHeight: number, sprite: Pick<Sprite, 'box' | 'photo'>, bob = 0): Rect {
  const x = Math.round(screenX)
  const y = Math.round(ROAD_BASE - roadHeight + LANE[kind]) - bob
  let { x0, y0, x1, y1 } = sprite.box
  const p = sprite.photo
  if (p) {
    x0 = Math.min(x0, Math.floor(p.x))
    y0 = Math.min(y0, Math.floor(p.y))
    x1 = Math.max(x1, Math.ceil(p.x + p.w) - 1)
    y1 = Math.max(y1, Math.ceil(p.y + p.h) - 1)
  }
  return { x: x + x0, y: y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** The highest the road can put a rider's wheels, art px from the top (for reasoning about the HUD band). */
export const HIGHEST_CONTACT = ROAD_BASE - ROAD_HEIGHT_MAX

/**
 * The tip of the coach's speech bubble, art px over their wheels: a little sky over the tallest coach's head. When
 * something above pushes the bubble down, BUBBLE_GIVE art px of that sky may close up and the coach still shows whole;
 * past that the bubble stays where it is (a test checks every coach, tilted, standing and bobbing).
 */
export const BUBBLE_TIP = 48
export const BUBBLE_GIVE = 4

/**
 * The tallest of the cast over the far lane's wheels, art px: Sir Loin standing, cap and all (a test checks every rider,
 * in every look, and the coaches, Sir Loin and a ghost).
 */
export const CAST_REACH = 46

/**
 * Filling a window (pixelFillLayout): the highest any rider's pixels can reach, CSS px down the box, on the highest road
 * the scene draws. Nothing over the picture that ends above it ever covers a rider.
 */
export function castTopCss(l: PixelLayout): number {
  return l.offsetY + (HIGHEST_CONTACT + LANE.coach - CAST_REACH) * l.cssPerArt
}
