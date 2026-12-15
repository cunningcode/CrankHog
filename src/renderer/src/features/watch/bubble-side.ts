// Which side of a watcher's cloud their cheer's speech bubble goes (WatchSky.tsx), worked out from the room the sky's
// band leaves over and under the cloud.

/** A bubble over its cloud laps the cloud's top by this much, px (its tail goes on down into the cloud). */
const OVER_LAP = 4
/** A bubble under its cloud starts this far under the cloud's box, px: its tail reaches up past the name. */
const UNDER_GAP = 16

/**
 * Whether a cheer's bubble `height` px tall hangs under its cloud rather than over it: over while it fits in the band's
 * room over the cloud, else under while it fits there; with room on neither side, the side with more when what's over
 * the band shows it (`spillUp`), else under, as whatever's over the band would hide it.
 */
export function bubbleUnder(height: number, room: { above: number; below: number }, spillUp: boolean): boolean {
  const over = height - OVER_LAP
  const under = height + UNDER_GAP
  if (over <= room.above) return false
  if (under <= room.below) return true
  return spillUp ? room.below - under > room.above - over : true
}
