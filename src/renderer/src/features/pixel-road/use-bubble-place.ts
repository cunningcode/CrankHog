import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from 'react'
import { BUBBLE_GIVE, type PixelLayout } from '@core/pixel-road'

/** Where the coach's head is on screen, CSS px from the panel's top-left: where the bubble's tail points (BUBBLE_TIP). */
export interface Head {
  x: number
  y: number
}

/**
 * In the full-window view: how far down the window its controls and cue banner reach right now, CSS px from its top
 * (features/ride/ExpandedRide). The bubble stays under them while there's room over the coach. A ref, kept up to date
 * as they come and go, so nothing is laid out again for it: the frame loop places the bubble every frame anyway.
 */
export const BubbleFloor = createContext<Floor | null>(null)

/** The floor's value now, and (the full window's own, `liveFloor`) a way to hear when it moves. */
export interface Floor {
  current: number
  listen?: (heard: () => void) => () => void
}

/** A floor that says when it moves (`set`): the full window's, which the friends' clouds follow (useFloorValue). */
export function liveFloor(): Floor & { set: (px: number) => void } {
  const heard = new Set<() => void>()
  const floor = {
    current: 0,
    listen: (fn: () => void) => {
      heard.add(fn)
      return () => void heard.delete(fn)
    },
    set: (px: number) => {
      if (px === floor.current) return
      floor.current = px
      for (const fn of heard) fn()
    },
  }
  return floor
}

/**
 * The floor now, for what React lays out (never per frame): re-rendering as it moves where the floor says so, so what's
 * placed under it follows the controls and the banner as they come and go. 0 with no floor.
 */
export function useFloorValue(): number {
  const floor = useContext(BubbleFloor)
  const subscribe = useCallback((fn: () => void) => floor?.listen?.(fn) ?? (() => undefined), [floor])
  return useSyncExternalStore(subscribe, () => floor?.current ?? 0)
}

/** The bubble's place in the stack when it goes in front: over the full window's banner (z-10) and controls. */
export const FRONT_Z = 20

/**
 * Keeps the coach's speech bubble over their head, under the metric boxes (or the full window's controls) and inside
 * the panel. The frame loop says
 * where the head is (`onCoachHead`), and the bubble follows; a new line's bubble goes straight to where the last frame
 * left the head as it appears (`bubbleRef`), rather than waiting off the panel for the next frame, a second away under
 * Reduce Motion. A placed bubble is marked `data-placed`, which ride moments wait for.
 *
 * In the full window the floor gives way to the coach: pushed down by what's above, the bubble comes down only into
 * the sky over their head (BUBBLE_GIVE), and past that it stays over them and goes in front of the controls or the
 * banner instead, rather than covering the coach or going down off the picture.
 */
export function useBubblePlace(layout: PixelLayout | null): { bubbleRef: (el: HTMLDivElement | null) => void; onCoachHead: (head: Head) => void } {
  const bubble = useRef<HTMLDivElement | null>(null)
  const head = useRef<Head | null>(null)
  const floor = useContext(BubbleFloor)
  const place = useCallback(() => {
    const b = bubble.current
    const h = head.current
    if (!b || !h || !layout) return
    const left = Math.min(Math.max(8, h.x - 22), layout.cssW - b.offsetWidth - 8)
    // right over the coach's head: the tail (10 px) ends at it
    const over = h.y - b.offsetHeight - 10
    // the floor is the window's, the bubble the art's: the art's top is offsetY down it
    const under = Math.max(layout.hud.h * layout.cssPerArt, floor ? floor.current - layout.offsetY : 0) + 6
    const lowest = floor ? over + BUBBLE_GIVE * layout.cssPerArt : Infinity
    const top = Math.max(over, Math.min(under, lowest))
    // over what it couldn't keep under, it's in front: the line being said
    const front = top < under ? String(FRONT_Z) : ''
    if (b.style.zIndex !== front) b.style.zIndex = front
    b.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
    b.dataset.placed = 'true'
  }, [layout, floor])
  const onCoachHead = useCallback(
    (h: Head) => {
      head.current = h
      place()
    },
    [place],
  )
  const bubbleRef = useCallback(
    (el: HTMLDivElement | null) => {
      bubble.current = el
      if (el) place()
    },
    [place],
  )
  return { bubbleRef, onCoachHead }
}
