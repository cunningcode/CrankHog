import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useContext, useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PULLED_PORK_TESTID } from '../../brand/hog/pulled-pork-on-page'
import { castTopCss, LANE, pixelFillLayout, ROAD_BASE } from '@core/pixel-road'
import { ROAD_HEIGHT_MAX } from '@core/pixel-road/road'
import { rideStore } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { BubbleFloor, FRONT_Z } from '../pixel-road/use-bubble-place'
import { ExpandedRide } from './ExpandedRide'
import type { PanelView } from './ride-views'

// The full-window view: its parts are stood in for, so this is about where they go and what it measures.
let floorSeen: { current: number } | null = null
let bubbleSeen: boolean | null = null
let fillRenders = 0
/** The banner's slot when the road's own passive effects first ran: after every layout effect of that commit. */
let slotAtFirstEffect: string | null = null
let cueShows = false
vi.mock('../pixel-road/PixelRoad', () => ({
  PixelRoadFill: ({ bubble = true }: { bubble?: boolean }) => {
    floorSeen = useContext(BubbleFloor)
    bubbleSeen = bubble
    fillRenders += 1
    useEffect(() => {
      if (slotAtFirstEffect === null) slotAtFirstEffect = document.querySelector<HTMLElement>('[data-band="banner"]')?.dataset.slot ?? 'none'
    }, [])
    return <div data-testid="road-fill" />
  },
}))
vi.mock('../journeys/TileMap', () => ({ TileMap: () => <div data-testid="tiles" /> }))
vi.mock('./ExpandedHud', () => ({
  glass: '',
  Cockpit: () => <div data-testid="cockpit" />,
  IntervalCard: ({ compact }: { compact?: boolean }) => <div data-testid="interval" data-compact={compact || undefined} />,
  IntervalChip: () => <div data-testid="banner-interval" />,
  RoadAhead: () => <div data-testid="road-ahead" />,
}))
vi.mock('./RideButtons', () => ({ RideButtons: () => <div data-testid="ride-buttons" /> }))
vi.mock('./CueBanner', () => ({
  CueBanner: ({ solid, coachLines, compact, holdLines, aside }: { solid?: boolean; coachLines?: boolean; compact?: boolean; holdLines?: boolean; aside?: ReactNode }) =>
    cueShows ? (
      <div data-testid="cue" data-solid={solid || undefined} data-coach-lines={coachLines || undefined} data-compact={compact || undefined} data-hold={holdLines || undefined}>
        {aside}
      </div>
    ) : null,
}))

const INITIAL = rideStore.getState()
const SETTINGS = settingsStore.getState()
/** Every ResizeObserver's callback, to tell them all something changed, as the browser would. */
let observers: { tell: () => void; els: Element[] }[] = []
/** A ResizeObserver that says nothing as it starts watching: only a first measurement of the code's own lays anything out. */
let quiet = false
const tellAll = () => act(() => observers.forEach((o) => o.tell()))

/**
 * Where things sit, as the browser lays them out. Sizes measured in the web build in Chrome, on a workout across a
 * journey: inside the window's 12 px edge, the title and the ride's time (74 px, or 31 compact, on one line), the interval (85, or COMPACT without its last line) and
 * the controls (82) along the top, the road ahead under the controls (8 px down, 95 tall), and the cue banner (50, or
 * 74 on two lines) wherever the markup puts it. The picture is the window over the bar: 1100 × 484 in a 1100 × 700
 * window (@2) by default.
 */
const EDGE = 12
const SIZE = { title: 74, titleCompact: 31, interval: 85, compact: 60, controls: 82, roadAhead: 95 }
/** The bar under the picture in that window. */
const BAR_H = 216
let scene = { w: 1100, h: 700 - BAR_H, dpr: 2 }
let cueH = 50

/**
 * The grid's rows, as CSS grid sizes them (checked in the browser): the first holds the title and the interval, and the
 * right column (the controls and the road ahead) too, unless it spans both rows (`sm:row-span-2`). Spanning them, what
 * it needs past the rows' own content is shared between the two, unless the second is `1fr`
 * (`sm:grid-rows-[auto_1fr]`), which takes it all. A banner in the second row starts under the first (a 12 px gap);
 * one after the grid, under all of it (8 px).
 */
