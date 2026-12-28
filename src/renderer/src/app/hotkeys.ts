import { useEffect } from 'react'
import { getRuntime } from '../runtime/composition'

const typing = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable)

/**
 * Whether a key press is for a page's own one-key shortcut (F for the whole window): not typed into a field or a
 * select, not held down (a repeat would open and close at once), no modifier, and not pressed in a dialog.
 */
export function isShortcut(e: KeyboardEvent): boolean {
  if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return false
  return !(e.target instanceof Element && e.target.closest('[role="dialog"]'))
}

/**
 * A dialog is open, the pulled pork or the two wolves among them: a page's own keys wait until it closes, wherever
 * focus is.
 */
export function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
}

/**
 * A dialog is open other than one holding `own`: for keys that live inside a dialog themselves (the battle town shows a
 * live bout as a dialog, "On the bike with …", so dialogOpen alone was always true there and its keys did nothing).
 */
export function dialogOpenBesides(own: string): boolean {
  return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some((d) => !d.querySelector(own))
}

/**
 * A page that takes Space for itself is open (the battle town and the campaign, where it's the A button): there Space
 * talks and picks, and never pauses the ride too. The ride's own Pause button still works.
 */
const spaceTaken = (): boolean => document.querySelector('[data-own-space]') !== null

/** App-wide ride shortcuts: Space pause, L lap, C mute coach. Page-specific keys live on their pages. */
export function useGlobalHotkeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // a held key repeats: one press is one pause, lap or mute
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const rides = getRuntime().rides
      if (e.code === 'Space' && rides.active && !spaceTaken()) {
        rides.command({ type: 'togglePause' })
        e.preventDefault()
      } else if ((e.key === 'l' || e.key === 'L') && rides.active) {
        rides.command({ type: 'lap' })
        e.preventDefault()
      } else if (e.key === 'c' || e.key === 'C') {
        rides.command({ type: 'muteCoach' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
