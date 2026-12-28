import { afterEach, describe, expect, it } from 'vitest'
import { dialogOpen, dialogOpenBesides, isShortcut } from './hotkeys'

/** Presses `key` on `target` (in the page), and says whether a one-key shortcut would take it. */
function press(target: Element, init: KeyboardEventInit = {}): boolean {
  let seen: boolean | null = null
  const on = (e: KeyboardEvent) => (seen = isShortcut(e))
  window.addEventListener('keydown', on)
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, ...init }))
  window.removeEventListener('keydown', on)
  return seen!
}
const add = (html: string) => {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  return host.firstElementChild!
}

afterEach(() => document.body.replaceChildren())

describe('isShortcut', () => {
  it('takes a plain key press on the page, or on a button', () => {
    expect(press(document.body)).toBe(true)
    expect(press(add('<button>Go</button>'))).toBe(true)
  })

  it('leaves alone a key held down, or pressed with a modifier', () => {
    expect(press(document.body, { repeat: true })).toBe(false)
    expect(press(document.body, { metaKey: true })).toBe(false)
    expect(press(document.body, { ctrlKey: true })).toBe(false)
    expect(press(document.body, { altKey: true })).toBe(false)
  })

  it('leaves alone typing in a field, a select box or editable text, and anything in a dialog', () => {
    expect(press(add('<input>'))).toBe(false)
    expect(press(add('<textarea></textarea>'))).toBe(false)
    expect(press(add('<select><option>a</option></select>'))).toBe(false)
    expect(press(add('<div contenteditable="true">x</div>'))).toBe(false)
    expect(press(add('<div role="dialog"><button>Finish</button></div>').querySelector('button')!)).toBe(false)
  })
})

describe('dialogOpen', () => {
  it('knows a dialog is up, wherever focus is', () => {
    expect(dialogOpen()).toBe(false)
    add('<button>Skip</button>')
    expect(dialogOpen()).toBe(false)
    add('<div role="dialog" aria-modal="true" tabindex="-1"></div>')
    expect(dialogOpen()).toBe(true)
    document.body.replaceChildren()
    add('<div role="alertdialog"></div>')
    expect(dialogOpen()).toBe(true)
  })
})

describe('dialogOpenBesides', () => {
  afterEach(() => document.body.replaceChildren())
  it('leaves out the dialog its own keys live in, and sees any other', () => {
    document.body.innerHTML = '<div role="dialog" aria-label="On the bike with Sam"><div data-pick-keys></div></div>'
    expect(dialogOpen()).toBe(true)
    expect(dialogOpenBesides('[data-pick-keys]')).toBe(false)
    document.body.insertAdjacentHTML('beforeend', '<div role="alertdialog"></div>')
    expect(dialogOpenBesides('[data-pick-keys]')).toBe(true)
  })
})
