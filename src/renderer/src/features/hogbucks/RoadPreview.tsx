import { useEffect, useRef } from 'react'
import { ART_H, CLEAR, createWorld, packWeather, PX_PER_M, Raster, renderFrame, seedFromId, SpriteCache, type FrameCaches, type RoadShape, type ScenePacks, type WeatherNow } from '@core/pixel-road'
import { packsOfItem, type RoadPacks } from '@core/hogbucks/road'
import type { Look } from '@core/wardrobe'
import { crowdNames } from '../../hogbucks/road'
import { useReducedMotion } from '../../ui/use-reduced-motion'

// A road pack on the Pixel Road, for the shop: the rider climbing a hill to a
// summit just ahead (so the fans and the band have somewhere to stand), with
// the pack on, by day or by night. Animated in the item's dialog where Reduce
// Motion allows; a still on the shelf.

const caches: FrameCaches = { sprites: new SpriteCache(64), sky: new Map() }
const TICK_S = 0.11
const WORLD = createWorld(seedFromId('road-pack-preview'))
const CAMERA_M = 1_260
/** The hill: its top this far ahead of the rider, m, this high and this wide (art px, m). */
const TOP_AHEAD_M = 11
const HILL: RoadShape = (() => {
  const h = (m: number) => 17 * Math.exp(-(((m - CAMERA_M - TOP_AHEAD_M) / 17) ** 2)) - 5
  return { height: h, bridge: () => 0, poseGradePct: (m) => ((h(m + 0.5) - h(m - 0.5)) / PX_PER_M) * 80 }
})()

function frame(p: RoadPacks, look: Look, artW: number, night: number, tick: number, still: boolean): ImageData {
  const riderX = Math.round(artW * 0.3)
  const t = tick * TICK_S
  const weather: WeatherNow = p.weather && p.weather !== 'meteors' && !p.moon ? packWeather(p.weather) : CLEAR
  // a show of fireworks on a loop: three bursts a little over a second apart, then a pause
  const loop = (t % 6) + 0.2
  const packs: ScenePacks = {
    sunset: p.sunset,
    moon: p.moon,
    meteors: p.weather === 'meteors',
    snowLies: p.weather === 'snow' && !p.moon,
    storm: p.weather === 'sandstorm' && !p.moon,
    crowd: p.crowd ? crowdNames() : null,
    mariachi: p.mariachi,
    bursts: p.fireworks ? [0, 1, 2].map((n) => ({ ageS: loop - n * 1.15, n })).filter((b) => b.ageS >= 0) : undefined,
    still,
  }
  const image = new ImageData(artW, ART_H)
  const raster = new Raster(artW, ART_H, new Uint32Array(image.data.buffer))
  renderFrame(
    raster,
    {
      world: WORLD,
      artW,
      riderX,
      cameraM: CAMERA_M,
      animS: t,
      weather,
      night,
      cast: [{ kind: 'rider', x: riderX, crankRad: t * 9, wheelM: CAMERA_M + t * 6, standing: true, look, ride: { effort: 0.9, speedKmh: 14, moving: true, still } }],
      boards: null,
      road: HILL,
      packs,
    },
    caches,
  )
  return image
}

/** Draws rows `top` to `bottom` of `src` (art px) into the canvas at a whole-number scale, without smoothing. */
function blit(el: HTMLCanvasElement, src: ImageData, scale: number, top: number, bottom: number): void {
  const off = document.createElement('canvas')
  off.width = src.width
  off.height = src.height
  off.getContext('2d')!.putImageData(src, 0, 0)
  const h = bottom - top
  el.width = src.width * scale
  el.height = h * scale
  const ctx = el.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(off, 0, top, src.width, h, 0, 0, el.width, el.height)
}

/** The road with shop item `id`'s pack on, `artW` art px wide and rows `rows` of the frame, at a whole-number `scale`. */
export function RoadPreview({
  id,
  look,
  artW = 240,
  rows = [0, ART_H],
  scale = 1,
  night = 0,
  animate = false,
  className,
}: {
  id: string
  look: Look
  artW?: number
  rows?: readonly [number, number]
  scale?: number
  night?: number
  animate?: boolean
  className?: string
}) {
  const [top, bottom] = rows
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const moving = animate && !reduced
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const p = packsOfItem(id)
    let tick = 14
    blit(el, frame(p, look, artW, night, tick, reduced), scale, top, bottom)
    if (!moving) return
    let visible = true
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(el)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || !visible) return
      tick++
      blit(el, frame(p, look, artW, night, tick, false), scale, top, bottom)
    }, TICK_S * 1000)
    return () => {
      window.clearInterval(timer)
      io?.disconnect()
    }
  }, [id, look, artW, scale, night, moving, reduced, top, bottom])
  return <canvas ref={ref} className={className} style={{ borderRadius: 6, display: 'block', imageRendering: 'pixelated' }} aria-hidden data-testid={`road-preview-${id}`} />
}
