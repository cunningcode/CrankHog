import { useEffect, useRef } from 'react'
import { ART_H, CLEAR, Raster, renderFrame, SpriteCache, type FrameCaches } from '@core/pixel-road'
import { snapshotLayout, snapshotScene } from '@core/pixel-road/snapshot'
import { rasterSprite } from '@core/pixel-road/sprites'
import { W as SPRITE_W } from '@core/pixel-road/sprite-parts'
import { wearsExtras } from '@core/pixel-road/extras'
import type { Look } from '@core/wardrobe'
import type { PhotoBox } from '@core/pixel-road/clav-head'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { paintPhotoHead, usePhotoHead } from '../../wardrobe/photo-head'
import { NEAR_CROP, type Crop } from './crops'

// The Pixel Road's rider in a look, for the Wardrobe page and the wardrobe
// lab: on the real road, by day or by night, cropped round the rider (and
// their pet and trail); or the sprite alone, blown up, to see every pixel.

const caches: FrameCaches = { sprites: new SpriteCache(512), sky: new Map() }

/** The art's width the scenes are drawn at: wide enough for any crop. */
const SCENE_W = 600
/** Where the rider's wheels touch the road in the snapshot, art px down the frame. */
const WHEELS_Y = 184
/** The extras' animation tick, s (frame.ts counts the same). */
const TICK_S = 0.11

/**
 * Draws `src` (art px) into the canvas at a whole-number scale, without smoothing. With a photo head (`photos`, art px
 * in `src`), the canvas is drawn at the screen's own resolution instead, as wide as it shows, so the photo is sharp
 * over the pixels (its CSS size stays the same: the components give it one).
 */
function blit(el: HTMLCanvasElement, src: ImageData, scale: number, photos: readonly PhotoBox[] = []): void {
  const off = document.createElement('canvas')
  off.width = src.width
  off.height = src.height
  off.getContext('2d')!.putImageData(src, 0, 0)
  const dpr = window.devicePixelRatio || 1
  const k = photos.length > 0 ? Math.max(1, Math.round(((el.clientWidth || src.width * scale) * dpr) / src.width)) : scale
  el.width = src.width * k
  el.height = src.height * k
  const ctx = el.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(off, 0, 0, el.width, el.height)
  for (const p of photos) paintPhotoHead(ctx, p, k)
}

/** One frame of the rider in `look` on the study stretch of road, cropped, and where a photo head goes in it. */
function sceneImage(look: Look, night: number, crop: Crop, tick: number, photoHead: boolean): { image: ImageData; photos: PhotoBox[] } {
  const layout = snapshotLayout(SCENE_W, ART_H, 1)
  const { scene } = snapshotScene({ rideId: 'wardrobe-study', distanceM: 3_400, movingS: 0, endedAt: 0 }, layout, { timeZone: 'UTC', offsetMin: 0 })
  const image = new ImageData(layout.artW, ART_H)
  const raster = new Raster(layout.artW, ART_H, new Uint32Array(image.data.buffer))
  const shown = renderFrame(raster, { ...scene, night, animS: tick * TICK_S, weather: CLEAR, cast: scene.cast.map((c) => (c.kind === 'rider' ? { ...c, look, photoHead } : c)) }, caches)
  const w = crop.x1 - crop.x0
  const h = crop.y1 - crop.y0
  const out = new ImageData(w, h)
  const x0 = layout.riderX + crop.x0
  const y0 = WHEELS_Y + crop.y0
  for (let y = 0; y < h; y++) out.data.set(image.data.subarray(((y0 + y) * layout.artW + x0) * 4, ((y0 + y) * layout.artW + x0 + w) * 4), y * w * 4)
  const photos = photoHead ? (shown.photos ?? []).map((p) => ({ ...p, x: p.x - x0, y: p.y - y0 })) : []
  return { image: out, photos }
}

/**
 * The rider in `look` on a stretch of the Pixel Road, `night` 0 by day to 1, cropped to `crop`. `animate` plays the
 * wardrobe's extras (a pet walking, a cape in the wind) where Reduce Motion allows; otherwise it's a still.
 */
export function PixelScene({
  look,
  night,
  scale = 2,
  crop = NEAR_CROP,
  animate = false,
  fill = false,
  className,
}: {
  look: Look
  night: number
  scale?: number
  crop?: Crop
  animate?: boolean
  /** As wide as its box (the art scaled to fit); otherwise `scale` CSS px to the art px, never wider than its box. */
  fill?: boolean
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const moving = animate && !reduced && wearsExtras(look)
  const photoHead = usePhotoHead(look)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let tick = 5
    const draw = () => {
      const { image, photos } = sceneImage(look, night, crop, tick, photoHead)
      blit(el, image, scale, photos)
    }
    draw()
    if (!moving) return
    // drawn only while it's on screen and the window is up
    let visible = true
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(el)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || !visible) return
      tick++
      draw()
    }, TICK_S * 1000)
    return () => {
      window.clearInterval(timer)
      io?.disconnect()
    }
  }, [look, night, scale, crop, moving, photoHead])
  return (
    <canvas
      ref={ref}
      className={className}
      // a CSS width of its own, so drawing at the screen's resolution (a photo head) never changes its size
      style={{ borderRadius: 6, display: 'block', imageRendering: 'pixelated', width: fill ? '100%' : (crop.x1 - crop.x0) * scale, maxWidth: '100%', height: 'auto' }}
      aria-hidden
    />
  )
}

/** The rider's sprite alone, blown up `scale` times, on a clear ground. */
export function PixelSprite({ look, standing = false, scale = 4, className }: { look: Look; standing?: boolean; scale?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const photoHead = usePhotoHead(look)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const s = rasterSprite({ kind: 'rider', frame: 1, spoke: 0, tilt: 0, standing, look, photoHead })
    const image = new ImageData(s.w, s.h)
    new Uint32Array(image.data.buffer).set(s.px)
    blit(el, image, scale, photoHead && s.photo ? [{ ...s.photo, x: s.ox + s.photo.x, y: s.oy + s.photo.y }] : [])
  }, [look, standing, scale, photoHead])
  return <canvas ref={ref} className={className} style={{ display: 'block', imageRendering: 'pixelated', width: SPRITE_W * scale }} aria-hidden />
}
