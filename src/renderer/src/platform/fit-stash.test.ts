import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropStashedFit, hasStashedFit, stashFit, stashedFit } from './fit-stash'

const DAY = 86_400_000

describe('the browser’s copies of ride files', () => {
  afterEach(() => vi.restoreAllMocks())

  it('keeps a ride’s file for Strava, finds it, and lets it go once sent', async () => {
    expect(await stashFit('Downloads/a.fit', new Uint8Array([1, 2, 3]))).toBe(true)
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

  it('says so when the browser won’t keep a file, and holds it in memory for this visit', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(await stashFit('Downloads/full.fit', new Uint8Array([1]))).toBe(false)
    vi.restoreAllMocks()
    expect(await stashedFit('Downloads/full.fit')).toEqual(new Uint8Array([1]))
    expect(await hasStashedFit('Downloads/full.fit')).toBe(true)
    await dropStashedFit('Downloads/full.fit')
    expect(await hasStashedFit('Downloads/full.fit')).toBe(false)
  })
})
