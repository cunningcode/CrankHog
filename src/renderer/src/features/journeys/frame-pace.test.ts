import { afterEach, describe, expect, it } from 'vitest'
import type { CrankHogBridge, EventMap } from '@shared/ipc/contract'
import { startWindowShown } from '../../stores/window-shown'
import { currentPace, frameDue, framePace, pixelFrameDue } from './frame-pace'

/** A bridge that only carries main's window.shown event, sent by the test. */
function fakeBridge() {
  const heard = new Set<(p: EventMap['window.shown']) => void>()
  window.crankhog = {
    platform: 'electron',
    on: (_event: string, l: (p: EventMap['window.shown']) => void) => {
      heard.add(l)
      return () => heard.delete(l)
    },
  } as unknown as CrankHogBridge
  return (shown: boolean) => heard.forEach((l) => l({ shown }))
}

let stop = () => {}
afterEach(() => stop())

describe('framePace', () => {
  it('rests while nobody can see the window, and slows while another app is in use', () => {
    expect(framePace({ shown: true, hidden: false, focused: true })).toBe('full')
    expect(framePace({ shown: true, hidden: false, focused: false })).toBe('reduced')
    expect(framePace({ shown: false, hidden: false, focused: false })).toBe('paused')
    expect(framePace({ shown: true, hidden: true, focused: true })).toBe('paused')
    // covered by other windows: none, or a glimpse now and then with a ride under way (its moments are pictures of it)
    expect(framePace({ shown: true, covered: true, hidden: false, focused: false })).toBe('paused')
    expect(framePace({ shown: true, covered: true, hidden: false, focused: false, riding: true })).toBe('glimpse')
    expect(framePace({ shown: false, covered: true, hidden: false, focused: false, riding: true })).toBe('paused')
  })

  it('draws every frame, every other frame, or none', () => {
    const drawn = (pace: Parameters<typeof frameDue>[0]) => {
      let last = -Infinity
      let n = 0
      // a second of frames at 60 Hz
      for (let k = 0; k < 60; k++) {
        const t = (k * 1000) / 60
        if (!frameDue(pace, t, last)) continue
        last = t
        n++
      }
      return n
    }
    expect(drawn('full')).toBe(60)
    expect(drawn('reduced')).toBe(30)
    expect(drawn('paused')).toBe(0)
  })

  it('draws the Pixel Road every frame up to 60 a second, evenly, whatever the screen’s rate and a little jitter', () => {
    const gaps = (pace: Parameters<typeof pixelFrameDue>[0], hz: number) => {
      let last = -Infinity
      const at: number[] = []
      for (let k = 0; k < hz * 2; k++) {
        // frames a fraction of a millisecond early or late
        const t = (k * 1000) / hz + (k % 3 === 0 ? 0.4 : k % 3 === 1 ? -0.4 : 0)
        if (!pixelFrameDue(pace, t, last)) continue
        last = t
        at.push(t)
      }
      return at.slice(1).map((t, i) => Math.round(t - at[i]!))
    }
    // every frame at 60 Hz, every other at 120 Hz: never a long frame among short ones
    expect(new Set(gaps('full', 60))).toEqual(new Set([16, 17]))
    expect(new Set(gaps('full', 120))).toEqual(new Set([16, 17]))
    expect(gaps('full', 60).length).toBe(119)
    // 30 a second while another app is in use, none while nobody can see it
    expect(new Set(gaps('reduced', 60))).toEqual(new Set([33, 34]))
    expect(new Set(gaps('reduced', 120))).toEqual(new Set([33, 34]))
    expect(gaps('paused', 60)).toEqual([])
  })

  it('hears a window minimized from the start, before the 3D view drew anything', () => {
    const main = fakeBridge()
    stop = startWindowShown()
    // main tells the page how things stand once it loads: already minimized
    main(false)
    expect(currentPace()).toBe('paused')
    main(true)
    expect(currentPace()).not.toBe('paused')
  })
})
