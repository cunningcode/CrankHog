import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRIORITY } from '@core/persona'
import type { LiveRide } from '@shared/live'
import { coachTalkStore, markLine } from '../coach/talk'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { composeMoment } from './compose'
import { keepMoment } from './store'
import { BANNER_SETTLE_MS, BUBBLE_SETTLE_MS, GIVE_UP_MS, STUCK_MS, TOON_SETTLE_MS, useRideMoments } from './useRideMoments'

vi.mock('./compose', () => ({ composeMoment: vi.fn(async () => new Uint8Array([1, 2, 3])) }))
vi.mock('./store', () => ({ keepMoment: vi.fn() }))

const RIDE = rideStore.getState()
const SETTINGS = settingsStore.getState()

beforeEach(() => {
  vi.useFakeTimers()
  // every line is the one picked
  vi.spyOn(Math, 'random').mockReturnValue(0)
  vi.mocked(composeMoment).mockClear()
  vi.mocked(keepMoment).mockClear()
  coachTalkStore.setState({ line: null, speaking: false, words: 0, muted: false })
  settingsStore.setState({ ...SETTINGS, rideSnapshots: true, coach: { ...SETTINGS.coach, enabled: true } })
  // the Pixel Road, open
  document.body.innerHTML = '<section data-testid="pixel-road-panel" data-mode="open" data-snap></section>'
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  rideStore.setState(RIDE, true)
  settingsStore.setState(SETTINGS, true)
  document.body.innerHTML = ''
})

/** The moments watcher, with a ride under way (it learns of the ride from the store, as the app's does). */
const start = () => {
  renderHook(() => useRideMoments())
  act(() => rideStore.setState({ active: true, rideId: 'ride-moments', snapshot: { state: 'riding', name: 'Tuesday', movingS: 300, distanceM: 2000 } as LiveRide }))
}

/** The coach says a line; returns its id. */
const say = (text: string, personaId: string) => {
  act(() => markLine(text, personaId, PRIORITY.banter))
  return coachTalkStore.getState().line!.id
}
/** Puts an element on the page, as the ride screen would show the line. */
const show = (html: string) => document.body.insertAdjacentHTML('beforeend', html)
const flush = async () => {
  await act(async () => undefined)
}

