// The main window's first page load, kept from failing for good (December 2026). At launch macOS can ask for the
// keychain; left unanswered a few seconds, the app's network process can die and the first load fails. The window was
// only shown on ready-to-show, which a failed load never brings, so the app ran with no window at all, even once the
// prompt was gone. Now a failed first load is tried again, waiting longer each time, and the window shows anyway after
// a few seconds or the first failure; if every try fails it says so, and keeps trying now and then.

/** Waits before each try again, ms. */
export const RETRY_MS = [500, 1_000, 2_000, 4_000, 8_000] as const
/** Once those are spent, the message shows and a try goes this often. */
export const SLOW_RETRY_MS = 30_000
/** The window shows by now however the load is going, ms. */
export const SHOW_BY_MS = 8_000

/** Chromium's code for a load stopped by another (a reload, a redirect): not a failure. */
const ABORTED = -3

export interface FirstLoadHooks {
  load: () => void
  show: () => void
  /** The page couldn't load after every try: say so in the window. */
  showMessage: () => void
  schedule: (f: () => void, ms: number) => () => void
  log?: (line: string) => void
}

export interface FirstLoad {
  /** The page loaded (the app's own page, not the message). */
  loaded: () => void
  /** A main-frame load failed. */
  failed: (code: number, description: string) => void
  /** The window closed: nothing more is tried. */
  stop: () => void
}

export function firstLoad(h: FirstLoadHooks): FirstLoad {
  let done = false
  let tries = 0
  let cancelRetry: (() => void) | null = null
  const cancelShow = h.schedule(() => !done && h.show(), SHOW_BY_MS)
  const stop = () => {
    done = true
    cancelShow()
    cancelRetry?.()
    cancelRetry = null
  }
  return {
    loaded: () => {
      if (done) return
      stop()
    },
    failed: (code, description) => {
      if (done || code === ABORTED || cancelRetry) return
      h.log?.(`[crankhog] page load failed (${code} ${description}); try ${tries + 1}`)
      h.show()
      const wait = RETRY_MS[tries]
      tries += 1
      // the message each time the slow tries fail too: a failed try leaves Chromium's blank error page over it
      if (wait === undefined) h.showMessage()
      cancelRetry = h.schedule(() => {
        cancelRetry = null
        if (!done) h.load()
      }, wait ?? SLOW_RETRY_MS)
    },
    stop,
  }
}

/** The window's page events, as main-window.ts hands them on. */
export interface LoadEvents {
  /** The app's page is being loaded (the first time, or a try again). */
  loading: () => void
  /** The message page is being loaded: its events are none of first-load's business. */
  messaging: () => void
  didFailLoad: (code: number, description: string, isMainFrame: boolean) => void
  didFinishLoad: (url: string) => void
  didStopLoading: () => void
}

/**
 * How each load of the app's page went, from the window's events, told to `first` once a load. Seen in Electron
 * (December 2026): a refused load fires did-fail-load and then did-finish-load under the app's own address (Chromium's
 * error page), so a finish after a failure is no load; and a load lost with the network process (the main process held
 * up by a keychain prompt) fires only did-stop-loading, with an empty address and no error, so stopping with nothing
 * loaded is a failure.
 */
export function loadEvents(first: FirstLoad): LoadEvents {
  let wanted = false
  let outcome: 'none' | 'loaded' | 'failed' = 'none'
  return {
    loading: () => {
      wanted = true
      outcome = 'none'
    },
    messaging: () => {
      wanted = false
    },
    didFailLoad: (code, description, isMainFrame) => {
      if (!isMainFrame || !wanted) return
      outcome = 'failed'
      first.failed(code, description)
    },
    didFinishLoad: (url) => {
      if (!wanted || outcome !== 'none' || !url) return
      outcome = 'loaded'
      first.loaded()
    },
    didStopLoading: () => {
      if (!wanted || outcome !== 'none') return
      outcome = 'failed'
      first.failed(0, 'stopped without loading')
    },
  }
}

/** What the window says when the page can't load: plain words, no script, in the app's dark ground. */
export const LOAD_FAILED_PAGE =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(
    '<!doctype html><meta charset="utf-8"><title>CrankHog</title>' +
      '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0f1a;color:#e8ecf4;font:16px -apple-system,system-ui,sans-serif;text-align:center">' +
      '<div style="max-width:28em;padding:2em"><h1 style="font-size:1.4em;font-weight:600">CrankHog can’t open its page yet</h1>' +
      '<p style="color:#9aa4b8;line-height:1.5">If macOS asked for your password or keychain, answer it. CrankHog keeps trying every 30 seconds. If this stays, quit CrankHog and open it again.</p></div>',
  )
