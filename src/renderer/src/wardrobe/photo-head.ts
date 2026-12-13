// The secret rider's photo head in 2D: the approved photo itself (the Clav
// coach's own cut-out, head with its jaw shut over it; Taryn Segal, Free Art
// License 1.3, credited in coach/toon/heads/ATTRIBUTION.md), drawn sharp at
// the screen's own resolution over the pixel body, never pixelated. Core says
// where it goes (pixel-road/clav-head.ts `photoOver`: the frame's `photos`,
// the figure's `figurePhoto`); this loads the two files once, puts them
// together, and draws the result at each size asked for, resampled once and
// kept, so a frame only copies pixels. Until both files are in, nothing is
// drawn and the callers ask core for the pixel head instead, so the rider
// always has a head (and a test, with no images, sees the pixel head).
//
// It never moves on its own: no bob, no wobble, so Reduce Motion has nothing
// to stop. The photo keeps its own natural skin and is never tinted.
import { useEffect, useState } from 'react'
import { CLAV_PHOTO, type PhotoBox } from '@core/pixel-road/clav-head'
import { CLAV_HAIR, riderOf, type Look } from '@core/wardrobe'
import headUrl from '../coach/toon/heads/clav-nyfw-2026-head.webp'
import jawUrl from '../coach/toon/heads/clav-nyfw-2026-jaw.webp'
import { isNative } from '../platform/native'

/** The sticker edge round the back of the head, as near the photo's own white edge as makes no difference. */
const EDGE = '#fafafa'
/** Sizes kept at once: a page shows the photo at one or two sizes, a resize adds one. */
const KEEP = 12

let photo: HTMLCanvasElement | null = null
let back: HTMLCanvasElement | null = null
let started = false
const waiting = new Set<() => void>()
const sizes = new Map<string, HTMLCanvasElement>()

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, w)
  c.height = Math.max(1, h)
  return c
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function start(): void {
  if (started || typeof document === 'undefined' || typeof Image === 'undefined') return
  started = true
  // the secret rider is never in the iPhone build (catalog.ts `secret`, the shop's `noPhone`, friendLook): should a
  // look of it ever get there, it keeps the pixel head
  if (isNative()) return
  void Promise.all([load(headUrl), load(jawUrl)])
    .then(([head, jaw]) => {
      const { x, y, w, h } = CLAV_PHOTO.crop
      const c = canvas(w, h)
      const ctx = c.getContext('2d')
      if (!ctx) return
      // the jaw (shut) over the head, on the same square, cut to the photo's own bounds
      ctx.drawImage(head, -x, -y)
      ctx.drawImage(jaw, -x, -y)
      photo = c
      back = backOf(c)
      for (const on of [...waiting]) on()
      waiting.clear()
    })
    // a file that won't load leaves the pixel head on, as it is until one does
    .catch(() => undefined)
}

/**
 * The back of the head, for an avatar turning round: the photo's outline in its hair, inside a white edge like the
 * sticker's own, turned round.
 */
function backOf(src: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = src
  const out = canvas(w, h)
  const ctx = out.getContext('2d')
  const inner = canvas(w, h)
  const ictx = inner.getContext('2d')
  if (!ctx || !ictx) return out
  ctx.drawImage(src, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = EDGE
  ctx.fillRect(0, 0, w, h)
  const k = 0.92
  ictx.drawImage(src, (w * (1 - k)) / 2, (h * (1 - k)) / 2, w * k, h * k)
  ictx.globalCompositeOperation = 'source-in'
  ictx.fillStyle = CLAV_HAIR
  ictx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(inner, 0, 0)
  // turned round, as the pixel head is from behind
  const flipped = canvas(w, h)
  const f = flipped.getContext('2d')
  if (!f) return out
  f.translate(w, 0)
  f.scale(-1, 1)
  f.drawImage(out, 0, 0)
  return flipped
}

/** Whether the photo is in, starting to load it the first time it's asked. */
export function photoHeadReady(): boolean {
  start()
  return photo !== null
}

/** Calls `on` once the photo is in (straight away if it already is); returns the way to stop waiting. */
export function onPhotoHead(on: () => void): () => void {
  start()
  if (photo) {
    on()
    return () => undefined
  }
  waiting.add(on)
  return () => waiting.delete(on)
}

/** `src` resampled to w × h, halving first while it's over twice as big, so a big shrink stays sharp rather than grainy. */
function resample(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  let cur = src
  while (cur.width >= w * 2 && cur.height >= h * 2) {
    const half = canvas(Math.ceil(cur.width / 2), Math.ceil(cur.height / 2))
    const ctx = half.getContext('2d')
    if (!ctx) break
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cur, 0, 0, half.width, half.height)
    cur = half
  }
  const out = canvas(w, h)
  const ctx = out.getContext('2d')
  if (!ctx) return out
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cur, 0, 0, w, h)
  return out
}

