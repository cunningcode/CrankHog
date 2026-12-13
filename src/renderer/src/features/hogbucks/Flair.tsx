import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { goldNow, type FrameKind } from '@core/hogbucks/flair'
import { drawFrame, FIRE_FRAME_MS, firePhase, FRAME_FLAME, FRAME_PAD } from '@core/hogbucks/frame-art'
import { useFlair } from '../../hogbucks/flair'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { useReducedMotion } from '../../ui/use-reduced-motion'

// Flair from the shop's profile shelf where friends see it (core/hogbucks/flair.ts, renderer/hogbucks/flair.ts): a
// name in gold while it runs, a title under the name, and a pixel frame round a face or the avatar.

/** A rider's name, in gold while their gold name runs. */
export function GoldName({ userId, children, className }: { userId: string | null | undefined; children: ReactNode; className?: string }) {
  const flair = useFlair(userId)
  const now = useNow(60_000)
  const gold = goldNow(flair, now)
  return (
    <span className={cn(className, gold && 'gold-name')} data-gold={gold || undefined}>
      {children}
    </span>
  )
}

/** The title a rider wears under their name, or nothing. */
export function RiderTitle({ userId, className }: { userId: string | null | undefined; className?: string }) {
  const title = useFlair(userId).title
  if (!title) return null
  return (
    <span className={cn('block text-xs font-semibold italic text-ink-dim', className)} data-testid="rider-title">
      {title}
    </span>
  )
}

/** Device px per art px for a picture this wide: chunky enough to read on a big face, fine on a small one. */
const scaleFor = (w: number): number => (w >= 64 ? 2 : 1)

/**
 * A pixel frame round its parent (which must be `position: relative`): round round a face, square round the avatar's
 * picture. It hugs the parent's edge and reaches past it, never over it; pixel fire changes shape once a second, held
 * still under Reduce Motion.
 */
export function FrameRing({ frame, shape }: { frame: FrameKind; shape: 'round' | 'square' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current?.parentElement
    if (!el) return
    const measure = () => setSize((s) => (s && s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !size || size.w < 8) return
    const k = scaleFor(size.w)
    const w = Math.max(4, Math.round(size.w / k))
    const h = Math.max(4, Math.round(size.h / k))
    let shown = -1
    const draw = (phase: 0 | 1) => {
      if (phase === shown) return
      shown = phase
      const art = drawFrame(frame, shape, w, h, phase)
      canvas.width = art.w
      canvas.height = art.h
      const bytes = new Uint8ClampedArray(art.px.buffer, art.px.byteOffset, art.px.byteLength)
      canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(bytes), art.w, art.h), 0, 0)
    }
    draw(firePhase(performance.now(), reduced))
    if (frame !== 'fire' || reduced) return
    const id = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) draw(firePhase(performance.now(), false))
    }, FIRE_FRAME_MS / 2)
    return () => clearInterval(id)
  }, [size, frame, shape, reduced])

  const k = size ? scaleFor(size.w) : 1
  const m = (FRAME_PAD + FRAME_FLAME) * k
  return (
    <canvas
      ref={ref}
      aria-hidden
      data-frame={frame}
      className="pointer-events-none absolute"
      style={{ left: -m, top: -m, width: size ? size.w + m * 2 : 0, height: size ? size.h + m * 2 : 0, imageRendering: 'pixelated' }}
    />
  )
}
