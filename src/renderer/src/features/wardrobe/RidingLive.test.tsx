import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_OUTFIT, resolveLook, type Look } from '@core/wardrobe'
import { RidingLive } from './RidingLive'

let reduced = false
vi.mock('../../ui/use-reduced-motion', () => ({ useReducedMotion: () => reduced }))

// the live scene, stood in for (happy-dom has no WebGL): each made is kept, to see what the picture asks of it
interface FakeView {
  look: Look
  reduceMotion: boolean
  canvas: HTMLCanvasElement
  setLook: ReturnType<typeof vi.fn>
  setPaused: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
}
const three = vi.hoisted(() => ({ cantDraw: false, tries: 0, made: [] as FakeView[], building: null as null | (() => void) }))
vi.mock('./rider-live', () => ({
  createRidingView: async (canvas: HTMLCanvasElement, look: Look, opts: { reduceMotion?: boolean }) => {
    three.tries++
    if (three.cantDraw) {
      // as the real one does: the renderer it made is let go (forceContextLoss), and the browser says so a moment later
      setTimeout(() => canvas.dispatchEvent(new Event('webglcontextlost')), 0)
      throw new Error('no WebGL here')
    }
    // still building, until the test lets it finish
    if (three.building === null && holdNext.on) await new Promise<void>((done) => (three.building = done))
    // disposing a scene forces its context lost, as the real one does
    const v: FakeView = { look, reduceMotion: opts.reduceMotion === true, canvas, setLook: vi.fn(async () => undefined), setPaused: vi.fn(), dispose: vi.fn(() => void canvas.dispatchEvent(new Event('webglcontextlost'))) }
    three.made.push(v)
    return v
  },
}))
const holdNext = vi.hoisted(() => ({ on: false }))

// on screen or not, as the test says (happy-dom never calls an IntersectionObserver back)
const watchers: { cb: IntersectionObserverCallback; el: Element | null; disconnected: boolean }[] = []
class FakeObserver {
  private readonly w: (typeof watchers)[number]
  constructor(cb: IntersectionObserverCallback) {
    this.w = { cb, el: null, disconnected: false }
    watchers.push(this.w)
  }
  observe(el: Element) {
    this.w.el = el
  }
  disconnect() {
    this.w.disconnected = true
  }
}
const seen = (on: boolean) =>
  act(() => {
    for (const w of watchers.filter((x) => !x.disconnected && x.el?.isConnected)) w.cb([{ isIntersecting: on } as IntersectionObserverEntry], w as unknown as IntersectionObserver)
  })

const plain = resolveLook(DEFAULT_OUTFIT, '#2f6fd6')
const red = resolveLook({ ...DEFAULT_OUTFIT, jersey: 'jersey.plain-red' }, '#2f6fd6')
const fallback = <div data-testid="pixel-fallback" />
const holder = () => screen.queryByTestId('wardrobe-ride-3d')

beforeEach(() => {
  reduced = false
  three.cantDraw = false
  three.tries = 0
  three.building = null
  holdNext.on = false
  three.made.length = 0
  watchers.length = 0
  vi.stubGlobal('IntersectionObserver', FakeObserver)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('RidingLive', () => {
  it('builds the scene only once it’s on screen, and lets it go when it goes', async () => {
    const { unmount } = render(<RidingLive look={plain} fallback={fallback} />)
    // hidden (a phone hides it but for the parts on the road): no WebGL context taken
    expect(three.made).toHaveLength(0)
    expect(holder()!.querySelector('canvas')).toBeNull()
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(1))
    expect(three.made[0]!.look).toBe(plain)
    expect(three.made[0]!.setPaused).toHaveBeenLastCalledWith(false)
    unmount()
    expect(three.made[0]!.dispose).toHaveBeenCalledTimes(1)
    expect(three.made[0]!.canvas.isConnected).toBe(false)
  })

  it('pauses off screen and goes on when it’s back, never building twice', async () => {
    render(<RidingLive look={plain} fallback={fallback} />)
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(1))
    seen(false)
    expect(three.made[0]!.setPaused).toHaveBeenLastCalledWith(true)
    seen(true)
    expect(three.made[0]!.setPaused).toHaveBeenLastCalledWith(false)
    expect(three.made).toHaveLength(1)
  })

  it('dresses the rider in a new look rather than building again', async () => {
    const { rerender } = render(<RidingLive look={plain} fallback={fallback} />)
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(1))
    rerender(<RidingLive look={red} fallback={fallback} />)
    expect(three.made[0]!.setLook).toHaveBeenLastCalledWith(red)
    expect(three.made).toHaveLength(1)
  })

  it('lets the scene go when the picture flips to 2D', async () => {
    function Flip() {
      const [three3d, setThree] = useState(true)
      return (
        <>
          <button onClick={() => setThree(false)}>2D</button>
          {three3d ? <RidingLive look={plain} fallback={fallback} /> : fallback}
        </>
      )
    }
    render(<Flip />)
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(1))
    act(() => screen.getByText('2D').click())
    expect(three.made[0]!.dispose).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('pixel-fallback')).toBeTruthy()
  })

  it('builds again, held still, when Reduce Motion is turned on', async () => {
    const { rerender } = render(<RidingLive look={plain} fallback={fallback} />)
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(1))
    reduced = true
    rerender(<RidingLive look={plain} fallback={fallback} />)
    // its dispose loses the context on purpose (the fake fires it, as the browser does): never the Pixel Road for that
    expect(three.made[0]!.dispose).toHaveBeenCalledTimes(1)
    expect(holder()).toBeTruthy()
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(2))
    expect(three.made[1]!.reduceMotion).toBe(true)
  })

  it('shows the Pixel Road where the device can’t draw 3D, and doesn’t try again each time the page comes back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    three.cantDraw = true
    render(<RidingLive look={plain} fallback={fallback} />)
    seen(true)
    await waitFor(() => expect(screen.getByTestId('pixel-fallback')).toBeTruthy())
    expect(holder()).toBeNull()
    // the failed build's own context loss comes after: not a lost context to try again for
    await act(() => new Promise((r) => setTimeout(r, 10)))
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(holder()).toBeNull()
    expect(three.tries).toBe(1)
  })

  it('lets a scene still building go as soon as it’s up, when the picture went first', async () => {
    holdNext.on = true
    const { unmount } = render(<RidingLive look={plain} fallback={fallback} />)
    seen(true)
    await waitFor(() => expect(three.building).not.toBeNull())
    unmount()
    await act(async () => three.building!())
    await waitFor(() => expect(three.made).toHaveLength(1))
    expect(three.made[0]!.dispose).toHaveBeenCalledTimes(1)
    expect(three.made[0]!.setPaused).not.toHaveBeenCalled()
  })

  it('shows the Pixel Road when the context is lost once it’s up, and tries 3D again when the page is back', async () => {
    render(<RidingLive look={plain} fallback={fallback} />)
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(1))
    act(() => void three.made[0]!.canvas.dispatchEvent(new Event('webglcontextlost')))
    expect(screen.getByTestId('pixel-fallback')).toBeTruthy()
    expect(three.made[0]!.dispose).toHaveBeenCalledTimes(1)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(holder()).toBeTruthy())
    seen(true)
    await waitFor(() => expect(three.made).toHaveLength(2))
  })
})