/** The photo (or the back of it) at exactly w × h device px, made once and kept. */
function sized(w: number, h: number, behind: boolean): HTMLCanvasElement | null {
  const src = behind ? back : photo
  if (!src || w < 1 || h < 1) return null
  const key = `${w}x${h}${behind ? 'b' : ''}`
  let c = sizes.get(key)
  if (c) {
    // the newest last, so the oldest goes first
    sizes.delete(key)
    sizes.set(key, c)
    return c
  }
  c = resample(src, w, h)
  sizes.set(key, c)
  if (sizes.size > KEEP) {
    const oldest = sizes.keys().next().value
    if (oldest !== undefined) sizes.delete(oldest)
  }
  return c
}

/** A photo box's size on the screen, whole device px, at `k` device px per art px. */
export function photoSize(box: PhotoBox, k: number): { w: number; h: number } {
  return { w: Math.max(1, Math.round(box.w * k)), h: Math.max(1, Math.round(box.h * k)) }
}

/**
 * Draws the photo for `box` (art px) onto `ctx`, whose pixels are device px: `k` of them per art px, the art's top-left
 * at (`ox`, `oy`). Snapped to whole device px, so it's never blurred by landing between them. Nothing until it's in.
 */
export function paintPhotoHead(ctx: CanvasRenderingContext2D, box: PhotoBox, k: number, ox = 0, oy = 0): void {
  const { w, h } = photoSize(box, k)
  const img = sized(w, h, !!box.back)
  if (!img) return
  ctx.drawImage(img, Math.round(ox + box.x * k), Math.round(oy + box.y * k))
}

/**
 * A canvas just the photo's size, laid over a picture of pixel art and moved about as the head moves (no bigger than
 * the photo, so a full window costs nothing much): `show` puts it where `box` (art px) is in art drawn `k` device px to
 * the art px, the art's top-left at (`ox`, `oy`) CSS px in the canvas's offset parent. Inside something scaled `zoom`
 * times by CSS (the avatar closing in), `k` counts the zoom, so the photo is drawn for the size it's seen at. It redraws
 * only when the photo's size changes and moves only when its place does, so a frame that changes nothing costs nothing.
 */
export class PhotoHeadOverlay {
  private w = 0
  private h = 0
  private back = false
  private css = 0
  private x = Number.NaN
  private y = Number.NaN
  private shown = false

  constructor(private readonly el: HTMLCanvasElement) {
    el.style.display = 'none'
  }

