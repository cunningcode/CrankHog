import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { crownBanner, crownWords, petFull, type PetLook } from '@core/wardrobe'
import { cn } from '../../ui/cn'

// The banner over a full pet (core/wardrobe/pet-growth.ts): its words in
// pixels on a cream board ("Who's a hungry boy?" and a few others, one a pet),
// shown only while the pointer moves over the picture (Ray, December 2026:
// "should only appear if the mouse is moved on the screen") and fading a couple
// of seconds after it stops; on a phone, a tap on the picture shows it the same
// way. The crown itself is always drawn; this is the words alone.

/** How long the banner stays after the pointer stops, and after a tap, ms. */
export const BANNER_HOLD_MS = 2000
export const BANNER_TAP_MS = 2600

/**
 * Over a picture (`target`, the element the pointer moves over) whose pet is `pet`: nothing unless it's full, then the
 * banner, top right, as tall as the picture's sky leaves room for (`className` and `style` place it elsewhere), while
 * the pointer moves.
 */
export function CrownBanner({ pet, target, className, style }: { pet: PetLook; target: RefObject<HTMLElement | null>; className?: string; style?: CSSProperties }) {
  const full = pet.kind !== 'none' && petFull(pet.fed ?? 0)
  const [shown, setShown] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const art = useMemo(() => (full && pet.kind !== 'none' ? crownBanner(crownWords(pet.kind)) : null), [full, pet.kind])

  useEffect(() => {
    const el = target.current
    if (!el || !full) return
    let t: ReturnType<typeof setTimeout> | undefined
    const show = (ms: number) => {
      setShown(true)
      clearTimeout(t)
      t = setTimeout(() => setShown(false), ms)
    }
    // a mouse or pen moving over it; a finger has no hover, so a tap does it
    const move = (e: PointerEvent) => e.pointerType !== 'touch' && show(BANNER_HOLD_MS)
    const down = (e: PointerEvent) => e.pointerType === 'touch' && show(BANNER_TAP_MS)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    return () => {
      clearTimeout(t)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', down)
      setShown(false)
    }
  }, [target, full])

  useEffect(() => {
    const c = canvas.current
    if (!c || !art) return
    c.width = art.w
    c.height = art.h
    const ctx = c.getContext('2d')
    if (!ctx) return
    const img = ctx.createImageData(art.w, art.h)
    new Uint32Array(img.data.buffer).set(art.px)
    ctx.putImageData(img, 0, 0)
  }, [art])

  if (!art || pet.kind === 'none') return null
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={crownWords(pet.kind)}
      aria-hidden={!shown}
      className={cn('pointer-events-none absolute right-[3%] top-[2%] h-[9%] w-auto max-w-[70%] [image-rendering:pixelated] motion-safe:transition-opacity motion-safe:duration-300', shown ? 'opacity-100' : 'opacity-0', className)}
      style={style}
      data-testid="crown-banner"
      data-shown={shown || undefined}
    />
  )
}