describe('ride moments: a coach line', () => {
  it('takes a caricature coach’s line from the banner with their talking head, once they have ridden in', async () => {
    start()
    const id = say('Weeks away.', 'bibi')
    // the banner takes the line a moment later, as the ride's snapshot catches up
    act(() => vi.advanceTimersByTime(400))
    show(`<div data-testid="cue" data-snap-toon="true" data-line="${id}"></div>`)
    act(() => vi.advanceTimersByTime(200))
    expect(composeMoment).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(TOON_SETTLE_MS))
    await flush()
    expect(composeMoment).toHaveBeenCalledWith('Tuesday', 'Bibi · 5:00 in', { toonBanner: true })
    expect(keepMoment).toHaveBeenCalledWith('ride-moments', expect.objectContaining({ kind: 'coach', caption: 'Bibi · 5:00 in' }))
  })

  it('waits for a bubble coach’s line to be placed over their head before taking it', async () => {
    start()
    const id = say('Hold it.', 'drill-sergeant')
    // mounted, but not placed yet
    show(`<div data-testid="pixel-bubble" data-line="${id}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 600))
    expect(composeMoment).not.toHaveBeenCalled()
    document.querySelector<HTMLElement>('[data-testid="pixel-bubble"]')!.dataset.placed = 'true'
    act(() => vi.advanceTimersByTime(200))
    await flush()
    expect(composeMoment).toHaveBeenCalledWith('Tuesday', expect.stringMatching(/ · 5:00 in$/), { toonBanner: false })
  })

  it('lets a line go that never makes it on screen, or that the next line replaces', async () => {
    start()
    say('Weeks away.', 'bibi')
    act(() => vi.advanceTimersByTime(GIVE_UP_MS + 1000))
    const late = coachTalkStore.getState().line!.id
    show(`<div data-snap-toon="true" data-line="${late}"></div>`)
    act(() => vi.advanceTimersByTime(TOON_SETTLE_MS + 500))

    const id = say('Hold it.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-line="${id}"></div>`)
    say('And again.', 'drill-sergeant')
    document.querySelector<HTMLElement>(`[data-line="${id}"]`)!.dataset.placed = 'true'
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 500))
    await flush()
    expect(composeMoment).not.toHaveBeenCalled()
  })

  it('takes none while the pulled pork is up, or the app is rippling away into it', async () => {
    start()
    const root = document.createElement('div')
    root.id = 'root'
    document.body.append(root)
    show('<div data-testid="pulled-pork" role="dialog"></div>')
    const id = say('Weeks away.', 'bibi')
    show(`<div data-snap-toon="true" data-line="${id}"></div>`)
    act(() => vi.advanceTimersByTime(TOON_SETTLE_MS + 500))
    await flush()
    document.querySelector('[data-testid="pulled-pork"]')!.remove()
    root.style.filter = 'url(#pulled-pork-app-ripple)'
    const next = say('Hold it.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-placed="true" data-line="${next}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 500))
    await flush()
    expect(composeMoment).not.toHaveBeenCalled()
    // gone, and the next line is taken as usual
    root.style.filter = ''
    const last = say('And again.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-placed="true" data-line="${last}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 500))
    await flush()
    expect(composeMoment).toHaveBeenCalledOnce()
  })

  it('takes a bubble coach’s line from the Pixel Road filling the whole window, where the panel isn’t on the page', async () => {
    document.body.innerHTML = '<div data-testid="ride-expanded"><div data-testid="pixel-road-fill"></div></div>'
    start()
    const id = say('Hold it.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-placed="true" data-line="${id}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 200))
    await flush()
    expect(composeMoment).toHaveBeenCalledOnce()
  })

  it('takes the line from the banner with the Pixel Road folded, as on the map and in 3D', async () => {
    document.querySelector('[data-testid="pixel-road-panel"]')!.setAttribute('data-mode', 'minimized')
    start()
    const toon = say('Weeks away.', 'bibi')
    show(`<div data-snap-toon="true" data-line="${toon}"></div>`)
    act(() => vi.advanceTimersByTime(TOON_SETTLE_MS + 1000))
    await flush()
    expect(composeMoment).toHaveBeenLastCalledWith('Tuesday', 'Bibi · 5:00 in', { toonBanner: true })
  })

  it('takes a plain coach’s line from the banner on the map or in 3D, where there’s no bubble', async () => {
    document.body.innerHTML = '<section data-testid="journey-map" data-snap></section>'
    start()
    const id = say('Hold it.', 'drill-sergeant')
    show(`<div data-testid="cue" data-snap-toon="true" data-line="${id}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + BANNER_SETTLE_MS + 200))
    await flush()
    expect(composeMoment).toHaveBeenCalledWith('Tuesday', expect.stringMatching(/ · 5:00 in$/), { toonBanner: true })
  })

  it('gives up on a picture that never comes back, so the rest of the ride still gets its moments', async () => {
    start()
    // the window capture is left unanswered: this picture never finishes
    vi.mocked(composeMoment).mockReturnValueOnce(new Promise(() => undefined))
    const first = say('Hold it.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-placed="true" data-line="${first}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 200))
    await flush()
    expect(composeMoment).toHaveBeenCalledOnce()
    // still waiting on it: the next line is let go
    const second = say('Again.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-placed="true" data-line="${second}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 200))
    await flush()
    expect(composeMoment).toHaveBeenCalledOnce()
    // past STUCK_MS it's given up on, and the next line is taken
    act(() => vi.advanceTimersByTime(STUCK_MS))
    const third = say('And again.', 'drill-sergeant')
    show(`<div data-testid="pixel-bubble" data-placed="true" data-line="${third}"></div>`)
    act(() => vi.advanceTimersByTime(BUBBLE_SETTLE_MS + 200))
    await flush()
    expect(composeMoment).toHaveBeenCalledTimes(2)
    expect(keepMoment).toHaveBeenCalledOnce()
  })
})
