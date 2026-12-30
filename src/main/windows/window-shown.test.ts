import { describe, expect, it } from 'vitest'
import { windowSightReporter, type WindowSight } from './window-shown'

const SEEN = { shown: true, covered: false }
const HIDDEN = { shown: false, covered: false }
const COVERED = { shown: true, covered: true }

function setUp() {
  const win: { shown: boolean | null } = { shown: true }
  const sent: WindowSight[] = []
  return { win, sent, r: windowSightReporter(() => win.shown, (s) => sent.push(s)) }
}

describe('windowSightReporter', () => {
  it('tells each change once, and the whole state to a page that has just loaded', () => {
    const { win, sent, r } = setUp()
    // minimized before the page was listening: the page still hears it once it loads
    win.shown = false
    r.changed()
    r.hidden()
    expect(sent).toEqual([HIDDEN])
    r.loaded()
    expect(sent).toEqual([HIDDEN, HIDDEN])
    win.shown = true
    r.seen()
    r.changed()
    expect(sent).toEqual([HIDDEN, HIDDEN, SEEN])
    // a reload while it's in sight hears that too
    r.loaded()
    expect(sent).toEqual([HIDDEN, HIDDEN, SEEN, SEEN])
    // and nothing once the window has gone
    win.shown = null
    r.hidden()
    r.loaded()
    expect(sent).toHaveLength(4)
  })

  it('says a window is covered when macOS hides it while it still counts as visible, and in sight once it is back', () => {
    const { sent, r } = setUp()
    r.hidden()
    r.hidden()
    expect(sent).toEqual([COVERED])
    // a page reloaded behind another window hears it's covered
    r.loaded()
    expect(sent.at(-1)).toEqual(COVERED)
    r.seen()
    r.seen()
    expect(sent.slice(2)).toEqual([SEEN])
  })

  it('never takes a covered window that was minimized and brought back for one still covered', () => {
    const { win, sent, r } = setUp()
    r.hidden()
    win.shown = false
    r.changed()
    expect(sent.at(-1)).toEqual(HIDDEN)
    win.shown = true
    r.seen()
    expect(sent.at(-1)).toEqual(SEEN)
  })
})
