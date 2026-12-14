// Looking around the 2D avatar (the Locker and the Trough): the rider's own nearer-and-moved on top of the part's
// close-up (core/avatar/figure.ts focusZoom), never letting the picture leave an edge of its box.

/** The rider's own look around: how much nearer than the part's close-up, and how far moved, as shares of the box. */
export interface UserView {
  k: number
  x: number
  y: number
}

export const HOME: UserView = { k: 1, x: 0, y: 0 }

/** The nearest a pinch closes in, as a scale of the whole picture. */
export const MAX_ZOOM = 5

/** How near, as a scale over the part's close-up `partScale`: held between the whole picture and MAX_ZOOM. */
export function zoomed(u: UserView, k: number, partScale: number): UserView {
  return { ...u, k: Math.min(MAX_ZOOM / partScale, Math.max(1 / partScale, k)) }
}

/** A pinch's change to how near: `deltaY` from a ctrl-scroll (a trackpad pinch), out to the whole picture and in to MAX_ZOOM. */
export function pinched(u: UserView, deltaY: number, partScale: number): UserView {
  return zoomed(u, u.k * Math.exp(-deltaY * 0.01), partScale)
}

/**
 * The rider's own move held to what the picture can show at this nearness: the transform stops at an edge anyway, but
 * a move kept past it would make dragging back do nothing until it had been undone.
 */
export function heldIn(z: { scale: number; x: number; y: number }, u: UserView): UserView {
  const scale = Math.min(MAX_ZOOM, Math.max(1, z.scale * u.k))
  const room = (scale - 1) / 2
  const f = scale / z.scale
  const hold = (v: number, base: number) => Math.min(room - base, Math.max(-room - base, v))
  return { ...u, x: hold(u.x, z.x * f), y: hold(u.y, z.y * f) }
}

/** The 2D picture's transform: the part's close-up, the rider's own nearer and moved on top, never off an edge. */
export function viewTransform(z: { scale: number; x: number; y: number }, u: UserView): { scale: number; x: number; y: number } {
  const scale = Math.min(MAX_ZOOM, Math.max(1, z.scale * u.k))
  const room = (scale - 1) / 2
  const clamp = (v: number) => Math.min(room, Math.max(-room, v))
  // the close-up's own offset grows with the scale, so a pinch closes in on the part
  const f = scale / z.scale
  return { scale, x: clamp(z.x * f + u.x), y: clamp(z.y * f + u.y) }
}
