/** How the window stands: `covered` is open but with other windows over all of it (macOS says so). */
export interface WindowSight {
  shown: boolean
  covered: boolean
}

/**
 * Tells the page whether anyone can see its window. The page can't tell for itself: with background throttling off it
 * always counts as visible. Each change is told once (minimizing hides the window too), and a page that's just
 * loaded (or reloaded after a crash) is told how things stand, so a window minimized before the page was listening
 * still counts. `shown` is null once the window has gone.
 *
 * macOS sends `hide` when other windows cover the whole of this one and `show` when some of it is back in sight, while
 * isVisible() stays true all along, so being covered is known only from the events. Anything that brings the window
 * back (`show`, `focus`, `restore`) counts as in sight: a picture drawn for nobody costs less than one that's stuck.
 */
export function windowSightReporter(
  shown: () => boolean | null,
  send: (sight: WindowSight) => void,
): { hidden(): void; seen(): void; changed(): void; loaded(): void } {
  let covered = false
  let told: WindowSight | null = null
  const tell = (always: boolean) => {
    const now = shown()
    if (now === null) return
    const sight = { shown: now, covered: now && covered }
    if (!always && told && told.shown === sight.shown && told.covered === sight.covered) return
    told = sight
    send(sight)
  }
  return {
    hidden() {
      covered = shown() === true
      tell(false)
    },
    seen() {
      covered = false
      tell(false)
    },
    changed: () => tell(false),
    loaded: () => tell(true),
  }
}
