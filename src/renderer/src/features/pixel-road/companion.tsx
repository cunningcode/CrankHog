// Something that rides along on the road beside the rider for a while (the training track's Hoggeymon, December 2026):
// drawn over the picture where the frame loop says the rider is, a step behind them, never in the art, so a normal ride's
// Pixel Road is exactly as it was. Whoever sets it clears it.
import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createStore, useStore } from 'zustand'

export interface RoadCompanion {
  /** What's drawn: square, its feet on its bottom edge. */
  node: ReactNode
  /** Flies: it goes up beside the rider's shoulder instead of along the road. */
  flies: boolean
  /** Who it is, so each keeps its place in the line as the lead changes. */
  key?: string
}

const store = createStore<{ companions: readonly RoadCompanion[] }>(() => ({ companions: [] }))
/** Puts these on the road, the first nearest the rider (the training track's Hoggeymon whose move is up), or none. */
export const setRoadCompanions = (companions: readonly RoadCompanion[]): void => store.setState({ companions })
/** One companion, or none. */
export const setRoadCompanion = (companion: RoadCompanion | null): void => setRoadCompanions(companion ? [companion] : [])

/** The rider's box on screen, CSS px from the art's top left; null while nothing should be over the road (a ride moment). */
export interface RiderBox {
  left: number
  top: number
  w: number
  h: number
}

/** How big the first stands next to the rider: a little over their height, so a whale doesn't fill the road nor a mouse vanish. */
const SIZE = 1.15
/** The ones behind it, a little smaller, as if further back. */
const SIZE_BEHIND = 0.9
/** How far behind the rider, in its own sizes. */
const BEHIND = 0.95
/** A flyer goes up this share of the rider's height. */
const FLY_UP = 0.55

export function useRoadCompanion(): { companion: ReactNode; onRiderBox: (b: RiderBox | null) => void } {
  const list = useStore(store, (s) => s.companions)
  const els = useRef<(HTMLDivElement | null)[]>([])
  const flies = useRef<boolean[]>([])
  useLayoutEffect(() => {
    flies.current = list.map((c) => c.flies)
  })
  const onRiderBox = useCallback((b: RiderBox | null) => {
    let back = 0
    els.current.forEach((d, i) => {
      if (!d) return
      if (!b) {
        if (d.style.display !== 'none') d.style.display = 'none'
        return
      }
      const size = b.h * (i === 0 ? SIZE : SIZE_BEHIND)
      back += size * BEHIND
      const left = b.left - back
      const top = b.top + b.h - size - (flies.current[i] ? b.h * FLY_UP : 0)
      d.style.display = ''
      d.style.width = d.style.height = `${Math.round(size)}px`
      d.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
    })
  }, [])
  const companion = list.length ? (
    <>
      {list.map((c, i) => (
        <div
          key={c.key ?? i}
          ref={(d) => {
            els.current[i] = d
          }}
          className="pointer-events-none absolute left-0 top-0"
          style={{ display: 'none', zIndex: list.length - i }}
          data-testid="road-companion"
          aria-hidden
        >
          {c.node}
        </div>
      ))}
    </>
  ) : null
  return { companion, onRiderBox }
}
