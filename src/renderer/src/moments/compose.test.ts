import { afterEach, describe, expect, it, vi } from 'vitest'
import { overlayRects, paintOver, snapSelector, visibleSections } from './compose'

// What a ride moment is cut from: the ride screen's marked sections, or the full window's own while it's up.

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const picked = (toon = false) => [...document.querySelectorAll<HTMLElement>(snapSelector(toon))].map((el) => el.dataset.name)

/** The full window as ExpandedRide lays it out: the picture and the bar first, then the layer over them with the banner. */
const FULL_WINDOW =
  '<section data-snap data-name="panel"></section><section data-snap data-name="tiles"></section>' +
  '<div data-testid="ride-expanded">' +
  '<div><div data-snap data-name="scene" data-box="0 199 1100 285"></div></div>' +
  '<div><div data-snap data-name="cockpit" data-box="166 496 768 190"></div></div>' +
  '<div><div data-snap-toon data-name="toon" data-box="12 109 636 90"></div></div>' +
  '</div>'

/** Lays out what jsdom can't: each element's box from its data-box, "left top width height", CSS px. */
function boxes() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [x = 0, y = 0, w = 0, h = 0] = (this.dataset.box ?? '0 0 0 0').split(' ').map(Number)
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => undefined } as DOMRect
  })
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1100)
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(700)
}

describe('a ride moment’s sections', () => {
  it('are the ride screen’s, with a caricature coach’s banner when asked', () => {
    document.body.innerHTML = '<section data-snap data-name="road"></section><div data-snap-toon data-name="toon"></div><section data-snap data-name="tiles"></section>'
    expect(picked()).toEqual(['road', 'tiles'])
    expect(picked(true)).toEqual(['road', 'toon', 'tiles'])
  })

  it('are only the full window’s own while it’s up, never the ride screen’s under it', () => {
    document.body.innerHTML = FULL_WINDOW
    expect(picked()).toEqual(['scene', 'cockpit'])
    expect(picked(true)).toEqual(['scene', 'cockpit', 'toon'])
  })

  it('go in the order they’re seen: the full window’s banner over the picture, though it comes last in the page', () => {
    document.body.innerHTML = FULL_WINDOW
    boxes()
    expect(visibleSections(snapSelector(true)).map((s) => s.rect.top)).toEqual([109, 199, 496])
  })

  it('paint over controls with things beside them rather than cut them off, keeping the journey line by them', () => {
    document.body.innerHTML =
      '<div data-snap data-box="166 496 768 190">' +
      '<div data-snap-hide="cover" data-box="176 652 160 28"></div><div data-name="journey" data-box="560 656 364 20"></div>' +
      '</div>' +
      '<div data-snap data-box="166 20 768 300"><div data-snap-hide data-box="176 290 160 28"></div></div>'
    boxes()
    const [top, cockpit] = visibleSections(snapSelector())
    // the cockpit keeps its whole height, the buttons painted over in the colour beside them
    expect(cockpit!.height).toBe(190)
    expect(cockpit!.cover).toEqual([{ x: 10, y: 156, w: 160, h: 28, beside: true }])
    // plain controls along a card's bottom edge are still cut off
    expect(top!.height).toBe(270)
    expect(top!.cover).toEqual([])
  })

  it('paint the cockpit’s buttons out all the way down, into the bottom strip put back from the picture', () => {
    // the full window's cockpit: its buttons end 6 px over its foot, inside the 16 px strip that closes a section
    document.body.innerHTML =
      '<div data-snap data-box="166 496 768 190"><div data-snap-hide="cover" data-box="176 652 160 32"></div></div>' +
      '<div data-snap data-box="166 20 768 300"><div data-snap-hide data-box="176 120 160 28"></div><div data-snap-hide data-box="176 290 160 28"></div></div>'
    boxes()
    const [card, cockpit] = visibleSections(snapSelector())
    expect(paintOver(cockpit!)).toEqual([{ x: 10, y: 156, w: 160, h: 32, beside: true }])
    // a card cut at its bottom controls: the one above the cut painted, and of the one cut off, what's in the strip
    expect(card!.height).toBe(270)
    expect(paintOver(card!)).toEqual([
      { x: 10, y: 100, w: 160, h: 28, beside: false },
      { x: 10, y: 270, w: 160, h: 14, beside: true },
    ])
  })

  it('paint out what the strip put back under a cut still carries of the controls cut off', () => {
    // a workout with no journey: the cockpit's buttons, cut off, end 2 px over its foot, inside its last 16 px
    document.body.innerHTML = '<div data-snap data-box="166 496 768 190"><div data-snap-hide="trim" data-box="176 652 160 32"></div></div>'
    boxes()
    const [cockpit] = visibleSections(snapSelector())
    expect(cockpit!.height).toBe(156)
    // the strip is the card's last 16 px (174 to 190), drawn from the cut: the buttons' 174 to 188 in it, from 156 down
    expect(paintOver(cockpit!)).toEqual([{ x: 10, y: 156, w: 160, h: 14, beside: true }])
  })

  it('are none in a full window that marks none, the map’s and 3D’s', () => {
    document.body.innerHTML = '<section data-snap data-name="panel"></section><div data-testid="ride-expanded"><div data-testid="tiles"></div></div>'
    expect(picked()).toEqual([])
  })
})

describe('a ride moment without the road packs', () => {
  it('leaves alone whatever is drawn over the road: boxes, words, pictures, but not see-through wrappers', () => {
    document.body.innerHTML =
      '<section data-snap data-box="0 0 800 300">' +
      '<div data-box="0 0 800 300"><canvas data-testid="pixel-road" data-box="0 0 800 300"></canvas></div>' +
      // a transparent layer over the whole picture, holding a box of numbers, a label of words and a watcher's cloud
      '<div data-name="layer" data-box="0 0 800 300">' +
      '<div data-name="hud" style="background-color: rgb(24, 39, 64)" data-box="10 10 120 46"></div>' +
      '<span data-name="label" data-box="600 270 80 16">Meadow</span>' +
      '<img data-name="cloud" data-box="300 20 60 40">' +
      '<div data-name="clear" style="background-color: rgba(0, 0, 0, 0)" data-box="0 0 400 150"></div>' +
      '</div></section>'
    boxes()
    const canvas = document.querySelector('canvas')!
    const found = overlayRects(document.querySelector('section')!, canvas).map((r) => `${r.left} ${r.top}`)
    expect(found.sort()).toEqual(['10 10', '300 20', '600 270'])
  })
})