function bannerTop(el: HTMLElement): number {
  const on = (id: string) => document.querySelector(`[data-testid="${id}"]`) !== null
  const own = Math.max(titleH(), intervalH())
  const right = SIZE.controls + (on('road-ahead') ? 8 + SIZE.roadAhead : 0)
  const grid = el.parentElement!
  if (!grid.classList.contains('grid')) return EDGE + Math.max(own, right) + 8
  const column = [...grid.children].find((c) => c.querySelector('[data-testid="ride-collapse"]'))!
  const spans = column.classList.contains('sm:row-span-2')
  const fr = grid.classList.contains('sm:grid-rows-[auto_1fr]')
  const first = !spans ? Math.max(own, right) : fr ? own : own + Math.max(0, right - (own + 12 + cueH)) / 2
  if (!wide()) {
    // upright: its own row under the interval's (gap-2), or over the interval, where useSky says so
    if (el.dataset.slot === 'top' && el.classList.contains('data-[slot=top]:row-start-2') && el.classList.contains('col-start-1')) return intervalTop()
    return intervalTop() + intervalH() + 8
  }
  // over the first row, where useSky says so
  if (el.dataset.slot === 'top' && el.classList.contains('sm:data-[slot=top]:row-start-1')) return EDGE
  return el.classList.contains('sm:row-start-2') ? EDGE + first + 12 : EDGE + Math.max(own, right) + 12
}

/** A window from `sm` up lays the first rows out across; narrower, the interval gets a row of its own. */
const wide = () => window.innerWidth >= 640

/** The interval's row: the first, across; upright, under the title's and the controls' (gap-2). */
const intervalTop = () => (wide() ? EDGE : EDGE + Math.max(titleH(), SIZE.controls) + 8)

/** The title's height: three lines, or one when compact. */
const titleH = () => (screen.getByTestId('expanded-elapsed').classList.contains('sm:text-3xl') ? SIZE.title : SIZE.titleCompact)

/** The interval card's height: none without one, shorter without its last line. */
function intervalH(): number {
  const card = document.querySelector<HTMLElement>('[data-testid="interval"]')
  return !card ? 0 : card.dataset.compact ? SIZE.compact : SIZE.interval
}

function boxOf(el: HTMLElement): { top: number; h: number } {
  if (!el.isConnected) return { top: 0, h: 0 }
  const has = (id: string) => el.querySelector(`[data-testid="${id}"]`) !== null
  if (el.dataset.testid === 'road-ahead-slot') return { top: EDGE + SIZE.controls + 8, h: has('road-ahead') ? SIZE.roadAhead : 0 }
  switch (el.dataset.band) {
    case 'title':
      return { top: EDGE, h: titleH() }
    case 'interval':
      return { top: intervalTop(), h: intervalH() }
    case 'controls':
      return { top: EDGE, h: SIZE.controls }
    case 'banner':
      return has('cue') ? { top: bannerTop(el), h: cueH } : { top: 0, h: 0 }
    default:
      return { top: 0, h: 0 }
  }
}

/** The picture's box: the element the Pixel Road fills. */
const isScene = (el: HTMLElement) => el.querySelector(':scope > [data-testid="road-fill"]') !== null

/** The banner's bottom and the highest the riders reach, in the picture as it is. */
function bannerAndRiders(): { bottom: number; riders: number } {
  const banner = screen.getByTestId('cue').parentElement!
  return { bottom: boxOf(banner).top + boxOf(banner).h, riders: castTopCss(pixelFillLayout(scene.w, scene.h, scene.dpr)) }
}

