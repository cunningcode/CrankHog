import { afterEach, describe, expect, it, vi } from 'vitest'
import { addedUnderOldStatusBar, blursTop, nothingOnlyHere, readInstallFacts, reinstallNoticeShows, syncedForReinstall, type InstallFacts } from './old-install'

let native = false
vi.mock('../platform/native', () => ({ isNative: () => native }))

/** A Home Screen app on iOS 26 leaves Safari's `Version/` out, and says 18_6 for the OS (frozen since 26). */
const IOS26_HOME_SCREEN = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const IOS26_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const IOS18_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1'
const IOS18_HOME_SCREEN = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const IOS17_HOME_SCREEN = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_7_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'

const old: InstallFacts = { standalone: true, insetTop: 62, upright: true, screenShort: 402, native: false, userAgent: IOS26_HOME_SCREEN }

afterEach(() => {
  native = false
  vi.unstubAllGlobals()
})

describe('addedUnderOldStatusBar', () => {
  it('is an upright Home Screen app with a top inset', () => {
    expect(addedUnderOldStatusBar(old)).toBe(true)
  })
  it('is never Safari, a new install or a phone held sideways', () => {
    expect(addedUnderOldStatusBar({ ...old, standalone: false })).toBe(false)
    expect(addedUnderOldStatusBar({ ...old, insetTop: 0 })).toBe(false)
    expect(addedUnderOldStatusBar({ ...old, upright: false })).toBe(false)
  })
  it('is never an iPad, whatever its window', () => {
    expect(addedUnderOldStatusBar({ ...old, insetTop: 24, screenShort: 744 })).toBe(false)
  })
  it('is never the iPhone app, whose web view has a top inset of its own', () => {
    expect(addedUnderOldStatusBar({ ...old, native: true })).toBe(false)
  })
  it('is never iOS before 26, where the top doesn’t blur', () => {
    expect(addedUnderOldStatusBar({ ...old, userAgent: IOS18_HOME_SCREEN })).toBe(false)
  })
})

describe('blursTop', () => {
  it('reads Safari’s own version when the user agent has it', () => {
    expect(blursTop(IOS26_SAFARI)).toBe(true)
    expect(blursTop(IOS18_SAFARI)).toBe(false)
  })
  it('without it, counts the frozen 18_6 and anything later as 26', () => {
    expect(blursTop(IOS26_HOME_SCREEN)).toBe(true)
    expect(blursTop(IOS26_HOME_SCREEN.replace('18_6', '18_7'))).toBe(true)
    expect(blursTop(IOS26_HOME_SCREEN.replace('18_6', '26_2'))).toBe(true)
  })
  it('is false for iOS 18.5 and older', () => {
    expect(blursTop(IOS18_HOME_SCREEN)).toBe(false)
    expect(blursTop(IOS17_HOME_SCREEN)).toBe(false)
  })
  it('counts a user agent that says neither', () => {
    expect(blursTop('Mozilla/5.0')).toBe(true)
  })
})

describe('readInstallFacts', () => {
  it('says when this is the iPhone app', () => {
    vi.stubGlobal('navigator', { ...navigator, standalone: true, userAgent: IOS26_HOME_SCREEN })
    native = true
    const facts = readInstallFacts()
    expect(facts.native).toBe(true)
    expect(addedUnderOldStatusBar(facts)).toBe(false)
  })
  it('passes the user agent on', () => {
    vi.stubGlobal('navigator', { ...navigator, standalone: false, userAgent: IOS17_HOME_SCREEN })
    expect(readInstallFacts()).toMatchObject({ native: false, userAgent: IOS17_HOME_SCREEN })
  })
})

describe('syncedForReinstall', () => {
  const done = { signedIn: true, syncing: false, lastSyncAt: 1, lastError: null, held: [], pending: false }
  it('waits for a pass that went through with nothing held', () => {
    expect(syncedForReinstall(done)).toBe(true)
    expect(syncedForReinstall({ ...done, lastSyncAt: null })).toBe(false)
    expect(syncedForReinstall({ ...done, syncing: true })).toBe(false)
    expect(syncedForReinstall({ ...done, lastError: 'offline' })).toBe(false)
    expect(syncedForReinstall({ ...done, held: [{}] })).toBe(false)
    expect(syncedForReinstall({ ...done, signedIn: false })).toBe(false)
  })
  it('waits while a change is still only on this device', () => {
    expect(syncedForReinstall({ ...done, pending: true })).toBe(false)
  })
})

describe('reinstallNoticeShows', () => {
  const clear = { oldInstall: true, synced: true, riding: false, recoveries: 0, uploadsWaiting: 0, profiles: 1 }
  it('shows on an old install once everything is in the account', () => {
    expect(reinstallNoticeShows(clear)).toBe(true)
    expect(reinstallNoticeShows({ ...clear, oldInstall: false })).toBe(false)
    expect(reinstallNoticeShows({ ...clear, synced: false })).toBe(false)
  })
  it('never over a ride, or while something lives only here', () => {
    expect(reinstallNoticeShows({ ...clear, riding: true })).toBe(false)
    expect(reinstallNoticeShows({ ...clear, recoveries: 1 })).toBe(false)
    expect(reinstallNoticeShows({ ...clear, uploadsWaiting: 1 })).toBe(false)
    expect(reinstallNoticeShows({ ...clear, profiles: 2 })).toBe(false)
  })
})

describe('nothingOnlyHere', () => {
  const clear = { recoveries: 0, uploadsWaiting: 0, profiles: 1 }
  it('holds off for a ride to recover, an upload on its way or another profile', () => {
    expect(nothingOnlyHere(clear)).toBe(true)
    expect(nothingOnlyHere({ ...clear, recoveries: 1 })).toBe(false)
    expect(nothingOnlyHere({ ...clear, uploadsWaiting: 1 })).toBe(false)
    expect(nothingOnlyHere({ ...clear, profiles: 2 })).toBe(false)
    expect(nothingOnlyHere({ ...clear, profiles: null })).toBe(false)
    expect(nothingOnlyHere({ ...clear, uploadsWaiting: null })).toBe(false)
  })
})
