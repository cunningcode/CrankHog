// How often the 3D view draws. Each frame keeps the GPU busy, and the Mac app never lets the page see that it's out of
// sight (background throttling stays off so a ride keeps ticking). So the view rests while the window is minimized or
// hidden (main says so) or the page is hidden (the web app), and draws at half the rate while another app is in use:
// in front of it, a full-screen video say, or just beside it. Only the drawing slows; the ride ticks on as ever.
import { windowShown } from '../../stores/window-shown'

/** Frames a second while the window isn't the one in use. */
export const UNFOCUSED_FPS = 30

export type FramePace = 'full' | 'reduced' | 'paused'

export function framePace(w: { shown: boolean; hidden: boolean; focused: boolean }): FramePace {
  if (!w.shown || w.hidden) return 'paused'
  return w.focused ? 'full' : 'reduced'
}

/** Whether to draw a frame at `now` (ms), the last having been drawn at `lastDrawn`. */
export function frameDue(pace: FramePace, now: number, lastDrawn: number): boolean {
  if (pace === 'paused') return false
  // a little early is still on time: frames come every 16.7 ms, give or take
  return pace === 'full' || now - lastDrawn >= 1000 / UNFOCUSED_FPS - 4
}

/** Frames a second the Pixel Road draws at most while the window is in use (every other frame on a 120 Hz screen). */
export const PIXEL_FPS = 60

/**
 * Whether the Pixel Road draws a frame at `now` (ms), the last having been drawn at `lastDrawn`: every display frame
 * up to PIXEL_FPS while the window is in use, UNFOCUSED_FPS while it isn't, none while nobody can see it. Its road
 * moves a whole art pixel at a time, a few CSS pixels filling a window, so at 30 frames a second it steps a dozen.
 */
export function pixelFrameDue(pace: FramePace, now: number, lastDrawn: number): boolean {
  if (pace === 'paused') return false
  // a little early is still on time: frames come every 16.7 ms (or 8.3), give or take
  return now - lastDrawn >= 1000 / (pace === 'full' ? PIXEL_FPS : UNFOCUSED_FPS) - 4
}

/** The pace for the window as it is now. */
export function currentPace(): FramePace {
  return framePace({ shown: windowShown(), hidden: document.hidden, focused: document.hasFocus() })
}
