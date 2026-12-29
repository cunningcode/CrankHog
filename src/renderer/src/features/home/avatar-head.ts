// A rider's avatar as a head and shoulders, drawn once into a picture: Home's
// velodrome heads (AvatarHead.tsx) and a face with no photo (community/shared.tsx).
import { AvatarClock } from '@core/avatar/animate'
import { drawFigure } from '@core/avatar/figure'
import type { Look } from '@core/wardrobe'
import { paintArtWithPhotos } from '../../wardrobe/photo-head'

/** The figure's ground line and middle in its own picture (core/avatar/figure.ts), and the head-and-shoulders crop. */
const GROUND = 113
const CX = 80
const CROP = { x: CX - 20, y: GROUND - 80, w: 40, h: 40 } as const

/** The head and shoulders as a PNG data URL, or null where there's no canvas to draw on (tests). */
export function avatarHeadUrl(look: Look, seed = 1): string | null {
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
