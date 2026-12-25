import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followKeyboard } from './keyboard'

const page = document.documentElement
let view: EventTarget & { height: number; scale: number; offsetTop: number }
let stop: () => void
const scrolled = vi.fn()

/** The keyboard (or a zoom) changes what's visible of an 800 px page. */
const see = (height: number, offsetTop = 0, scale = 1) => {
  Object.assign(view, { height, offsetTop, scale })
  view.dispatchEvent(new Event('resize'))
}

beforeEach(() => {
  view = Object.assign(new EventTarget(), { height: 800, scale: 1, offsetTop: 0 })
  vi.stubGlobal('visualViewport', view)
  vi.stubGlobal('scrollTo', scrolled)
  Object.defineProperty(page, 'clientHeight', { configurable: true, value: 800 })
  Element.prototype.scrollIntoView = vi.fn()
  document.body.innerHTML = '<div id="root"><textarea></textarea><button>Log</button><div style="position: fixed"><input id="over"></div></div><div role="dialog"><input id="dialog"></div>'
  stop = followKeyboard()
})
afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  scrolled.mockClear()
})
const focus = (q: string) => document.querySelector<HTMLElement>(q)!.focus()

describe('followKeyboard', () => {
  it('fits the page above the keyboard, puts it back at the top, and leaves it be on later keys', () => {
    focus('textarea')
    expect(page.dataset.keyboard).toBeUndefined()
    see(420, 380)
    expect(page.dataset.keyboard).toBe('')
    expect(page.style.getPropertyValue('--above-keyboard')).toBe('420px')
    expect(scrolled).toHaveBeenCalledWith(0, 0)
    const box = document.querySelector('textarea')!
    expect(box.scrollIntoView).toHaveBeenCalledTimes(1)
    scrolled.mockClear()
    see(420)
    expect(box.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrolled).not.toHaveBeenCalled()
    see(800)
    expect(page.dataset.keyboard).toBeUndefined()
  })

  it('holds still while a button is tapped, until the keyboard is down', () => {
    focus('textarea')
    see(420)
    document.querySelector('textarea')!.blur()
    see(430)
    expect(page.dataset.keyboard).toBe('')
    see(800)
    expect(page.dataset.keyboard).toBeUndefined()
  })

  it('leaves dialogs, anything fixed to the screen, a zoomed page and Safari’s own bars alone', () => {
    for (const q of ['#dialog', '#over']) {
      focus(q)
      see(420, 200)
      expect(page.dataset.keyboard).toBeUndefined()
    }
    see(800)
    focus('textarea')
    see(420, 0, 1.9)
    expect(page.dataset.keyboard).toBeUndefined()
    see(720)
    expect(page.dataset.keyboard).toBeUndefined()
    expect(scrolled).not.toHaveBeenCalled()
  })
})