beforeEach(() => {
  floorSeen = null
  bubbleSeen = null
  slotAtFirstEffect = null
  quiet = false
  cueShows = false
  scene = { w: 1100, h: 700 - BAR_H, dpr: 2 }
  cueH = 50
  observers = []
  settingsStore.setState(SETTINGS)
  rideStore.setState({
    ...INITIAL,
    journeyCourse: { id: 'c', name: 'Course' } as never,
    plan: { journey: { progressM: 0, lengthM: 1000 } } as never,
    workout: { plan: { name: 'Endurance with Surges' } } as never,
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private rec: { tell: () => void; els: Element[] }
      constructor(cb: ResizeObserverCallback) {
        this.rec = { tell: () => this.rec.els.forEach((el) => cb([{ target: el } as ResizeObserverEntry], this as unknown as ResizeObserver)), els: [] }
        observers.push(this.rec)
      }
      observe(el: Element) {
        this.rec.els.push(el)
        if (!quiet) this.rec.tell()
      }
      disconnect() {
        this.rec.els = []
      }
      unobserve() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return boxOf(this).h
  })
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return boxOf(this).top
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return isScene(this) ? scene.w : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScene(this) ? scene.h : 0
  })
  vi.stubGlobal('devicePixelRatio', scene.dpr)
  const root = document.createElement('div')
  root.id = 'root'
  document.body.append(root)
})
afterEach(() => {
  cleanup()
  document.getElementById('root')?.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const open = (onClose = vi.fn(), views: PanelView[] = ['road']) => {
  render(<ExpandedRide view="road" views={views} onView={vi.fn()} onClose={onClose} />)
  return onClose
}

/** The full window as RideViews keeps it: open, switching views as its own switcher says. */
function Switching({ from }: { from: PanelView }) {
  const [view, setView] = useState<PanelView>(from)
  return <ExpandedRide view={view} views={['3d', 'map', 'road']} onView={setView} onClose={() => undefined} />
}
const pick = (name: string) => fireEvent.click(screen.getAllByRole('radio').find((r) => r.textContent === name)!)

describe('the Pixel Road in the whole window', () => {
  it('fills the window above a bar of its own for the cockpit, so nothing covers the riders', () => {
    open()
    const view = screen.getByTestId('ride-expanded')
    expect(view.dataset.view).toBe('road')
    const bar = screen.getByTestId('expanded-bar')
    expect(within(bar).getByTestId('cockpit')).toBeTruthy()
    // the scene and the bar are the window's two rows: the scene isn't under the bar
    expect(screen.getByTestId('road-fill').parentElement!.nextElementSibling).toBe(bar)
  })

  it('keeps the coach’s bubble under the controls, and under the cue banner while it shows, but not the road ahead', () => {
    const { rerender } = render(<ExpandedRide view="road" views={['road']} onView={vi.fn()} onClose={vi.fn()} />)
    // the interval card reaches lowest
    expect(floorSeen!.current).toBe(97)
    // a cue comes: the banner grows, and the browser says so
    cueShows = true
    rerender(<ExpandedRide view="road" views={['road']} onView={vi.fn()} onClose={vi.fn()} />)
    tellAll()
    expect(screen.getAllByTestId('ride-expanded')).toHaveLength(1)
    expect(floorSeen!.current).toBe(97 + 12 + 50)
    // and goes
    cueShows = false
    rerender(<ExpandedRide view="road" views={['road']} onView={vi.fn()} onClose={vi.fn()} />)
    tellAll()
    expect(floorSeen!.current).toBe(97)
  })

  it('puts the cue banner up in the sky under the title and the interval, on a solid box, not in the bar', () => {
    cueShows = true
    open()
    expect(within(screen.getByTestId('expanded-bar')).queryByTestId('cue')).toBeNull()
    expect(screen.getByTestId('cue').dataset.solid).toBe('true')
    // the coach's lines go in their bubble, not here
    expect(screen.getByTestId('cue').dataset.coachLines).toBeUndefined()
    expect(bubbleSeen).toBe(true)
  })

  it('keeps a two-line banner (a long cue, in the banner narrower beside the road ahead) under the first row too', () => {
    cueShows = true
    cueH = 74
    open()
    tellAll()
    expect(floorSeen!.current).toBe(97 + 12 + 74)
  })

  it('on a phone held sideways, on a workout: no bubble, the coach’s lines in the banner, over the title and the interval, clear of the riders and the bar', () => {
    // 844 × 390 (@3): a picture 186 px tall, the riders reaching up to where the interval card ends
    scene = { w: 844, h: 186, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    cueShows = true
    open()
    tellAll()
    expect(bubbleSeen).toBe(false)
    const cue = screen.getByTestId('cue')
    expect(cue.dataset.coachLines).toBe('true')
    expect(screen.getByTestId('interval').dataset.compact).toBe('true')
    expect(cue.dataset.compact).toBe('true')
    expect(cue.parentElement!.dataset.slot).toBe('top')
    expect(within(screen.getByTestId('expanded-bar')).queryByTestId('cue')).toBeNull()
    const { bottom, riders } = bannerAndRiders()
    expect(bottom).toBeLessThanOrEqual(riders)
    // it takes the first row: the interval card hidden under it while it shows, the title kept in its place, not pushed down
    const interval = screen.getByTestId('interval').parentElement!
    expect(interval.dataset.under).toBe('banner')
    expect(interval.className).toContain('data-[under=banner]:invisible')
    expect(screen.getByTestId('expanded-title').parentElement!.className).toMatch(/\bcol-start-1 row-start-1\b/)
    // and the title with it, whose foot would show under a one-line banner
    const title = screen.getByTestId('expanded-title').parentElement!
    expect(title.dataset.under).toBe('banner')
    expect(title.className).toContain('data-[under=banner]:invisible')
    // and gives it back when it goes
    cueShows = false
    act(() => rideStore.setState({ plan: { journey: { progressM: 10, lengthM: 1000 } } as never }))
    tellAll()
    expect(interval.dataset.under).toBeUndefined()
    expect(title.dataset.under).toBeUndefined()
  })

  it('on a phone held sideways on a journey alone, keeps the banner in the sky under the title, one line or two, clear of the riders', () => {
    // no workout: no interval card, a shorter bar, a 228 px picture
    rideStore.setState({ workout: null })
    scene = { w: 844, h: 228, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    cueShows = true
    open()
    tellAll()
    expect(bubbleSeen).toBe(false)
    expect(screen.getByTestId('cue').dataset.coachLines).toBe('true')
    expect(screen.getByTestId('cue').parentElement!.dataset.slot).toBe('sky')
    expect(bannerAndRiders().bottom).toBeLessThanOrEqual(bannerAndRiders().riders)
    // a long line, on two: over the title instead, still clear of them
    cleanup()
    cueH = 74
    open()
    tellAll()
    expect(screen.getByTestId('cue').parentElement!.dataset.slot).toBe('top')
    expect(bannerAndRiders().bottom).toBeLessThanOrEqual(bannerAndRiders().riders)
  })

  it('works it out from the picture, not a size: a short, wide browser window at 1× has no room for the bubble either', () => {
    // 1280 × 516 (@1): a 300 px picture, drawn at 2 CSS px per art pixel, its sky mostly over the top
    scene = { w: 1280, h: 300, dpr: 1 }
    vi.stubGlobal('devicePixelRatio', 1)
    cueShows = true
    open()
    tellAll()
    expect(bubbleSeen).toBe(false)
    // by the room, not the scale (2 CSS px per art px here): none under the interval card for a banner at full size
    expect(screen.getByTestId('interval').dataset.compact).toBe('true')
    expect(screen.getByTestId('cue').parentElement!.dataset.slot).toBe('top')
    expect(bannerAndRiders().bottom).toBeLessThanOrEqual(bannerAndRiders().riders)
    // made bigger: the bubble back, the banner back under the interval
    scene = { w: 1280, h: 600, dpr: 1 }
    tellAll()
    tellAll()
    expect(bubbleSeen).toBe(true)
    expect(screen.getByTestId('cue').dataset.coachLines).toBeUndefined()
    expect(screen.getByTestId('cue').parentElement!.dataset.slot).toBe('sky')
    expect(screen.getByTestId('interval').dataset.compact).toBeUndefined()
  })

  it('lays the sky out in the commit the window first shows in, before it’s painted: by its own first measurement', () => {
    // nothing from the ResizeObserver as it starts watching; the road's own effects run after every layout effect
    quiet = true
    scene = { w: 844, h: 177, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    open()
    expect(slotAtFirstEffect).toBe('top')
  })

  it('stacks the banner over the glass under it, and the bubble’s front over the banner', () => {
    cueShows = true
    open()
    const banner = screen.getByTestId('cue').parentElement!
    expect(banner.className).toMatch(/\brelative z-10\b/)
    expect(FRONT_Z).toBeGreaterThan(10)
  })

  it('over the interval card, carries what can’t wait of it, and nothing of it under the first rows', () => {
    scene = { w: 844, h: 177, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    cueShows = true
    open()
    tellAll()
    const chip = within(screen.getByTestId('cue')).getByTestId('banner-interval')
    // shown by the banner's slot, by CSS: hidden, but for over the first rows
    expect(chip.parentElement!.className).toBe('hidden group-data-[slot=top]/banner:flex')
    expect(screen.getByTestId('cue').parentElement!.className).toContain('group/banner')
  })

  it('holds the coach’s lines through an interval’s last 15 s and a test effort, where they go in the banner over it', () => {
    scene = { w: 844, h: 177, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    cueShows = true
    rideStore.setState({ plan: { journey: { progressM: 0, lengthM: 1000 }, segmentRemainingS: 40 } as never })
    open()
    tellAll()
    expect(screen.getByTestId('cue').dataset.hold).toBeUndefined()
    act(() => rideStore.setState({ plan: { journey: { progressM: 0, lengthM: 1000 }, segmentRemainingS: 15 } as never }))
    expect(screen.getByTestId('cue').dataset.hold).toBe('true')
    // with room for the bubble (a laptop's window), its lines never come here, so none are held
    cleanup()
    scene = { w: 1100, h: 484, dpr: 2 }
    vi.stubGlobal('devicePixelRatio', 2)
    open()
    tellAll()
    expect(screen.getByTestId('cue').dataset.hold).toBeUndefined()
  })

  it('on a phone held upright with little room, puts the banner over the interval card only, never the controls, clear of the riders', () => {
    // an iPhone SE upright (375 × 667 @2), on a workout: a 296 px picture under a taller bar
    vi.stubGlobal('innerWidth', 375)
    scene = { w: 375, h: 296, dpr: 2 }
    vi.stubGlobal('devicePixelRatio', 2)
    cueShows = true
    open()
    tellAll()
    const banner = screen.getByTestId('cue').parentElement!
    expect(banner.dataset.slot).toBe('top')
    expect(banner.className).toMatch(/\bcol-span-2 col-start-1\b/)
    expect(screen.getByTestId('interval').parentElement!.className).toMatch(/\bcol-span-2 col-start-1 row-start-2\b/)
    expect(boxOf(banner).top).toBe(EDGE + SIZE.controls + 8)
    // the title is on the controls' row, so it stays
    expect(screen.getByTestId('expanded-title').parentElement!.dataset.under).toBeUndefined()
    expect(bannerAndRiders().bottom).toBeLessThanOrEqual(bannerAndRiders().riders)
  })

  it('goes compact by the room, not the scale: an iPhone upright, at 1⅓ CSS px per art px, has room to spare', () => {
    vi.stubGlobal('innerWidth', 390)
    scene = { w: 390, h: 452, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    cueShows = true
    open()
    tellAll()
    expect(screen.getByTestId('interval').dataset.compact).toBeUndefined()
    expect(screen.getByTestId('cue').dataset.compact).toBeUndefined()
    expect(screen.getByTestId('cue').parentElement!.dataset.slot).toBe('sky')
    expect(bubbleSeen).toBe(true)
  })

  it('draws nothing again for a resize that changes none of that', () => {
    open()
    tellAll()
    const before = fillRenders
    scene = { w: 1100, h: 470, dpr: 2 }
    tellAll()
    expect(fillRenders).toBe(before)
  })

  it('keeps the banner beside the road ahead, not under it, so a cue and a coach line together leave the coach in sight', () => {
    // an interval change on a journey: a workout cue and a coach line at once
    cueShows = true
    open()
    tellAll()
    // the picture in that 1100 × 700 window, and where the tallest coach's head is on the highest road drawn (42 art
    // px over the wheels, and a pixel's bob standing)
    const fill = pixelFillLayout(1100, 700 - BAR_H, 2)
    const coachTop = fill.offsetY + (ROAD_BASE - ROAD_HEIGHT_MAX + LANE.coach - 43) * fill.cssPerArt
    // a two-line bubble (51 px) kept under the banner, its tail and all, ends above the coach's head
    const bubbleBottom = floorSeen!.current + 6 + 51 + 10
    expect(bubbleBottom).toBeLessThanOrEqual(coachTop)
  })

  it('takes a ride moment of the road below everything over it, and of the cockpit, never of the ride screen under it', () => {
    open()
    const view = screen.getByTestId('ride-expanded')
    const sections = [...view.querySelectorAll('[data-snap]')]
    expect(sections.map((s) => (s as HTMLElement).dataset.testid ?? 'cockpit')).toEqual(['expanded-snap', 'cockpit'])
    // under the road ahead too, not just the controls
    expect(screen.getByTestId('expanded-snap').style.top).toBe('197px')
    expect(within(sections[1] as HTMLElement).getByTestId('cockpit')).toBeTruthy()
  })

  it('goes in the app’s root, so the pulled pork’s ripple takes it too', () => {
    open()
    expect(document.getElementById('root')!.contains(screen.getByTestId('ride-expanded'))).toBe(true)
  })

  it('switches to the other views that can open to the whole window, and has no switcher with only itself', () => {
    open(vi.fn(), ['3d', 'map', 'road'])
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['3D', 'Map', 'Pixel road'])
    cleanup()
    open()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('goes back to the ride screen with Esc, F or the button', () => {
    const onClose = open()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'f' })
    fireEvent.click(screen.getByTestId('ride-collapse'))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('leaves Esc to the pulled pork while it’s up, so closing it doesn’t close the whole window', () => {
    const onClose = open()
    const pork = document.createElement('div')
    pork.dataset.testid = PULLED_PORK_TESTID
    act(() => document.body.append(pork))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    pork.remove()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('takes focus as it opens and gives it back to the expand button as it closes', () => {
    function Panel({ expanded }: { expanded: boolean }) {
      return expanded ? <ExpandedRide view="road" views={['road']} onView={vi.fn()} onClose={vi.fn()} /> : <button data-testid="ride-expand">Expand</button>
    }
    const { rerender } = render(<Panel expanded />)
    expect(document.activeElement).toBe(screen.getByTestId('ride-expanded'))
    rerender(<Panel expanded={false} />)
    expect(document.activeElement).toBe(screen.getByTestId('ride-expand'))
  })

  it('takes focus when it first shows, even after an empty first render (the map, before the journey’s first tick)', () => {
    rideStore.setState({ plan: null })
    render(<ExpandedRide view="map" views={['3d', 'map', 'road']} onView={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByTestId('ride-expanded')).toBeNull()
    act(() => rideStore.setState({ plan: { journey: { progressM: 0, lengthM: 1000 } } as never }))
    expect(document.activeElement).toBe(screen.getByTestId('ride-expanded'))
  })

  it('measures the road ahead again when it’s turned on or off with the window up', () => {
    settingsStore.setState({ hud: { ...SETTINGS.hud, cockpit: { ...SETTINGS.hud.cockpit, roadAhead: false } } })
    open()
    expect(screen.getByTestId('expanded-snap').style.top).toBe('97px')
    // turned on (on another device, say): the picture for a moment starts under it
    act(() => settingsStore.setState({ hud: SETTINGS.hud }))
    tellAll()
    expect(screen.getByTestId('expanded-snap').style.top).toBe('197px')
  })
})

describe('the title and the ride’s time', () => {
  it('start to the right of the Mac window’s buttons, as does a banner over them', () => {
    open()
    expect(screen.getByTestId('expanded-title').parentElement!.className).toContain('pl-[4.5rem]')
    expect(document.querySelector('[data-band="banner"]')!.className).toContain('data-[slot=top]:pl-[4.5rem]')
  })

  it('shows how long the ride has gone on by itself, as large as the interval’s time left, with what’s left beside it', () => {
    rideStore.setState({ snapshot: { state: 'riding', elapsedS: 3725, name: 'Threshold' } as never, plan: { journey: { progressM: 0, lengthM: 1000 }, remainingS: 600 } as never })
    open()
    const elapsed = screen.getByTestId('expanded-elapsed')
    expect(elapsed.textContent).toBe('1:02:05')
    expect(elapsed.className).toMatch(/\bsm:text-3xl\b/)
    expect(screen.getByTestId('expanded-title').textContent).toMatch(/^Threshold1:02:0510:00 to goFinish Est\. finish \d{1,2}:\d\d/)
  })

  it('says over the picture that pedaling resumes a paused ride, inside it, and not while it rides', () => {
    rideStore.setState({ active: true, snapshot: { state: 'riding', elapsedS: 60, name: 'Threshold' } as never })
    open()
    expect(screen.queryByTestId('paused-sign')).toBeNull()
    act(() => rideStore.setState({ snapshot: { state: 'paused', elapsedS: 61, name: 'Threshold' } as never }))
    const sign = screen.getByTestId('paused-sign')
    expect(sign.textContent).toBe('PausedStart pedaling to resume')
    expect(parseFloat(sign.style.top)).toBeGreaterThan(0)
    expect(parseFloat(sign.style.top)).toBeLessThan(scene.h)
  })

  it('settles where only its full height has no room (no interval card): smaller, and no flipping back', () => {
    rideStore.setState({ workout: null })
    // the shortest picture, by one px, whose sky takes the full title and a one-line banner
    const h = (() => {
      for (let y = 200; y < 700; y++) if (castTopCss(pixelFillLayout(844, y, 3)) >= EDGE + SIZE.title + 12 + 56) return y
      throw new Error('no such picture')
    })()
    scene = { w: 844, h: h - 1, dpr: 3 }
    vi.stubGlobal('devicePixelRatio', 3)
    cueShows = true
    open()
    for (let i = 0; i < 4; i++) {
      tellAll()
      expect(screen.getByTestId('cue').dataset.compact).toBe('true')
    }
    scene = { w: 844, h, dpr: 3 }
    tellAll()
    expect(screen.getByTestId('cue').dataset.compact).toBeUndefined()
  })
})

describe('switching views inside the whole window', () => {
  it('shows the Pixel Road after switching to it from 3D, with the same window and its bubble floor', async () => {
    render(<Switching from="3d" />)
    await screen.findByTestId('tiles')
    const before = screen.getByTestId('ride-expanded')
    pick('Pixel road')
    tellAll()
    expect(screen.getByTestId('ride-expanded')).toBe(before)
    expect(screen.getByTestId('road-fill')).toBeTruthy()
    expect(floorSeen!.current).toBe(97)
    expect(screen.getByTestId('expanded-snap').style.top).toBe('197px')
  })

  it('still slides the road ahead up by the controls’ height when they fade, after switching from the Pixel Road to the map', async () => {
    vi.useFakeTimers()
    render(<Switching from="road" />)
    pick('Map')
    tellAll()
    await act(async () => vi.advanceTimersByTime(3_100))
    expect(screen.getByTestId('road-ahead-slot').style.transform).toBe('translateY(-90px)')
  })
})

describe('the map in the whole window', () => {
  it('still shows nothing without a journey to show', () => {
    rideStore.setState({ journeyCourse: null, plan: null })
    render(<ExpandedRide view="3d" views={['3d', 'map', 'road']} onView={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByTestId('ride-expanded')).toBeNull()
  })

  it('marks its picture for ride moments, the cockpit over it in it, rather than the ride screen under it', async () => {
    render(<ExpandedRide view="3d" views={['3d', 'map', 'road']} onView={vi.fn()} onClose={vi.fn()} />)
    await screen.findByTestId('tiles')
    expect([...screen.getByTestId('ride-expanded').querySelectorAll('[data-snap]')].map((el) => el.getAttribute('data-testid'))).toEqual(['expanded-snap'])
    expect(document.getElementById('root')!.contains(screen.getByTestId('ride-expanded'))).toBe(true)
  })
})
