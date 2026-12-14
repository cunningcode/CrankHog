import { describe, expect, it } from 'vitest'
import { focusZoom } from '@core/avatar/figure'
import { heldIn, HOME, MAX_ZOOM, pinched, viewTransform, zoomed } from './view-transform'

/** The same transform, near enough (0 and -0 alike). */
const same = (a: { scale: number; x: number; y: number }, b: { scale: number; x: number; y: number }) => {
  expect(a.scale).toBeCloseTo(b.scale)
  expect(a.x).toBeCloseTo(b.x)
  expect(a.y).toBeCloseTo(b.y)
}

describe('looking around the 2D avatar', () => {
  it("is the part's own close-up until the rider moves it", () => {
    for (const f of ['all', 'head', 'torso', 'back', 'bike'] as const) same(viewTransform(focusZoom(f), HOME), focusZoom(f))
  })

  it('never moves the whole picture off its box', () => {
    same(viewTransform(focusZoom('all'), { k: 1, x: 0.4, y: -0.3 }), { scale: 1, x: 0, y: 0 })
    const near = viewTransform(focusZoom('all'), { k: 3, x: 5, y: -5 })
    expect(near.scale).toBe(3)
    expect(near.x).toBe(1)
    expect(near.y).toBe(-1)
  })

  it('closes in on the part, from the whole picture out to MAX_ZOOM in', () => {
    const head = focusZoom('head')
    const k = pinched(HOME, -400, head.scale).k
    expect(viewTransform(head, { ...HOME, k }).scale).toBe(MAX_ZOOM)
    expect(viewTransform(head, { ...HOME, k: pinched(HOME, 400, head.scale).k }).scale).toBe(1)
    // nearer on the head stays on the head: the offset grows with the scale
    const z = viewTransform(head, { ...HOME, k: 1.5 })
    expect(z.y).toBeCloseTo(head.y * 1.5)
  })

  it('holds a drag at the edge, so dragging back moves at once', () => {
    const all = focusZoom('all')
    // three times nearer, dragged far past the right edge: held at it
    const held = heldIn(all, { k: 3, x: 5, y: -5 })
    expect(held).toEqual({ k: 3, x: 1, y: -1 })
    // a drag back of a tenth moves the picture a tenth
    expect(viewTransform(all, { ...held, x: held.x - 0.1 }).x).toBeCloseTo(0.9)
    // on the part's close-up, the edge is the part's offset away
    const head = focusZoom('head')
    const h = heldIn(head, { k: 1, x: 0, y: 9 })
    expect(viewTransform(head, h).y).toBeCloseTo((head.scale - 1) / 2)
    expect(viewTransform(head, { ...h, y: h.y - 0.1 }).y).toBeCloseTo((head.scale - 1) / 2 - 0.1)
  })

  it('takes a two-finger pinch as a scale, held to the same limits', () => {
    const head = focusZoom('head')
    expect(zoomed(HOME, 100, head.scale).k).toBeCloseTo(MAX_ZOOM / head.scale)
    expect(zoomed(HOME, 0.01, head.scale).k).toBeCloseTo(1 / head.scale)
    expect(zoomed(HOME, 1.2, head.scale).k).toBeCloseTo(1.2)
  })
})
