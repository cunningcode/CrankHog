import { useId, useMemo } from 'react'
import { AvatarClock } from '@core/avatar/animate'
import type { Look } from '@core/wardrobe'
import { drawFigure } from '@core/avatar/figure'
import { paintArtWithPhotos } from '../../wardrobe/photo-head'

// A rider's avatar as a head and shoulders for the velodrome (the crew page's
// crop, crew/LiveFigure.tsx), drawn once, standing still, into a picture the
// track's SVG shows in the head's round frame (24 units across, as RiderHead).
// A friend with no photo has a face of their own this way, not an initial.

/** The figure's ground line and middle in its own picture (core/avatar/figure.ts), and the head-and-shoulders crop. */
const GROUND = 113
const CX = 80
const CROP = { x: CX - 20, y: GROUND - 80, w: 40, h: 40 } as const

/** The head and shoulders as a PNG data URL, or null where there's no canvas to draw on (tests). */
function avatarHeadUrl(look: Look, seed = 1): string | null {
  if (typeof document === 'undefined') return null
  const el = document.createElement('canvas')
  try {
    if (!el.getContext('2d')) return null
  } catch {
    return null
  }
  const now = 0
  const art = drawFigure(look, new AvatarClock(seed, now).pose(now, true), GROUND)
  const out = new Uint32Array(CROP.w * CROP.h)
  for (let y = 0; y < CROP.h; y++) {
    const sy = CROP.y + y
    if (sy < 0 || sy >= art.h) continue
    out.set(art.px.subarray(sy * art.w + CROP.x, sy * art.w + CROP.x + CROP.w), y * CROP.w)
  }
  paintArtWithPhotos(el, out, CROP.w, CROP.h)
  try {
    return el.toDataURL('image/png')
  } catch {
    return null
  }
}

/** The avatar's head and shoulders in a round frame, for a velodrome head; `fallback` until (or unless) it can be drawn. */
export function AvatarHead({ look, fallback }: { look: Look; fallback: React.ReactNode }) {
  const clip = useId()
  const url = useMemo(() => avatarHeadUrl(look), [look])
  if (!url) return <>{fallback}</>
  return (
    <g>
      <clipPath id={clip}>
        <circle r={12} />
      </clipPath>
      <circle r={12} fill="var(--color-azure)" />
      <image href={url} x={-12} y={-11} width={24} height={24} clipPath={`url(#${clip})`} style={{ imageRendering: 'pixelated' }} />
    </g>
  )
}
