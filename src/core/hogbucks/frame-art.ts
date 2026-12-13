// Hogbucks: the shop's profile frames (flair.ts), as pixel art round a face:
// round round a photo or initials, square round the avatar's picture. Gold in
// the coin's own colours (BRAND.md, "Hogbucks"), wood with its grain, and pixel
// fire whose tongues change shape once a second (two shapes, nothing faster;
// one, still, under Reduce Motion). The frame is a ring of art `pad` px thick
// round a hole the picture shows through, with room outside it for the fire's
// tongues. Nothing pink: the fire is the stickers' warm reds and ambers.
import { Art } from '../avatar/art'
import { hex, mix, type Pixel } from '../pixel-road/color'
import type { FrameKind } from './flair'

/** The ring's thickness and the fire's reach past it, art px. */
export const FRAME_PAD = 4
export const FRAME_FLAME = 4
/** How long each of the fire's two shapes lasts, ms: about once a second, never faster. */
export const FIRE_FRAME_MS = 1_000

const INK = {
  gold: hex('#f2c23a'),
  goldEdge: hex('#a8770f'),
  goldLight: hex('#fff3b0'),
  wood: hex('#9a6331'),
  woodDark: hex('#5e3a18'),
  woodLight: hex('#d4a262'),
  ember: hex('#972c0d'),
  red: hex('#dd551a'),
  orange: hex('#f7843a'),
  amber: hex('#f4a72c'),
  yellow: hex('#ffdf4f'),
  pale: hex('#fff5b8'),
} as const

const TAU = Math.PI * 2

/**
 * The frame for a picture `w` by `h` art px (round: a circle as wide as `w`), its ring hugging the picture's edge, in an
 * art `FRAME_PAD + FRAME_FLAME` px bigger on every side; `phase` (0 or 1) picks the fire's shape.
 */
export function drawFrame(kind: FrameKind, shape: 'round' | 'square', w: number, h: number, phase = 0): Art {
  const m = FRAME_PAD + FRAME_FLAME
  const a = new Art(w + m * 2, h + m * 2)
  const cx = a.w / 2
  const cy = a.h / 2
  for (let y = 0; y < a.h; y++)
    for (let x = 0; x < a.w; x++) {
      const px = x + 0.5 - cx
      const py = y + 0.5 - cy
      // how far out past the picture's edge (0 at the edge), and where round the frame, 0..1
      let out: number
      let along: number
      if (shape === 'round') {
        out = Math.hypot(px, py) - w / 2
        along = (Math.atan2(py, px) / TAU + 1) % 1
      } else {
        const dx = Math.abs(px) - w / 2
        const dy = Math.abs(py) - h / 2
        out = Math.max(dx, dy)
        along = (Math.atan2(py / h, px / w) / TAU + 1) % 1
      }
      const c = frameInk(kind, out, along, x, y, phase)
      if (c !== null) a.dot(x, y, c)
    }
  return a
}

function frameInk(kind: FrameKind, out: number, along: number, x: number, y: number, phase: number): Pixel | null {
  const t = out / FRAME_PAD
  if (kind === 'fire') {
    // tongues of flame licking outward, their tips over the ring, the ring itself glowing embers
    const tongues = 9
    const wave = Math.abs(Math.sin((along * tongues + phase * 0.5) * Math.PI))
    const reach = FRAME_PAD + 1 + wave * wave * FRAME_FLAME + (((Math.floor(along * 61) + phase) % 3) - 1) * 0.6
    if (out < 0 || out > reach) return null
    const f = out / reach
    if (f < 0.25) return out < 1 ? INK.ember : INK.red
    if (f < 0.5) return INK.orange
    if (f < 0.75) return INK.amber
    return f < 0.92 ? INK.yellow : INK.pale
  }
  if (out < 0 || t >= 1) return null
  if (kind === 'gold') {
    // a bevel: dark at both edges, the coin's gold between, a light band near the top left
    if (t < 0.25 || t > 0.8) return INK.goldEdge
    const light = Math.abs(along - 0.625) < 0.06 || Math.abs(along - 0.6) < 0.025
    return light && t > 0.35 && t < 0.65 ? INK.goldLight : INK.gold
  }
  // wood: dark at the edges, grain running round the frame with a knot now and then
  if (t < 0.22 || t > 0.82) return INK.woodDark
  const grain = Math.sin(along * 80 + t * 6 + Math.sin(along * 23) * 2)
  if (grain > 0.82) return mix(INK.wood, INK.woodDark, 0.45)
  if ((x * 7 + y * 13) % 37 === 0) return INK.woodLight
  return grain < -0.7 ? INK.woodLight : INK.wood
}

/** The fire's shape at `now` (0 or 1), or 0 still. */
export const firePhase = (now: number, still: boolean): 0 | 1 => (still ? 0 : ((Math.floor(now / FIRE_FRAME_MS) % 2) as 0 | 1))
