import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Look } from '@core/wardrobe'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { createRidingView, type RidingView } from './rider-live'

/**
 * The Locker's and the Trough's rider on the bike in 3D, pedalling along (rider-live.ts) as the Pixel Road's picture
 * rides along: built the first time it's on screen, drawn only while it is, held mid-stroke under Reduce Motion, and the
 * Pixel Road's picture (`fallback`) where this device can't draw 3D or its context is lost (3D again when the page is
 * back, as the crew banner does).
 */
export function RidingLive({ look, fallback }: { look: Look; fallback: ReactNode }) {
  const holder = useRef<HTMLDivElement>(null)
  const view = useRef<RidingView | null>(null)
  // the look as of the last render: one that changes while the scene is still coming up is put on it once it's ready
  const latest = useRef(look)
  useLayoutEffect(() => {
    latest.current = look
  })
  const reduced = useReducedMotion()
  /** Why it's the Pixel Road instead: no 3D here at all, or a context lost once it was up. */
  const [failed, setFailed] = useState<'failed' | 'lost' | null>(null)
  // a context lost once it was up (the GPU reset, the iPhone app sent to the background) tries again with the page back
  useEffect(() => {
    if (failed !== 'lost') return
    const back = () => {
      if (document.visibilityState === 'visible') setFailed(null)
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [failed])
  useEffect(() => {
    const box = holder.current
    if (failed || !box) return
    let live = true
    let onScreen = false
    let canvas: HTMLCanvasElement | null = null
    const lost = () => {
      if (live) setFailed('lost')
    }
    // built the first time it's on screen: a phone hides it but for the parts that ride on the road, and a hidden one
    // never takes a WebGL context
    const start = () => {
      // a canvas of its own for each scene: disposing one forces its WebGL context lost, and a scene still coming up on
      // the same canvas (React mounts twice in development) would be left drawing into a dead one
      const el = document.createElement('canvas')
      canvas = el
      el.className = 'block size-full'
      el.setAttribute('aria-hidden', 'true')
      el.addEventListener('webglcontextlost', lost)
      box.appendChild(el)
      const drawn = latest.current
      createRidingView(el, drawn, { reduceMotion: reduced })
        .then((v) => {
          if (!live) return v.dispose()
          view.current = v
          v.setPaused(!onScreen)
          if (latest.current !== drawn) void v.setLook(latest.current)
        })
        .catch((e: unknown) => {
          // a build that fails lets its context go on purpose: that's this device unable to draw 3D, never a lost
          // context to try again for each time the page comes back
          el.removeEventListener('webglcontextlost', lost)
          console.error('[wardrobe] the 3D rider could not be drawn', e)
          if (live) setFailed('failed')
        })
    }
    // drawn only while it's on screen
    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([e]) => {
            onScreen = !!e?.isIntersecting
            if (onScreen && !canvas) start()
            view.current?.setPaused(!onScreen)
          })
        : null
    if (io) io.observe(box)
    else {
      onScreen = true
      start()
    }
    return () => {
      live = false
      io?.disconnect()
      // disposing loses the context on purpose: not a failure
      canvas?.removeEventListener('webglcontextlost', lost)
      view.current?.dispose()
      view.current = null
      canvas?.remove()
    }
  }, [reduced, failed])
  useEffect(() => void view.current?.setLook(look), [look])
  if (failed) return fallback
  // not a target, so a long press on the iPhone stays the card's (no callout to cancel it)
  return <div ref={holder} className="pointer-events-none mt-3 aspect-[4/3] w-full overflow-hidden rounded-lg bg-[#9cc7ec]" role="img" aria-label="You on the bike" data-testid="wardrobe-ride-3d" />
}
