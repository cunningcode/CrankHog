import { afterEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ on: false }))
vi.mock('../../platform/native', () => ({ isNative: () => native.on }))
const { bikeFundShown } = await import('./bike-fund')

describe('the bike fund per build', () => {
  afterEach(() => {
    native.on = false
  })

  it('shows in the Mac and web apps while a tip link is set', () => {
    expect(bikeFundShown()).toBe(true)
  })

  it('never shows in the iPhone app (App Review guideline 3.1.1)', () => {
    native.on = true
    expect(bikeFundShown()).toBe(false)
  })
})
