// What the map and 3D views show that can't go in a ride moment. The Pixel Road draws its frame again without such
// things (features/pixel-road/moment-frames.ts); the map and 3D can't, so while they show any of it they mark
// themselves private (data-snap-private) and a moment leaves them out (compose.ts).
import type { RoadPacks } from '@core/hogbucks/road'

/** Any of the rider's road packs on: the Hogbucks shop's Your road is for their own screen only. */
export const anyRoadPack = (p: RoadPacks | null): boolean => !!p && (p.weather !== null || p.sunset || p.crowd || p.mariachi || p.fireworks || p.moon)

/**
 * Whether the view is private now: the rider's road packs, the shop's statues and signs (names and words), friends
 * riding alongside (who was out stays out of a picture kept with the ride), or the real map of a route of the rider's
 * own, which can start at their door.
 */
export function viewPrivate(o: { packs: RoadPacks | null; ownRoute: boolean; friends: number; silly: { statues: readonly unknown[]; signs: readonly unknown[] } | null }): boolean {
  return o.ownRoute || anyRoadPack(o.packs) || o.friends > 0 || (o.silly !== null && (o.silly.statues.length > 0 || o.silly.signs.length > 0))
}

/** Marks `el` private, or not, for a ride moment, touching the page only when it changes. */
export function markPrivate(el: HTMLElement | null, on: boolean): void {
  if (!el || (el.dataset.snapPrivate !== undefined) === on) return
  if (on) el.dataset.snapPrivate = 'true'
  else delete el.dataset.snapPrivate
}
