// Whether anyone can see the window, as main says (minimized or hidden is no): the page can't tell for itself, since
// with background throttling off it always counts as visible. Listened to from the moment the app starts, before
// anything is drawn, so a window minimized early still counts (main also says how things stand once the page loads).
// Covered by other windows is told apart: nothing needs drawing then, but the window is still open, so what asks the
// cloud for news (waves, who's riding) goes on as ever.
import { bridge } from '../platform/bridge'

let shown = true
let covered = false
const listeners = new Set<() => void>()

/** For the stylesheet: moving pictures of its own stand still while nobody can see them (styles.css). */
function mark(): void {
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-unseen', !windowSeen())
}

/** Starts listening; call once, as soon as the bridge is there. Returns the way to stop (for tests). */
export function startWindowShown(): () => void {
  shown = true
  covered = false
  mark()
  return bridge().on('window.shown', (w) => {
    shown = w.shown
    covered = w.covered ?? false
    mark()
    for (const l of [...listeners]) l()
  })
}

export const windowShown = (): boolean => shown
export const windowCovered = (): boolean => covered
/** Whether anything drawn now would be seen. */
export const windowSeen = (): boolean => shown && !covered

/** Hears each time main says how the window stands. */
export function onWindowShown(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
