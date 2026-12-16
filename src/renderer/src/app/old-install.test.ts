import { describe, expect, it } from 'vitest'
import { addedUnderOldStatusBar, nothingOnlyHere, syncedForReinstall } from './old-install'

describe('addedUnderOldStatusBar', () => {
  it('is an upright Home Screen app with a top inset', () => {
    expect(addedUnderOldStatusBar({ standalone: true, insetTop: 62, upright: true, screenShort: 402 })).toBe(true)
  })
  it('is never Safari, a new install or a phone held sideways', () => {
    expect(addedUnderOldStatusBar({ standalone: false, insetTop: 62, upright: true, screenShort: 402 })).toBe(false)
    expect(addedUnderOldStatusBar({ standalone: true, insetTop: 0, upright: true, screenShort: 402 })).toBe(false)
    expect(addedUnderOldStatusBar({ standalone: true, insetTop: 62, upright: false, screenShort: 402 })).toBe(false)
  })
  it('is never an iPad, whatever its window', () => {
    expect(addedUnderOldStatusBar({ standalone: true, insetTop: 24, upright: true, screenShort: 744 })).toBe(false)
  })
})

describe('syncedForReinstall', () => {
  const done = { signedIn: true, syncing: false, lastSyncAt: 1, lastError: null, held: [] }
  it('waits for a pass that went through with nothing held', () => {
    expect(syncedForReinstall(done)).toBe(true)
    expect(syncedForReinstall({ ...done, lastSyncAt: null })).toBe(false)
    expect(syncedForReinstall({ ...done, syncing: true })).toBe(false)
    expect(syncedForReinstall({ ...done, lastError: 'offline' })).toBe(false)
    expect(syncedForReinstall({ ...done, held: [{}] })).toBe(false)
    expect(syncedForReinstall({ ...done, signedIn: false })).toBe(false)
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
  })
})
