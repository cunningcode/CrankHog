// The phone's keyboard. iOS (and Android's Chrome) lay it over the page rather
// than making the page shorter, and the app is one screen tall with its own
// scrolling inside. So iOS had to push the whole page up to show what's being
// typed, again on every key: the box went off the top, with the tab bar left
// standing over the keyboard. While a box on the page has the keyboard up, the
// app is as tall as what's left above it instead (`--above-keyboard`,
// styles.css), the tab bar steps aside (MobileNav.tsx), and nothing needs
// pushing. Dialogs are placed on the whole screen, so they stay iOS's to move.

/** Less than this off the screen's height isn't a keyboard (Safari's own bars come and go). */
const KEYBOARD_PX = 120

const NOT_TYPED = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])

/** The box being typed in, when it's on the page itself: not in a dialog or anything else fixed to the screen. */
function boxOnPage(): HTMLElement | null {
  const el = document.activeElement
  if (!(el instanceof HTMLElement) || !document.getElementById('root')?.contains(el)) return null
  const typed = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TYPED.has(el.type)) || el.isContentEditable
  if (!typed) return null
  for (let up: HTMLElement | null = el; up; up = up.parentElement) if (getComputedStyle(up).position === 'fixed') return null
  return el
}

/** Keeps the app above the keyboard. Returns how to stop. */
export function followKeyboard(): () => void {
  const view = window.visualViewport
  if (!view) return () => undefined
  const page = document.documentElement
  let height = 0
  const clear = () => {
    height = 0
    delete page.dataset.keyboard
    page.style.removeProperty('--above-keyboard')
  }
  const fit = () => {
    // zoomed in, the view is small for another reason
    const up = view.scale < 1.05 && page.clientHeight - view.height > KEYBOARD_PX
    const box = up ? boxOnPage() : null
    // focus gone but the keyboard still up (a button tapped): the page holds still under the finger until it's down
    if (!box) {
      if (!up || (document.activeElement && document.activeElement !== document.body)) clear()
      return
    }
    const now = Math.round(view.height)
    if (now !== height) {
      height = now
      page.dataset.keyboard = ''
      page.style.setProperty('--above-keyboard', `${now}px`)
      box.scrollIntoView({ block: 'nearest' })
    }
    // iOS has already pushed the page up by now, or tries to: with room made, it belongs at the top
    if (view.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0)
  }
  view.addEventListener('resize', fit)
  view.addEventListener('scroll', fit)
  document.addEventListener('focusin', fit)
  return () => {
    view.removeEventListener('resize', fit)
    view.removeEventListener('scroll', fit)
    document.removeEventListener('focusin', fit)
    clear()
  }
}
