// Whether the 3D view is really drawing. MapLibre says so when a map can't start, but not when one stops: its graphics
// taken away, its background workers started again (it does that when they're slow to answer as the window comes back,
// and drops the riders' layer with them), or a frame that keeps failing. The view then sat blank for good, with
// nothing said (December 2026). So its frames are counted, and it's made again or given up on instead.

/** How long the 3D view may go without its first frame, in time the page was really drawing (ms). */
export const FIRST_FRAME_MS = 25_000
/** And without another, once it has drawn. */
export const NEXT_FRAME_MS = 10_000
/** The most one frame's gap counts for: a computer too busy to draw anything is slow, not stuck. */
export const GAP_COUNTS_MS = 500

/** Counts the time since the view last drew, a frame at a time. */
export class DrawWatch {
  private quietMs = 0
  private last: number | null = null
  private everDrew = false

  /** The view drew itself, riders and all. */
  drew(): void {
    this.quietMs = 0
    this.everDrew = true
  }

  /** A display frame at `now` (ms); true once the view has gone too long without drawing. Out of sight, nothing counts. */
  stuck(now: number, visible: boolean): boolean {
    const gap = this.last === null || !visible ? 0 : Math.min(GAP_COUNTS_MS, Math.max(0, now - this.last))
    this.last = now
    this.quietMs += gap
    return this.quietMs > (this.everDrew ? NEXT_FRAME_MS : FIRST_FRAME_MS)
  }
}

/** Made again this often within `REMAKE_WINDOW_MS`, the view isn't going to hold. */
export const MAX_REMAKES = 3
export const REMAKE_WINDOW_MS = 60_000

/** Whether a map that lost its graphics at `now` may be made again; writes down that it was. */
export function mayRemake(times: number[], now: number): boolean {
  while (times.length > 0 && now - times[0]! > REMAKE_WINDOW_MS) times.shift()
  if (times.length >= MAX_REMAKES) return false
  times.push(now)
  return true
}
