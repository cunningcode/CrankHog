import { useEffect, useRef } from 'react'
import { ART_H, CLEAR, Raster, renderFrame, SpriteCache, type FrameCaches } from '@core/pixel-road'
import { FLAT_ROAD } from '@core/pixel-road/road'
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
 * Riding along (the Locker and the Trough): an easy pace on the flat, the cranks round at a steady cadence, a frame
 * every 80 ms (the crew page's pixel pace; the whole road is drawn each frame, and a slow Mac feels faster).
 */
const RIDE = { mps: 7, rpm: 85, frameMs: 80 }
/** Where on the study road the ride starts, m: the snapshot's own spot. */
const STUDY_M = 3_400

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

/**
 * The study stretch of road, worked out once: its world and scenery come from the seed, the same for every look and
 * frame, and riding along moves only the camera and the rider's wheels and cranks over it.
 */
let study: { layout: ReturnType<typeof snapshotLayout>; scene: ReturnType<typeof snapshotScene>['scene'] } | null = null
function studyRoad() {
  if (!study) {
    const layout = snapshotLayout(SCENE_W, ART_H, 1)
    study = { layout, scene: snapshotScene({ rideId: 'wardrobe-study', distanceM: STUDY_M, movingS: 0, endedAt: 0 }, layout, { timeZone: 'UTC', offsetMin: 0 }).scene }
  }
  return study
}

/**
 * One frame of the rider in `look` on the study stretch of road, cropped, and where a photo head goes in it. `rideS`:
 * that many seconds into riding along it (on the flat, so the wheels stay where the crop has them), pedalling, the pet
 * walking and the trail streaming; left out, the rider stands still on the snapshot's spot.
 */
function sceneImage(look: Look, night: number, crop: Crop, tick: number, photoHead: boolean, rideS?: number): { image: ImageData; photos: PhotoBox[] } {
  const { layout, scene } = studyRoad()
  const riding = rideS !== undefined
  const m = STUDY_M + (rideS ?? 0) * RIDE.mps
  const image = new ImageData(layout.artW, ART_H)
  const raster = new Raster(layout.artW, ART_H, new Uint32Array(image.data.buffer))
  const rider = (c: (typeof scene.cast)[number]) =>
    riding
      ? { ...c, look, photoHead, crankRad: (rideS * RIDE.rpm * Math.PI) / 30, wheelM: m, standing: false, ride: { effort: 0.7, speedKmh: RIDE.mps * 3.6, moving: true, still: false } }
      : { ...c, look, photoHead }
  const shown = renderFrame(
    raster,
    { ...scene, ...(riding ? { road: FLAT_ROAD, cameraM: m } : {}), night, animS: tick * TICK_S, weather: CLEAR, cast: scene.cast.map((c) => (c.kind === 'rider' ? rider(c) : c)) },
    caches,
  )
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
 * wardrobe's extras (a pet walking, a cape in the wind) and `riding` rides along the road, pedalling, where Reduce
 * Motion allows; otherwise it's a still.
 */
export function PixelScene({
  look,
  night,
  scale = 2,
  crop = NEAR_CROP,
  animate = false,
  riding = false,
  fill = false,
  className,
}: {
  look: Look
  night: number
  scale?: number
  crop?: Crop
  animate?: boolean
  /** Riding along the road, pedalling, rather than standing on it (where Reduce Motion allows). */
  riding?: boolean
  /** As wide as its box (the art scaled to fit); otherwise `scale` CSS px to the art px, never wider than its box. */
  fill?: boolean
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const rides = riding && !reduced
  const moving = rides || (animate && !reduced && wearsExtras(look))
  const photoHead = usePhotoHead(look)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let tick = 5
    let rideS = 0
    const draw = () => {
      const { image, photos } = sceneImage(look, night, crop, tick, photoHead, rides ? rideS : undefined)
      blit(el, image, scale, photos)
    }
    draw()
    if (!moving) return
    // drawn only while it's on screen and the window is up
    let visible = true
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(el)
    const stepMs = rides ? RIDE.frameMs : TICK_S * 1000
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || !visible) return
      rideS += stepMs / 1000
      tick = 5 + Math.floor(rideS / TICK_S)
      draw()
    }, stepMs)
    return () => {
      window.clearInterval(timer)
      io?.disconnect()
    }
  }, [look, night, scale, crop, moving, rides, photoHead])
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
