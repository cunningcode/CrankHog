import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge, EventMap } from '@shared/ipc/contract'
import { rideStore } from '../../stores/ride'
import { startWindowShown } from '../../stores/window-shown'
import { decorationRests, dropFrame, frameTime, FRESH_MS, nextDecorationFrame, nextFrame, UNFOCUSED_REST_MS, UNTOUCHED_REST_MS } from './next-frame'

let sight: (w: EventMap['window.shown']) => void = () => {}
let stop = () => {}
let asked: { mockClear(): unknown; mock: { calls: unknown[] } }
const loops: (() => void)[] = []

/** A picture that asks for its next frame every time it's drawn; says how many it has drawn. */
function loop(next: typeof nextFrame, waitMs = 0): () => number {
  let n = 0
  let id = 0
  const draw = () => {
    n++
    id = next(draw, waitMs)
  }
  id = next(draw, waitMs)
  loops.push(() => dropFrame(id))
  return () => n
}
/** Frames asked of the display, and drawn, over `ms`. */
function over(ms: number, drawn: () => number) {
  asked.mockClear()
  const before = drawn()
  vi.advanceTimersByTime(ms)
  return { asked: asked.mock.calls.length, drawn: drawn() - before }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  window.crankhog = {
    platform: 'electron',
    on: (_e: string, l: (p: EventMap['window.shown']) => void) => {
      sight = l
      return () => {}
    },
  } as unknown as CrankHogBridge
  stop = startWindowShown()
  asked = vi.spyOn(globalThis, 'requestAnimationFrame')
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  window.dispatchEvent(new Event('pointermove'))
})
afterEach(() => {
  for (const drop of loops.splice(0)) drop()
  rideStore.setState({ active: false })
  stop()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('nextFrame', () => {
  it('asks the display for nothing at all while nobody can see the window, and carries on once they can', () => {
    for (const next of [nextFrame, nextDecorationFrame]) {
      const drawn = loop(next)
      expect(over(1000, drawn).drawn).toBeGreaterThan(50)
      for (const gone of [{ shown: false }, { shown: true, covered: true }]) {
        sight(gone)
        expect(document.documentElement.hasAttribute('data-unseen')).toBe(true)
        vi.advanceTimersByTime(20)
        expect(over(60_000, drawn)).toEqual({ asked: 0, drawn: 0 })
        sight({ shown: true, covered: false })
        expect(document.documentElement.hasAttribute('data-unseen')).toBe(false)
        expect(over(1000, drawn).drawn).toBeGreaterThan(50)
      }
      loops.pop()!()
    }
  })

  it('asks only for the frames it draws when they are further apart', () => {
    const drawn = loop(nextDecorationFrame, 80)
    const got = over(1000, drawn)
    expect(got.drawn).toBeGreaterThanOrEqual(10)
    expect(got.asked).toBeLessThanOrEqual(got.drawn + 1)
  })

  it('draws two decorations at 30 frames a second in the same display frames, not turn about', () => {
    const at: number[][] = [[], []]
    const start = (list: number[]) => {
      let id = 0
      let last = -Infinity
      // as the loops do: called early, it asks again for what's left of its time
      const draw = (now: number) => {
        const due = now - last >= 29
        if (due) last = now
        id = nextDecorationFrame(draw, last + 1000 / 30 - now)
        if (due) list.push(now)
      }
      id = nextDecorationFrame(draw)
      loops.push(() => dropFrame(id))
    }
    start(at[0]!)
    vi.advanceTimersByTime(48)
    start(at[1]!)
    vi.advanceTimersByTime(2000)
    expect(new Set([...at[0]!, ...at[1]!].filter((t) => t > at[1]![2]!)).size).toBeLessThanOrEqual(at[0]!.length)
    expect(at[1]!.length).toBeGreaterThan(50)
    expect(at[1]!.slice(5).every((t) => at[0]!.includes(t))).toBe(true)
  })

  it('draws a covered ride about once a second and its decorations not at all, back at full rate at once', () => {
    rideStore.setState({ active: true })
    const road = loop(nextFrame)
    const badge = loop(nextDecorationFrame)
    sight({ shown: true, covered: true })
    vi.advanceTimersByTime(20)
    const got = over(10_000, road)
    expect(got.drawn).toBeGreaterThanOrEqual(9)
    expect(got.drawn).toBeLessThanOrEqual(11)
    expect(got.asked).toBeLessThanOrEqual(11)
    expect(over(5000, badge).drawn).toBe(0)
    sight({ shown: true, covered: false })
    expect(over(100, road).drawn).toBeGreaterThanOrEqual(4)
  })

  it('rests a decoration nobody has touched for two minutes until the pointer moves, never the road', () => {
    const badge = loop(nextDecorationFrame)
    const road = loop(nextFrame)
    vi.advanceTimersByTime(UNTOUCHED_REST_MS + 100)
    expect(over(1000, badge).drawn).toBe(0)
    expect(over(1000, road).drawn).toBeGreaterThan(50)
    window.dispatchEvent(new Event('pointermove'))
    expect(over(1000, badge).drawn).toBeGreaterThan(50)
  })

  it('never draws a frame taken back, waiting for the display, its time or somebody to see it', () => {
    const draw = vi.fn()
    dropFrame(nextFrame(draw))
    dropFrame(nextFrame(draw, 500))
    sight({ shown: false })
    dropFrame(nextFrame(draw))
    sight({ shown: true })
    vi.advanceTimersByTime(2000)
    expect(draw).not.toHaveBeenCalled()
  })
})

describe('frameTime', () => {
  it('takes a frame stamped with the display frame just gone for the one that was wanted, once its time has come', () => {
    expect(frameTime(1000, 1000, 1001)).toBe(1000)
    expect(frameTime(1016, 1000, 1017)).toBe(1016)
    // asked for at 996, answered at once and stamped 983
    expect(frameTime(983, 1000, 996)).toBe(1000)
    // really too soon
    expect(frameTime(983, 1000, 984)).toBeNull()
  })
})

describe('decorationRests', () => {
  const w = { now: 1_000_000, riding: false, focused: true, blurredAt: 0, touchedAt: 1_000_000, since: 0 }
  it('rests a while after the window was last in use', () => {
    expect(decorationRests(w)).toBe(false)
    expect(decorationRests({ ...w, touchedAt: w.now - UNTOUCHED_REST_MS })).toBe(true)
    const away = { ...w, focused: false, touchedAt: w.now - UNFOCUSED_REST_MS }
    expect(decorationRests(away)).toBe(true)
    expect(decorationRests({ ...away, blurredAt: w.now - 1000 })).toBe(false)
    // the pointer over a window behind another app's
    expect(decorationRests({ ...away, touchedAt: w.now - 1000 })).toBe(false)
  })
  it('never during a ride, and never before a new picture has drawn itself', () => {
    const left = { ...w, focused: false, touchedAt: 0 }
    expect(decorationRests({ ...left, riding: true })).toBe(false)
    expect(decorationRests({ ...left, since: w.now - FRESH_MS + 1 })).toBe(false)
    expect(decorationRests(left)).toBe(true)
  })
})
