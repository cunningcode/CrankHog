// A Home Screen icon added before 2.2.x's fix (#171) keeps the black-translucent
// status bar it was added with: iOS lays the page out under the status bar, and
// since iOS 26 it blurs and dims the top of the page, the top bar's piggy bank and
// device chips with it. No CSS takes that blur away (WebKit only replaces it with
// a solid fill when the shell reports the top as covered, which it doesn't for
// black-translucent), so the fix is to add the icon again, which picks up today's
// `default` status bar. Such an install is the only one with a top inset in a
// Home Screen app held upright: under the `default` style the page starts below
// the status bar and the inset is 0. The iPhone app's web view has a top inset
// of its own, so it never counts; nor does iOS before 26, which doesn't blur.

import { isNative } from '../platform/native'

const DISMISSED = 'crankhog.web.reinstallNotice' // the install's, not a profile's: every profile shares the icon

export interface InstallFacts {
  /** iOS's own `navigator.standalone`: true only in a Home Screen web app (never Safari, the iPhone app's web view or the Mac) */
  standalone: boolean
  /** env(safe-area-inset-top) in CSS pixels */
  insetTop: number
  /** the page is taller than it is wide (the inset is 0 sideways whatever the style) */
  upright: boolean
  /** the screen's shorter side in CSS pixels: an iPhone's is under 600 (440 at most), an iPad's 744 or more */
  screenShort: number
  /** the iPhone app (Capacitor): its web view has a top inset whatever the status bar */
  native: boolean
  /** the user agent, for which iOS this is (`blursTop`) */
  userAgent: string
}

/** A phone, by the screen rather than the window: an iPad Home Screen app in a narrow split view or
 *  Stage Manager window can report a top inset under the `default` style. */
const PHONE_SCREEN_MAX = 600

/**
 * iOS 26 or later, where the top blurs. Safari's `Version/` is the real one when the user agent has it. Since 26
 * the `OS 18_6` part is frozen at about the last release before 26 (18_6 when 26 came out), so without `Version/`
 * (a Home Screen app may leave it out) 18.6 and up could be 26 and count; below that is iOS 18.5 or older. A user
 * agent that says neither counts too: better a note than none.
 */
export function blursTop(userAgent: string): boolean {
  const safari = /\bVersion\/(\d+)/.exec(userAgent)
  if (safari) return Number(safari[1]) >= 26
  const os = /\bOS (\d+)_(\d+)/.exec(userAgent)
  if (!os) return true
  const major = Number(os[1])
  return major > 18 || (major === 18 && Number(os[2]) >= 6)
}

export const addedUnderOldStatusBar = (f: InstallFacts): boolean =>
  !f.native && f.standalone && f.upright && f.insetTop > 0 && f.screenShort < PHONE_SCREEN_MAX && blursTop(f.userAgent)

/** Removing the icon takes the install's storage with it, so the note waits for a pass that went through
 *  with nothing held, and nothing changed since that no pass has taken up yet (`pending`, cloud/runtime.ts):
 *  what was changed here is in the account. */
export const syncedForReinstall = (s: {
  signedIn: boolean
  syncing: boolean
  lastSyncAt: number | null
  lastError: string | null
  held: readonly unknown[]
  pending: boolean
}): boolean => s.signedIn && !s.syncing && !s.pending && s.lastSyncAt !== null && s.lastError === null && s.held.length === 0

export function readInstallFacts(): InstallFacts {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const screenShort = Math.min(screen.width, screen.height)
  const native = isNative()
  const userAgent = navigator.userAgent
  if (!standalone || native) return { standalone, insetTop: 0, upright: true, screenShort, native, userAgent }
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top)'
  document.body.appendChild(probe)
  const insetTop = parseFloat(getComputedStyle(probe).paddingTop) || 0
  probe.remove()
  return { standalone, insetTop, upright: window.innerHeight >= window.innerWidth, screenShort, native, userAgent }
}

export const reinstallNoticeDismissed = (): boolean => {
  try {
    return localStorage.getItem(DISMISSED) === '1'
  } catch {
    return false
  }
}

export const dismissReinstallNotice = (): void => {
  try {
    localStorage.setItem(DISMISSED, '1')
  } catch {
    // private mode: it shows again next launch
  }
}

/** What lives only in this install and would go with the icon, whatever the last sync says: a ride left to
 *  recover (never synced: it was never finished; web-shim.ts's journal), a ride still on its way to Strava (the
 *  queue and its FIT copy are the install's), and another profile on the device (signed out, or its own account
 *  unsynced). */
export interface OnlyHere {
  recoveries: number
  /** queued or going; null until the queue's been read */
  uploadsWaiting: number | null
  /** null until known */
  profiles: number | null
}

export const nothingOnlyHere = (h: OnlyHere): boolean => h.recoveries === 0 && h.uploadsWaiting === 0 && h.profiles === 1

/** Whether the note shows over the page now: an old install, everything here in the account, nothing only
 *  here, and never over a ride or one still saving. */
export const reinstallNoticeShows = (s: { oldInstall: boolean; synced: boolean; riding: boolean } & OnlyHere): boolean =>
  s.oldInstall && s.synced && !s.riding && nothingOnlyHere(s)
