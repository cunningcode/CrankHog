import { useEffect, useRef, useState } from 'react'
import type { Look } from '@core/wardrobe/look'
import { carriedM } from '@core/community/watch'
import {
  ART_H,
  castScreenX,
  createWorld,
  followCamera,
  hillsRoad,
  nightAmount,
  pixelFillLayout,
  placeForZone,
  PX_PER_M,
  Raster,
  reliefRoad,
  renderFrame,
  SpriteCache,
  standingNext,
  steadyRise,
  weatherNow,
  weatherTimeline,
  biomeAt,
  type FrameCaches,
  type PixelLayout,
  type World,
  type WeatherTimeline,
} from '@core/pixel-road'
import { watchViewStore } from '../../community/watch-view'
import { currentPace } from '../journeys/frame-pace'
import { useReducedMotion } from '../../ui/use-reduced-motion'

// A friend's ride on the Pixel Road, on the Watch page: their world (the same
// seed their screen draws), their kit, their cadence, the grade they're on,
// carried along between the ticks that come every two seconds. Only them on
// the road: the coach and Sir Loin are theirs to see.

const FRAME_MS = 1000 / 30

function clockNight(): number {
  let zone: string | undefined
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    zone = undefined
  }
  const now = Date.now()
  return nightAmount(now, placeForZone(zone, new Date(now).getTimezoneOffset()))
}

export function WatchedRoad({ look, onLayout }: { look: Look; onLayout?: (l: PixelLayout) => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const [layout, setLayout] = useState<PixelLayout | null>(null)
  const lookRef = useRef(look)
  useEffect(() => {
    lookRef.current = look
  }, [look])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      if (w > 0 && h > 0) setLayout(pixelFillLayout(w, h, window.devicePixelRatio || 1))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (layout) onLayout?.(layout)
  }, [layout, onLayout])

  useEffect(() => {
    const el = canvas.current
    const box = wrap.current
    if (!el || !box || !layout) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    const image = new ImageData(layout.artW, ART_H)
    const raster = new Raster(layout.artW, ART_H, new Uint32Array(image.data.buffer))
    const caches: FrameCaches = { sprites: new SpriteCache(), sky: new Map() }
    let seed: number | null = null
    let world: World | null = null
    let weather: WeatherTimeline | null = null
    let cameraM = 0
    let animS = 0
    let crank = 0
    let standing = false
    let last = 0
    let prev = 0
    let raf = 0
    let night = clockNight()
    let nightAt = performance.now()

    const draw = (now: number) => {
      const s = watchViewStore.getState()
      const tick = s.tick
      if (!s.hello || !tick) return
      if (seed !== s.hello.seed) {
        seed = s.hello.seed
        world = createWorld(seed)
        weather = weatherTimeline(seed)
        cameraM = tick.m
      }
      const dt = last === 0 ? 0 : Math.min(0.5, (now - last) / 1000)
      last = now
      if (now - nightAt > 5_000) {
        night = clockNight()
        nightAt = now
      }
      const ageS = (Date.now() - s.tickAt) / 1000
      const target = carriedM(tick, ageS)
      const moving = tick.state === 'riding' && (tick.v ?? 0) > 0
      if (!reduced) {
        cameraM = followCamera(cameraM, target, moving ? (tick.v ?? 0) : 0, dt, 0)
        animS += dt
        if (moving) crank += ((tick.c ?? 85) / 60) * Math.PI * 2 * dt
      } else cameraM = tick.m
      // their road climbs as the grade they're on says, near enough to see; with no grade, the seed's own hills
      const road = tick.g !== null && !reduced ? reliefRoad(steadyRise(tick.g), cameraM) : hillsRoad(world!)
      const x = castScreenX(layout, 'rider', 0)
      standing = standingNext(standing, road.poseGradePct(cameraM + (x - layout.riderX) / PX_PER_M))
      renderFrame(
        raster,
        {
          world: world!,
          artW: layout.artW,
          riderX: layout.riderX,
          cameraM,
          animS,
          weather: weatherNow(weather!, tick.s, biomeAt(world!, cameraM)),
          night,
          cast: [
            {
              kind: 'rider',
              x,
              crankRad: crank,
              wheelM: cameraM,
              standing,
              bob: standing && !reduced && Math.sin(crank * 2) > 0 ? 1 : 0,
              look: lookRef.current,
              ride: { effort: null, speedKmh: (tick.v ?? 0) * 3.6, moving, still: reduced },
            },
          ],
          boards: null,
          road,
          billboards: { set: 'tame', onTheClock: false },
        },
        caches,
      )
      ctx.putImageData(image, 0, 0)
      // the sky carries on above art too short for the box
      const top = raster.px[0]!
      box.style.background = `rgb(${top & 255}, ${(top >>> 8) & 255}, ${(top >>> 16) & 255})`
    }
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      if (currentPace() === 'paused' || now - prev < (reduced ? 1000 : FRAME_MS) - 1) return
      prev = now
      draw(now)
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      caches.sprites.clear()
      caches.sky.clear()
    }
  }, [layout, reduced])

  return (
    <div ref={wrap} className="absolute inset-0 overflow-hidden bg-panel-2" data-testid="watched-road">
      {layout && (
        <div className="absolute inset-x-0" style={{ bottom: 0, height: layout.cssH }}>
          <canvas
            ref={canvas}
            width={layout.artW}
            height={ART_H}
            className="absolute top-0 block h-full max-w-none [image-rendering:pixelated]"
            style={{ width: layout.canvasCssW, left: layout.offsetX }}
            role="img"
            aria-label="Your friend riding through a pixel-art world"
          />
        </div>
      )}
    </div>
  )
}