  show(box: PhotoBox | null | undefined, k: number, ox: number, oy: number, dpr: number, zoom = 1): void {
    const el = this.el
    if (!box || !photoHeadReady() || k <= 0 || dpr <= 0) {
      if (this.shown) {
        el.style.display = 'none'
        this.shown = false
      }
      return
    }
    // as photoSize, without an object a frame
    const w = Math.max(1, Math.round(box.w * k))
    const h = Math.max(1, Math.round(box.h * k))
    const behind = !!box.back
    const css = dpr * zoom
    if (w !== this.w || h !== this.h || behind !== this.back || css !== this.css) {
      const img = sized(w, h, behind)
      if (!img) return
      el.width = w
      el.height = h
      el.style.width = `${w / css}px`
      el.style.height = `${h / css}px`
      const ctx = el.getContext('2d')
      ctx?.clearRect(0, 0, w, h)
      ctx?.drawImage(img, 0, 0)
      this.w = w
      this.h = h
      this.back = behind
      this.css = css
    }
    // whole device px, where the art's own pixels fall
    const x = Math.round(ox * css + box.x * k)
    const y = Math.round(oy * css + box.y * k)
    if (x !== this.x || y !== this.y) {
      el.style.transform = `translate(${x / css}px, ${y / css}px)`
      this.x = x
      this.y = y
    }
    if (!this.shown) {
      el.style.display = 'block'
      this.shown = true
    }
  }

  hide(): void {
    this.show(null, 0, 0, 0, 1)
  }
}

/** Whether to draw `look` with the photo head: it's the secret rider's, and the photo is in (loading it the first time). */
export function wantsPhotoHead(look: Look | undefined | null): boolean {
  return !!look && riderOf(look.jersey) === 'clav' && photoHeadReady()
}

/** Whether `look` gets the photo head now, rendering again once the photo comes in. */
export function usePhotoHead(look: Look | undefined | null): boolean {
  const wants = !!look && riderOf(look.jersey) === 'clav'
  const [ready, setReady] = useState(() => wants && photoHeadReady())
  useEffect(() => {
    if (!wants) return
    return onPhotoHead(() => setReady(true))
  }, [wants])
  return wants && ready
}

let scratch: { canvas: HTMLCanvasElement; image: ImageData } | null = null
/** A canvas and image of exactly w × h to put art's pixels through, kept between calls (drawing is synchronous). */
function scratchFor(w: number, h: number): { canvas: HTMLCanvasElement; image: ImageData } | null {
  if (scratch?.image.width !== w || scratch.image.height !== h) {
    if (typeof ImageData === 'undefined') return null
    const c = scratch?.canvas ?? canvas(w, h)
    c.width = w
    c.height = h
    scratch = { canvas: c, image: new ImageData(w, h) }
  }
  return scratch
}

function blitArt(ctx: CanvasRenderingContext2D, px: Uint32Array, w: number, h: number, k: number): void {
  const s = scratchFor(w, h)
  if (!s) return
  new Uint32Array(s.image.data.buffer).set(px)
  s.canvas.getContext('2d')?.putImageData(s.image, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(s.canvas, 0, 0, w * k, h * k)
}

/**
 * Pixel art (`px`, w × h, packed as Art keeps it) into a canvas: as it is, one canvas px to the art px, when there's no
 * photo head; with one (`photos`, art px), at the screen's own resolution for the canvas's CSS width, the pixels kept
 * crisp and the photo sharp over them, then `over` (art laid back over the photo: the watch-along's cloud). The
 * canvas's CSS size has to come from its styles, as its pixel size changes.
 */
export function paintArtWithPhotos(el: HTMLCanvasElement | null, px: Uint32Array, w: number, h: number, photos: readonly PhotoBox[] = [], over?: Uint32Array): void {
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  if (photos.length === 0 || !photoHeadReady()) {
    if (el.width !== w) el.width = w
    if (el.height !== h) el.height = h
    const s = scratchFor(w, h)
    if (!s) return
    new Uint32Array(s.image.data.buffer).set(px)
    ctx.putImageData(s.image, 0, 0)
    return
  }
  const dpr = window.devicePixelRatio || 1
  const k = Math.max(1, Math.round(((el.clientWidth || w) * dpr) / w))
  if (el.width !== w * k) el.width = w * k
  if (el.height !== h * k) el.height = h * k
  ctx.clearRect(0, 0, el.width, el.height)
  blitArt(ctx, px, w, h, k)
  for (const p of photos) paintPhotoHead(ctx, p, k)
  if (over) blitArt(ctx, over, w, h, k)
}
