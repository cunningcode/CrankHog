import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { dropStashedFit, hasStashedFit, stashFit, stashedFit } from './fit-stash'

const DAY = 86_400_000

describe('the browser’s copies of ride files', () => {
  it('keeps a ride’s file for Strava, finds it, and lets it go once sent', async () => {
    await stashFit('Downloads/a.fit', new Uint8Array([1, 2, 3]))
    expect(await stashedFit('Downloads/a.fit')).toEqual(new Uint8Array([1, 2, 3]))
    expect(await hasStashedFit('Downloads/a.fit')).toBe(true)
    await dropStashedFit('Downloads/a.fit')
    expect(await hasStashedFit('Downloads/a.fit')).toBe(false)
    expect(await stashedFit('Downloads/a.fit')).toBeNull()
  })

  it('lets go of copies past 30 days when it keeps a new one', async () => {
    const now = Date.now()
    await stashFit('Downloads/old.fit', new Uint8Array([1]), now - 31 * DAY)
    await stashFit('Downloads/recent.fit', new Uint8Array([2]), now - 2 * DAY)
    await stashFit('Downloads/new.fit', new Uint8Array([3]), now)
    expect(await hasStashedFit('Downloads/old.fit')).toBe(false)
    expect(await hasStashedFit('Downloads/recent.fit')).toBe(true)
    expect(await hasStashedFit('Downloads/new.fit')).toBe(true)
  })
})
