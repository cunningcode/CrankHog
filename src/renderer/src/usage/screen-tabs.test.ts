import { describe, expect, it } from 'vitest'
import { SCREEN_TABS } from '@core/usage/usage-events'
import { TROUGH_PARTS } from '../features/wardrobe/trough-search'

describe('usage stats screen tabs', () => {
  it('know every part of the Trough, as the Trough does', () => {
    expect(SCREEN_TABS['/trough']).toEqual([...TROUGH_PARTS])
  })
})
