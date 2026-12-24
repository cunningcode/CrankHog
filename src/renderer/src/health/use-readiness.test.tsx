import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { READINESS_WAIT_MS, useReadiness } from './use-readiness'
import type { TodaysReadiness } from './recovery'

const answers: ((v: TodaysReadiness | null) => void)[] = []
vi.mock('./recovery', () => ({ todaysReadiness: () => new Promise((r) => answers.push(r)) }))
const night = (day: string) => ({ source: 'garmin', days: [], readiness: { today: { day } } }) as unknown as TodaysReadiness

beforeEach(() => {
  answers.length = 0
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useReadiness', () => {
  it('stops waiting after a while, and still takes a late answer', async () => {
    const { result } = renderHook(() => useReadiness('2026-12-24'))
    expect(result.current).toBeUndefined()
    act(() => void vi.advanceTimersByTime(READINESS_WAIT_MS))
    expect(result.current).toBeNull()
    await act(async () => answers[0]!(night('2026-12-24')))
    expect(result.current?.readiness.today.day).toBe('2026-12-24')
  })

  it('never shows yesterday’s on a new day', async () => {
    const { result, rerender } = renderHook(({ d }) => useReadiness(d), { initialProps: { d: '2026-12-24' } })
    await act(async () => answers[0]!(night('2026-12-24')))
    rerender({ d: '2026-12-25' })
    expect(result.current).toBeUndefined()
    await act(async () => answers[1]!(null))
    expect(result.current).toBeNull()
  })
})
