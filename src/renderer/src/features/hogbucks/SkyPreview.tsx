import { useEffect, useRef } from 'react'
import { hasBlockedWords } from '@core/community/filter'
import { skyName } from '@core/community/watch-rides'
import { drawSkyPreview } from '@core/hogbucks/sky-preview'
import { rideOf } from '@core/hogbucks/sky'
import { useCommunity } from '../../community/runtime'
import { useSkyHere } from '../../hogbucks/sky'
import { cn } from '../../ui/cn'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { useWardrobe } from '../../wardrobe/store'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

// Your cloud in the shop (core/hogbucks/sky-preview.ts): the rider in a ride,
// or arriving by an entrance on a loop (on the ride they have on), in a little
// patch of sky. Animated in the item's dialog where Reduce Motion allows; a
// still on the shelf.

/** The preview's size, art px. */
const W = 112
const H = 64
/** Frames a second while it plays. */
const FPS = 20

export function SkyPreview({ id, animate = false, scale = 1, className }: { id: string; animate?: boolean; scale?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const look = useWardrobe((s) => s.look)
  const displayName = useCommunity((s) => s.profile?.displayName ?? null)
  const mine = useSkyHere()
  const reduced = useReducedMotion()
  const still = !animate || reduced
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const image = new ImageData(W, H)
    const px = new Uint32Array(image.data.buffer)
    const name = skyName(displayName, hasBlockedWords)
    const ride = rideOf(mine.ride)
    const draw = (t: number) => {
      drawSkyPreview(px, { item: id, look, name, ride, t, still, w: W, h: H })
      ctx.putImageData(image, 0, 0)
    }
    // on the shelf, a moment in: an entrance's still picture, a ride as it sits
    draw(0)
    if (still) return
    const start = performance.now()
    let raf = 0
    let prev = 0
    const step = (now: number) => {
      const due = now - prev >= 1000 / FPS - 1
      if (due) prev = now
      raf = nextDecorationFrame(step, prev + 1000 / FPS - now)
      if (!due) return
      draw((now - start) / 1000)
    }
    raf = nextDecorationFrame(step)
    return () => dropFrame(raf)
  }, [id, look, displayName, mine.ride, still])
  return (
    <canvas
      ref={canvas}
      width={W}
      height={H}
      role="img"
      aria-label="You in the sky"
      className={cn('[image-rendering:pixelated]', className)}
      style={scale !== 1 ? { width: W * scale, height: H * scale } : undefined}
      data-testid="sky-preview"
    />
  )
}
