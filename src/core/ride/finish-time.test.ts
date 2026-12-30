import { describe, expect, it } from 'vitest'
import { finishAt } from './finish-time'

describe('finishAt', () => {
  it('is now and what is left', () => {
    expect(finishAt(1_000_000, 600)).toBe(1_600_000)
  })

  it('is nothing without an end, or past it', () => {
    expect(finishAt(1_000_000, null)).toBeNull()
    expect(finishAt(1_000_000, 0, 1_000_500)).toBeNull()
    expect(finishAt(1_000_000, Infinity)).toBeNull()
  })

  it('holds still for a second or two either way, and follows a pause or a skipped interval', () => {
    expect(finishAt(1_001_250, 600, 1_600_000)).toBe(1_600_000)
    expect(finishAt(1_060_000, 600, 1_600_000)).toBe(1_660_000)
    expect(finishAt(1_000_000, 300, 1_600_000)).toBe(1_300_000)
  })
})
