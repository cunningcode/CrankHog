import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorld, pixelLayout, renderFrame, roadHeight, seedFromId, type SceneInput } from '@core/pixel-road'
import { DEFAULT_OUTFIT, resolveLook } from '@core/wardrobe'
import type * as PixelRoadCore from '@core/pixel-road'
import { NO_PACKS } from '@core/hogbucks/road'
import type { CrankHogBridge, EventMap } from '@shared/ipc/contract'
import { EMPTY_FRAME, type LiveRide } from '@shared/live'
import { armFriendGhost, bindFriendGhost, friendGhostStore } from '../../community/ghost'
import { liveStore } from '../../stores/live'
import { rideStore } from '../../stores/ride'
import { startWindowShown } from '../../stores/window-shown'
import { roadPacksNow } from '../../hogbucks/road'
import type * as RoadPacksNow from '../../hogbucks/road'
import { WARDROBE_ACCENT, wardrobeStore } from '../../wardrobe/store'
import { pixelCacheSizes, releasePixelCaches, usePixelLoop } from './use-pixel-loop'

// the real renderer, watched, so a test can read the scene each frame was drawn from
vi.mock('@core/pixel-road', async (importOriginal) => {
  const core = await importOriginal<typeof PixelRoadCore>()
  return { ...core, renderFrame: vi.fn(core.renderFrame) }
})
const lastScene = (): SceneInput => vi.mocked(renderFrame).mock.calls.at(-1)![1]
// the rider's road packs, watched, so a test can turn them on
vi.mock('../../hogbucks/road', async (importOriginal) => {
  const road = await importOriginal<typeof RoadPacksNow>()
  return { ...road, roadPacksNow: vi.fn(road.roadPacksNow) }
})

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

/** A canvas whose 2D context only counts the frames put on it. */
function fakeCanvas() {
  const putImageData = vi.fn()
  const el = document.createElement('canvas')
  el.getContext = (() => ({ putImageData })) as unknown as HTMLCanvasElement['getContext']
  return { ref: { current: el }, frames: () => putImageData.mock.calls.length }
}

let stopShown = () => {}
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  if (typeof ImageData === 'undefined')
    vi.stubGlobal(
      'ImageData',
      class {
        data: Uint8ClampedArray
        constructor(
          readonly width: number,
          readonly height: number,
        ) {
          this.data = new Uint8ClampedArray(width * height * 4)
        }
      },
    )
  releasePixelCaches()
  vi.mocked(renderFrame).mockClear()
})
afterEach(() => {
  cleanup()
  stopShown()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  rideStore.setState({ active: false, rideId: null, snapshot: null, plan: null })
  liveStore.setState(EMPTY_FRAME, true)
  wardrobeStore.setState({ look: ROAD_LOOK })
  vi.mocked(roadPacksNow).mockReset()
})

const ROAD_LOOK = wardrobeStore.getState().look
/** The rider in the rickshaw, with Sir Loin waving from its cab, or back on their road bike. */
const rickshaw = (on: boolean) => act(() => wardrobeStore.setState({ look: on ? resolveLook({ ...DEFAULT_OUTFIT, bike: 'bike.rickshaw' }, WARDROBE_ACCENT) : ROAD_LOOK }))

/** The window in sight again (an earlier test may have left it hidden). */
const inSight = () => {
  fakeBridge()
  stopShown = startWindowShown()
}

/** A ride under way, `distanceM` along. */
const riding = (rideId: string, distanceM: number) =>
  act(() => rideStore.setState({ active: true, rideId, snapshot: { state: 'riding', distanceM, movingS: distanceM / 8 } as LiveRide }))
/** The trainer in SIM mode at a grade (null: ERG, no grade at all). */
const simGrade = (gradePct: number | null) => act(() => liveStore.setState({ ...EMPTY_FRAME, trainer: { ...EMPTY_FRAME.trainer, rawGradePct: gradePct } }, true))

const options = { ftpW: 250, coachHue: 160, reduced: false, onPlace: () => {} }

