// Files and links in a browser (the web app), where an iPhone browser may not
// behave like Chrome: Bluefy and the other browsers that add Web Bluetooth to
// WebKit may block a new tab, or do nothing with a download link (or open the
// file in place of the app). Each is checked for, never keyed on a browser's
// name; the iPhone app (Capacitor) has its own ways in native.ts.
import { isAppleMobile } from '@core/support/bluefy'

/** A browser on an iPhone or iPad (Safari, Bluefy, Chrome…), not the App Store app. */
export function appleMobileBrowser(nav: Navigator = navigator, native = false): boolean {
  return !native && isAppleMobile(nav.userAgent, nav.maxTouchPoints)
}

export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled'

interface SaveDeps {
  nav?: Navigator
  doc?: Document
  /** Object URLs, for tests. */
  urls?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>
}

/**
 * Saves a file the rider asked for. With `share`, the share sheet opens where
 * the browser can share files (an iPhone's: Save to Files, AirDrop, Mail…);
 * otherwise, or where sharing fails, it downloads. Call it from a tap: a share
 * sheet only opens for one.
 */
export async function saveBlob(name: string, blob: Blob, opts: { share?: boolean } & SaveDeps = {}): Promise<SaveOutcome> {
  const nav = opts.nav ?? navigator
  if (opts.share && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' })
    if (nav.canShare({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: name })
        return 'shared'
      } catch (e) {
        // the rider closed the sheet: nothing more to do
        if ((e as { name?: string } | null)?.name === 'AbortError') return 'cancelled'
        // anything else (no tap behind it, a type the sheet won't take): the download link instead
      }
    }
  }
  const doc = opts.doc ?? document
  const urls = opts.urls ?? URL
  const url = urls.createObjectURL(blob)
  const a = doc.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  a.click()
  setTimeout(() => urls.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

/**
 * Opens a link in a new tab, or in this one where the browser won't open a
 * tab (a blocked pop-up gives no window). Pages that come back to the app,
 * such as Strava's sign-in, finish either way. With `stay` (a ride is
 * recording: leaving the page would end it) it never goes away from this
 * page, and says 'blocked' when no tab opened.
 */
export function openExternal(url: string, opts: { stay?: boolean; win?: Pick<Window, 'open' | 'location'> } = {}): 'tab' | 'here' | 'blocked' {
  const win = opts.win ?? window
  // not 'noopener' as a feature: with it, open() returns null even when the tab opened
  const tab = win.open(url, '_blank')
  if (tab) {
    try {
      tab.opener = null
    } catch {
      // a tab on another origin may refuse; it has no use for the opener anyway
    }
    return 'tab'
  }
  if (opts.stay) return 'blocked'
  win.location.href = url
  return 'here'
}

type WakeLockSentinelLike = { release(): Promise<void>; addEventListener?: (type: 'release', l: () => void) => void }
type WakeLockLike = { request(type: 'screen'): Promise<WakeLockSentinelLike> }

/**
 * The screen kept on during a ride. iOS lets go of a wake lock whenever the
 * page is hidden (another app, the lock button), so it's asked for again each
 * time the page comes back while it's still wanted.
 */
export class ScreenWake {
  private sentinel: WakeLockSentinelLike | null = null
  /** The request in flight, so two calls never ask twice. */
  private asking: Promise<boolean> | null = null
  private wanted = false
  private listening = false

  constructor(
    private readonly nav: Navigator = navigator,
    private readonly doc: Pick<Document, 'visibilityState' | 'addEventListener'> = document,
  ) {}

  /** Whether this browser can keep the screen on at all. */
  get supported(): boolean {
    return typeof (this.nav as unknown as { wakeLock?: WakeLockLike }).wakeLock?.request === 'function'
  }

  /** Resolves false where the screen can't be kept on (no Wake Lock API, or the browser said no). */
  async set(on: boolean): Promise<boolean> {
    this.wanted = on
    if (!on) {
      const s = this.sentinel
      this.sentinel = null
      await s?.release().catch(() => undefined)
      return true
    }
    if (!this.supported) return false
    if (!this.listening) {
      this.listening = true
      this.doc.addEventListener('visibilitychange', () => {
        if (this.wanted && !this.sentinel && this.doc.visibilityState === 'visible') void this.acquire()
      })
    }
    return this.acquire()
  }

  private acquire(): Promise<boolean> {
    if (this.sentinel) return Promise.resolve(true)
    this.asking ??= this.request().finally(() => {
      this.asking = null
    })
    return this.asking
  }

  private async request(): Promise<boolean> {
    try {
      const s = await (this.nav as unknown as { wakeLock: WakeLockLike }).wakeLock.request('screen')
      // turned off while asking: let it go at once
      if (!this.wanted) {
        await s.release().catch(() => undefined)
        return true
      }
      this.sentinel = s
      s.addEventListener?.('release', () => {
        if (this.sentinel === s) this.sentinel = null
      })
      return true
    } catch {
      return false
    }
  }
}
