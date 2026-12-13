// Ride moments without the rider's road packs: a moment is a picture of the window, kept beside the ride and shown on
// its card, and the packs (the fans' signs carry friends' first names) are for the rider's own screen only. Hiding the
// packs on screen for the capture would flash the scene (the moon's black sky, golden hour's amber, gone and back), so
// the Pixel Road holds still instead, and the moment's picture gets the same frame drawn with no packs painted over it
// wherever the packs changed it and the picture really shows the road there (moments/compose.ts).
import { blue, green, red, type Pixel } from './color'

/** How far a captured colour may be from the frame's (a JPEG's), and still count as the road showing. */
export const SEEN_TOLERANCE = 56

/**
 * Which art pixels to paint back as the road with no packs: those the packs changed (`shown` differs from `plain`)
 * where the picture shows the road itself (`seen`, the picture's colour at that art pixel, or null outside the
 * section, within SEEN_TOLERANCE of `shown`). Anything over the road there (a box of numbers, the coach's bubble, a
 * cloud of watchers) is a different colour, so it's left as it is. 1 to paint, 0 to leave.
 */
export function scrubMask(shown: Uint32Array, plain: Uint32Array, seen: (i: number) => Pixel | null, tolerance = SEEN_TOLERANCE): Uint8Array {
  const mask = new Uint8Array(shown.length)
  for (let i = 0; i < shown.length; i++) {
    const a = shown[i]!
    if (a === plain[i]) continue
    const c = seen(i)
    if (c === null) continue
    if (Math.hypot(red(a) - red(c), green(a) - green(c), blue(a) - blue(c)) <= tolerance) mask[i] = 1
  }
  return mask
}