describe('the Pixel Road loop', () => {
  it('draws every display frame up to 60 fps, and lets its sprites and skies go when the view closes', () => {
    const canvas = fakeCanvas()
    const { unmount } = renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    vi.advanceTimersByTime(1000)
    // at 30 its road stepped a dozen CSS pixels at a time filling a window
    expect(canvas.frames()).toBeGreaterThanOrEqual(55)
    expect(canvas.frames()).toBeLessThanOrEqual(63)
    expect(pixelCacheSizes().sprites).toBeGreaterThan(0)
    expect(pixelCacheSizes().skies).toBeGreaterThan(0)

    unmount()
    expect(pixelCacheSizes()).toEqual({ sprites: 0, skies: 0 })
    const after = canvas.frames()
    vi.advanceTimersByTime(1000)
    expect(canvas.frames()).toBe(after)
  })

  it('draws 30 fps while another app is in use', () => {
    inSight()
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    vi.advanceTimersByTime(1000)
    expect(canvas.frames()).toBeGreaterThanOrEqual(25)
    expect(canvas.frames()).toBeLessThanOrEqual(31)
    vi.mocked(document.hasFocus).mockRestore()
  })

  it('draws nothing while main says nobody can see the window, and picks up again when they can', () => {
    const send = fakeBridge()
    stopShown = startWindowShown()
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    vi.advanceTimersByTime(500)
    expect(canvas.frames()).toBeGreaterThan(0)

    send(false)
    const hidden = canvas.frames()
    vi.advanceTimersByTime(2000)
    expect(canvas.frames()).toBe(hidden)

    send(true)
    vi.advanceTimersByTime(500)
    expect(canvas.frames()).toBeGreaterThan(hidden)
  })

  it('under Reduce Motion, draws a still once a second, and none while the window is hidden', () => {
    const send = fakeBridge()
    stopShown = startWindowShown()
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), { ...options, reduced: true }))
    vi.advanceTimersByTime(3000)
    expect(canvas.frames()).toBeGreaterThanOrEqual(3)
    expect(canvas.frames()).toBeLessThanOrEqual(4)
    send(false)
    const hidden = canvas.frames()
    vi.advanceTimersByTime(3000)
    expect(canvas.frames()).toBe(hidden)
  })

  it('under Reduce Motion, holds the camera still and drops the distance boards as the ride rolls on', () => {
    inSight()
    riding('ride-still', 1000)
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), { ...options, reduced: true }))
    vi.advanceTimersByTime(1000)
    const held = lastScene().cameraM
    expect(lastScene().boards).toBeNull()
    riding('ride-still', 1100)
    vi.advanceTimersByTime(3000)
    expect(lastScene().cameraM).toBe(held)
    expect(lastScene().boards).toBeNull()
  })

  it('with motion welcome, follows the ride with the distance boards', () => {
    inSight()
    riding('ride-moving', 1000)
    act(() => liveStore.setState({ ...EMPTY_FRAME, speedKmh: 36, power: 200, power3s: 200 }, true))
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    for (let s = 1; s <= 3; s++) {
      vi.advanceTimersByTime(1000)
      riding('ride-moving', 1000 + 10 * s)
    }
    // rolling at 10 m/s, a little behind the last reading at most (a second of speed and the rounding)
    expect(lastScene().cameraM).toBeGreaterThan(1030 - 10 * 0.8 - 1.5)
    expect(lastScene().cameraM).toBeLessThan(1031)
    expect(lastScene().boards).not.toBeNull()
  })

  it('scrolls at the rider’s speed between the ride’s once-a-second distances, rather than lurching each second', () => {
    inSight()
    riding('ride-steady', 1000)
    act(() => liveStore.setState({ ...EMPTY_FRAME, speedKmh: 28.8, power: 200, power3s: 200 }, true))
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    for (let s = 1; s <= 8; s++) {
      vi.advanceTimersByTime(1000)
      if (s === 4) vi.mocked(renderFrame).mockClear()
      riding('ride-steady', 1000 + 8 * s)
    }
    // frames come at a steady pace, so steady steps between them are a steady scroll
    const at = vi.mocked(renderFrame).mock.calls.map((c) => c[1].cameraM)
    const steps = at.slice(1).map((m, i) => m - at[i]!)
    const mean = steps.reduce((a, b) => a + b, 0) / steps.length
    expect(mean * (steps.length / 4)).toBeCloseTo(8, 0)
    expect(Math.min(...steps)).toBeGreaterThan(0.85 * mean)
    expect(Math.max(...steps)).toBeLessThan(1.15 * mean)
    // and a little behind the last reading, inside the lag a reading can have (a second of speed), never ahead of it
    expect(at.at(-1)!).toBeGreaterThan(1064 - 8)
    expect(at.at(-1)!).toBeLessThan(1064 + 1)
    // eight seconds of frames through the real renderer, sixty a second
  }, 20_000)

  it('draws a SIM ride’s real grade as its road, flat under Reduce Motion, and the seed’s hills on a ride with no grade', () => {
    inSight()
    riding('ride-graded', 500)
    simGrade(6)
    const canvas = fakeCanvas()
    const { rerender } = renderHook(({ reduced }) => usePixelLoop(canvas.ref, pixelLayout(600, 1), { ...options, reduced }), { initialProps: { reduced: false } })
    vi.advanceTimersByTime(1000)
    let { road, cameraM } = lastScene()
    // up the road ahead and down behind, as a 6 % climb is, and steep enough to stand on
    expect(road!.height(cameraM + 40)).toBeGreaterThan(0)
    expect(road!.height(cameraM - 20)).toBeLessThan(0)
    expect(road!.poseGradePct(cameraM)).toBeCloseTo(6, 4)

    rerender({ reduced: true })
    vi.advanceTimersByTime(1000)
    ;({ road, cameraM } = lastScene())
    for (let d = -30; d <= 70; d += 5) expect(road!.height(cameraM + d)).toBe(0)

    // ERG: no grade, so the hills are the seed's
    rerender({ reduced: false })
    simGrade(null)
    vi.advanceTimersByTime(1000)
    ;({ road, cameraM } = lastScene())
    const world = createWorld(seedFromId('ride-graded'))
    for (let d = -30; d <= 70; d += 5) expect(road!.height(cameraM + d)).toBe(roadHeight(world, cameraM + d))
  })

  it('draws a friend’s ghost racing the ride at its gap, and only while it’s in shot', () => {
    inSight()
    // 10 m/s from the start: at 125 s it's at 1250 m, 250 m up the road from the rider's 1000 m (riding() is 8 m/s)
    armFriendGhost({ activityId: 'a1', riderName: 'Sam', rideName: 'Box Hill', samples: Array.from({ length: 2000 }, (_, t) => ({ tS: t, distM: t * 10 })) })
    bindFriendGhost('ride-ghost', 'free')
    riding('ride-ghost', 1000)
    const canvas = fakeCanvas()
    const { rerender } = renderHook(({ reduced }) => usePixelLoop(canvas.ref, pixelLayout(600, 1), { ...options, reduced }), { initialProps: { reduced: true } })
    vi.advanceTimersByTime(1000)
    // (Sir Loin comes and goes on his own)
    const kinds = () => lastScene().cast.map((c) => c.kind).filter((k) => k !== 'hog')
    expect(kinds()).toEqual(['coach', 'rider'])

    // the ghost 40 m ahead: drawn before you, ahead of you on screen
    act(() => rideStore.setState({ snapshot: { state: 'riding', distanceM: 1000, movingS: 104 } as LiveRide }))
    vi.advanceTimersByTime(1000)
    expect(kinds()).toEqual(['coach', 'ghost', 'rider'])
    const x = (k: string) => lastScene().cast.find((c) => c.kind === k)!.x
    expect(x('ghost')).toBeGreaterThan(x('rider'))

    // and smoothed between readings with motion welcome
    rerender({ reduced: false })
    vi.advanceTimersByTime(500)
    expect(kinds()).toContain('ghost')
    friendGhostStore.setState({ ghost: null })
    vi.advanceTimersByTime(100)
    expect(kinds()).not.toContain('ghost')
  })

  it.each([
    ['', NO_PACKS],
    [' with every road pack on (the crowd, the band, fireworks, sunset, the moon)', { weather: null, sunset: true, crowd: true, mariachi: true, fireworks: true, moon: true }],
  ])('never draws the racing Sir Loin while he rides in the rider’s rickshaw, and brings him straight back once it’s off%s', (_, packs) => {
    vi.mocked(roadPacksNow).mockReturnValue(packs)
    inSight()
    // a ride with no power yet: the race stands level, so he's in shot beside the rider
    riding('ride-rickshaw', 1000)
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    vi.advanceTimersByTime(500)
    const kinds = () => lastScene().cast.map((c) => c.kind)
    expect(kinds()).toContain('hog')

    rickshaw(true)
    vi.advanceTimersByTime(500)
    expect(kinds()).toContain('rider')
    expect(kinds()).not.toContain('hog')
    // (the one on screen is the one in the cab, on the rider's own sprite)
    expect(lastScene().cast.find((c) => c.kind === 'rider')!.look?.bike.frame).toBe('rickshaw')

    // (the packs drew, and none of them is him)
    expect(!!lastScene().packs?.moon).toBe(packs.moon)

    rickshaw(false)
    vi.advanceTimersByTime(500)
    expect(kinds()).toContain('hog')
  })
})
