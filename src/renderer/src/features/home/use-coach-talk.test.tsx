import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCoachTalk } from './use-coach-talk'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Lines in turn from `lines`, round and round. */
const cycle = (lines: string[]) => {
  let i = 0
  return vi.fn(() => lines[i++ % lines.length]!)
}

describe('what the coach says, and when', () => {
  it('says a line once they’ve had a moment, then another every 20 to 30 seconds', () => {
    const next = cycle(['A', 'B'])
    const { result } = renderHook(() => useCoachTalk('drill-sergeant', next))
    expect(result.current!.talk.text).toBeNull()
    act(() => void vi.advanceTimersByTime(800))
    expect(result.current!.talk.text).toBe('A')
    act(() => void vi.advanceTimersByTime(30_000))
    expect(result.current!.talk.text).toBe('B')
  })

  it('never says the same line twice running when there’s another to say', () => {
    const lines = ['Saddle.', 'Saddle.', 'Saddle.', 'Now.']
    const next = cycle(lines)
    const { result } = renderHook(() => useCoachTalk('drill-sergeant', next))
    act(() => void vi.advanceTimersByTime(800))
    const said = [result.current!.talk.text]
    for (let i = 0; i < 6; i++) {
      act(() => result.current!.again())
      said.push(result.current!.talk.text)
    }
    for (let i = 1; i < said.length; i++) expect(said[i]).not.toBe(said[i - 1])
  })

  it('gives a line asked for with a click its full time before the next', () => {
    const next = cycle(['A', 'B', 'C'])
    const { result } = renderHook(() => useCoachTalk('drill-sergeant', next))
    act(() => void vi.advanceTimersByTime(800))
    // just before the next line would have come, ask for one
    act(() => void vi.advanceTimersByTime(19_000))
    act(() => result.current!.again())
    const asked = result.current!.talk.text
    act(() => void vi.advanceTimersByTime(19_000))
    expect(result.current!.talk.text).toBe(asked)
  })

  it('has a new coach say something of their own at once', () => {
    const sarge = vi.fn(() => 'Drop and give me twenty.')
    const dad = vi.fn(() => 'I’m not angry, I’m disappointed.')
    const { result, rerender } = renderHook(({ id, next }) => useCoachTalk(id, next), { initialProps: { id: 'drill-sergeant', next: sarge } })
    act(() => void vi.advanceTimersByTime(800))
    expect(result.current!.talk.text).toBe('Drop and give me twenty.')
    rerender({ id: 'disappointed-dad', next: dad })
    expect(result.current!.talk.text).toBe('I’m not angry, I’m disappointed.')
  })

  it('says nothing with the coach turned off', () => {
    const { result } = renderHook(() => useCoachTalk('drill-sergeant', null))
    act(() => void vi.advanceTimersByTime(60_000))
    expect(result.current).toBeNull()
  })
})
