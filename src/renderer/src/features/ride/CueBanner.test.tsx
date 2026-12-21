import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRIORITY } from '@core/persona'
import type { LiveRide } from '@shared/live'
import { coachTalkStore, markLine } from '../../coach/talk'
import { LEAVE_MS, resetHeadCycles } from '../../coach/toon/motion'
import { rideStore } from '../../stores/ride'
import { settingsStore } from '../../stores/settings'
import { watchHostStore } from '../../community/watch-host'
import { CueBanner } from './CueBanner'

const INITIAL = rideStore.getState()
const SETTINGS = settingsStore.getState()
const rideAlong = (mode: 'open' | 'minimized' | 'off') => settingsStore.setState({ ...SETTINGS, coach: { ...SETTINGS.coach, rideAlong: mode } })

/** A coach line as the runtime delivers it: on the session snapshot and in the talk store. */
function say(text: string, personaId: string | null, priority: number = PRIORITY.banter) {
  act(() => {
    markLine(text, personaId, priority)
    rideStore.setState({ snapshot: { coachLine: text } as LiveRide })
  })
}
function clear() {
  act(() => rideStore.setState({ snapshot: { coachLine: null } as LiveRide }))
}

beforeEach(() => {
  resetHeadCycles()
  rideStore.setState(INITIAL, true)
  coachTalkStore.setState({ line: null, speaking: false, words: 0 })
  // these tests are about the banner saying coach lines: the ride-along is off
  rideAlong('off')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CueBanner', () => {
  it('shows a plain coach line for a persona without a caricature', () => {
    render(<CueBanner />)
    say('Hold it. Hold it.', 'drill-sergeant')
    expect(screen.getByTestId('cue').textContent).toContain('Hold it. Hold it.')
    expect(screen.queryByTestId('coach-toon')).toBeNull()
  })

  it('sits on a solid box over a picture (the full window), its tint mixed into the panel, plain or with a talking head', () => {
    const { unmount } = render(<CueBanner solid />)
    say('Hold it. Hold it.', 'drill-sergeant')
    expect(screen.getByTestId('cue').dataset.solid).toBe('true')
    unmount()
    render(<CueBanner solid />)
    say('Let me be very clear: this interval is historic.', 'bibi')
    expect(screen.getByTestId('cue').dataset.solid).toBe('true')
    cleanup()
    // on the ride screen, the tint over the page as before
    render(<CueBanner />)
    say('Again.', 'drill-sergeant')
    expect(screen.getByTestId('cue').dataset.solid).toBeUndefined()
    expect(screen.getByTestId('cue').getAttribute('style')).toBeNull()
  })

  it('lets Bibi say his own lines', () => {
    render(<CueBanner />)
    say('Let me be very clear: this interval is historic.', 'bibi')
    const cue = screen.getByTestId('cue')
    expect(cue.textContent).toContain('Let me be very clear: this interval is historic.')
    expect(screen.getByRole('img', { name: /Bibi, riding a bike/ })).toBeTruthy()
  })

  it('marks the banner saying a coach’s line for its ride moment, a caricature’s or not, but never a safety line', () => {
    render(<CueBanner />)
    say('Hold it. Hold it.', 'drill-sergeant')
    expect(screen.getByTestId('cue').getAttribute('data-line')).toBe(String(coachTalkStore.getState().line!.id))
    say('Ease off and take a breather.', 'drill-sergeant', PRIORITY.safety)
    expect(screen.getByTestId('cue').hasAttribute('data-snap-toon')).toBe(false)
    say('Let me be very clear: this interval is historic.', 'bibi')
    const cue = screen.getByTestId('cue')
    expect(cue.getAttribute('data-snap-toon')).toBe('true')
    expect(cue.getAttribute('data-line')).toBe(String(coachTalkStore.getState().line!.id))
  })

  it('lets The Donald say his lines the same way, in his long red tie', () => {
    render(<CueBanner />)
    say('It is going to be a big, beautiful interval.', 'trump')
    const toon = screen.getByRole('img', { name: /The Donald, riding a bike/ })
    expect(toon.querySelector('[data-part="tie"]')?.getAttribute('fill')).toBe('#d7263d')
  })

  it('moves to the next photo with every new line', () => {
    render(<CueBanner />)
    say('One.', 'bibi')
    const first = screen.getByTestId('coach-toon').dataset.head
    say('Two.', 'bibi')
    const second = screen.getByTestId('coach-toon').dataset.head
    say('Three.', 'bibi')
    const third = screen.getByTestId('coach-toon').dataset.head
    expect(new Set([first, second, third]).size).toBe(3)
  })

  it('keeps safety prompts plain, whoever says them', () => {
    render(<CueBanner />)
    say('Easy now. Stop pedalling if you feel unwell.', 'bibi', PRIORITY.safety)
    expect(screen.getByTestId('cue').textContent).toContain('Stop pedalling')
    expect(screen.queryByTestId('coach-toon')).toBeNull()
  })

  it('gives the app its own voice for notices such as mute', () => {
    render(<CueBanner />)
    say('Coach muted. Press C to unmute.', null)
    expect(screen.queryByTestId('coach-toon')).toBeNull()
  })

  it('rides off when the line is over, then clears the banner', () => {
    vi.useFakeTimers()
    render(<CueBanner />)
    say('History will judge this interval.', 'bibi')
    clear()
    // still on stage, riding off
    expect(screen.getByTestId('coach-toon')).toBeTruthy()
    act(() => vi.advanceTimersByTime(LEAVE_MS + 10))
    expect(screen.queryByTestId('cue')).toBeNull()
  })

  it('makes way at once for a workout cue', () => {
    render(<CueBanner />)
    say('Weeks away.', 'bibi')
    act(() => rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() }, snapshot: { coachLine: null } as LiveRide }))
    expect(screen.getByTestId('cue').textContent).toContain('Stand up for 10 seconds')
    expect(screen.queryByTestId('coach-toon')).toBeNull()
  })

  it('leaves the coach lines to the Pixel Road’s speech bubble, but keeps safety prompts and notices', () => {
    rideAlong('open')
    render(<CueBanner />)
    say('Hold it. Hold it.', 'drill-sergeant')
    expect(screen.queryByTestId('cue')).toBeNull()
    say('Ease off and take a breather.', 'drill-sergeant', PRIORITY.safety)
    expect(screen.getByTestId('cue').textContent).toContain('Ease off')
    say('Coach muted. Press C to unmute.', null, PRIORITY.cue)
    expect(screen.getByTestId('cue').textContent).toContain('Coach muted')
  })

  it('says the coach’s lines here, with the Pixel Road open, when asked to: a full window too short for their bubble', () => {
    rideAlong('open')
    render(<CueBanner solid coachLines />)
    say('Hold it. Hold it.', 'drill-sergeant')
    expect(screen.getByTestId('cue').textContent).toContain('Hold it.')
  })

  it('holds the coach’s own lines back while asked to, cues, notices and safety still coming, and says one still current after', () => {
    rideAlong('open')
    const { rerender } = render(<CueBanner solid coachLines holdLines />)
    say('Hold it. Hold it.', 'drill-sergeant')
    expect(screen.queryByTestId('cue')).toBeNull()
    say('Weeks away.', 'bibi')
    expect(screen.queryByTestId('coach-toon')).toBeNull()
    say('Ease off and take a breather.', 'drill-sergeant', PRIORITY.safety)
    expect(screen.getByTestId('cue').textContent).toContain('Ease off')
    say('Coach muted. Press C to unmute.', null, PRIORITY.cue)
    expect(screen.getByTestId('cue').textContent).toContain('Coach muted')
    say('Hold it. Hold it.', 'drill-sergeant')
    act(() => rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() } }))
    expect(screen.getByTestId('cue').textContent).toContain('Stand up')
    act(() => rideStore.setState({ cue: null }))
    expect(screen.queryByTestId('cue')).toBeNull()
    rerender(<CueBanner solid coachLines />)
    expect(screen.getByTestId('cue').textContent).toContain('Hold it.')
  })

  it('puts what it’s given beside it at its right, only while it shows', () => {
    const { rerender } = render(<CueBanner solid aside={<span data-testid="aside">0:42</span>} />)
    expect(screen.queryByTestId('aside')).toBeNull()
    act(() => rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() } }))
    rerender(<CueBanner solid aside={<span data-testid="aside">0:42</span>} />)
    expect(screen.getByTestId('cue').lastElementChild).toBe(screen.getByTestId('aside'))
  })

  it('sets itself smaller when compact, for over a picture drawn small', () => {
    render(<CueBanner solid compact />)
    act(() => rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() } }))
    expect(screen.getByTestId('cue').className).toContain('text-sm')
  })

  it('keeps a caricature coach’s lines here, with their talking head, even with the Pixel Road open', () => {
    rideAlong('open')
    render(<CueBanner />)
    say('Weeks away.', 'bibi')
    expect(screen.getByTestId('coach-toon')).not.toBeNull()
  })
})

describe('what friends watching sent, in the banner', () => {
  afterEach(() => act(() => watchHostStore.setState({ note: null, banner: null })))

  it('never replaces a workout cue or a safety line: a compliment waits, then shows', () => {
    render(<CueBanner />)
    act(() => {
      rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() }, snapshot: { coachLine: null } as LiveRide })
      watchHostStore.setState({ note: { text: 'Dana says you look strong out there.', at: Date.now() } })
    })
    expect(screen.getByTestId('cue').textContent).toContain('Stand up for 10 seconds')
    expect(screen.queryByTestId('watch-note')).toBeNull()
    // a safety line beats it too
    act(() => rideStore.setState({ cue: null }))
    say('Ease off. Your heart rate looks wrong.', 'drill-sergeant', PRIORITY.safety)
    expect(screen.getByTestId('cue').textContent).toContain('Ease off')
    expect(screen.queryByTestId('watch-note')).toBeNull()
    // with neither, the compliment shows in the banner's place
    clear()
    expect(screen.getByTestId('watch-note').textContent).toContain('Dana says')
    // and it never became a cue
    expect(rideStore.getState().cue).toBeNull()
  })

  it('starts a note’s time only once it shows: a cue holding the banner never uses it up', () => {
    render(<CueBanner />)
    act(() => {
      rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() }, snapshot: { coachLine: null } as LiveRide })
      watchHostStore.setState({ note: { text: 'Dana says you look strong out there.', at: Date.now() - 20_000, shownAt: null } })
    })
    expect(watchHostStore.getState().note?.shownAt).toBeFalsy()
    act(() => rideStore.setState({ cue: null }))
    expect(screen.getByTestId('watch-note')).toBeTruthy()
    expect(watchHostStore.getState().note?.shownAt).toBeGreaterThan(Date.now() - 1_000)
  })

  it('shows a dare playing before a note or an arrival, but never over a workout cue', () => {
    const live = { entry: { id: 'd1', item: 'dare-bolt' as const, from: null, stake: 50, double: false, crowd: [], capped: false, heardAt: 0 }, phase: 'effort' as const, at: Date.now() - 4_000, effortAt: Date.now() - 1_000, endAt: Date.now() + 9_000, control: 'erg' as const, targetW: 280, words: '280 W', state: { u: 0.1, ok: false, avgW: 250, kept: 1 }, bolt: null, serverEnd: null, segment: null, mode: 'erg', showOnly: false, firstWarn: 0, momentId: 'd1', held: false, restarts: 0 }
    render(<CueBanner />)
    act(() => {
      rideStore.setState({ cue: { text: 'Stand up for 10 seconds', at: Date.now() }, snapshot: { coachLine: null } as LiveRide })
      watchHostStore.setState({ banner: { ids: ['a'], names: ['Mia'] }, dares: { line: [], live, shield: null, open: true, pool: 0 } })
    })
    expect(screen.queryByTestId('dare-banner')).toBeNull()
    act(() => rideStore.setState({ cue: null }))
    expect(screen.getByTestId('dare-banner').textContent).toContain('280 W')
    expect(screen.getByTestId('dare-banner').textContent).toContain('behind')
    expect(screen.getByTestId('dare-end')).toBeTruthy()
    act(() => watchHostStore.setState({ dares: { line: [], live: null, shield: null, open: true, pool: 0 } }))
    expect(screen.getByTestId('watch-banner')).toBeTruthy()
  })

  it('names the way out that isn’t a fail on a dare’s warning: hold W, or tap Shield with no keyboard', () => {
    const live = { entry: { id: 'd2', item: 'dare-bolt' as const, from: null, stake: 50, double: false, crowd: [], capped: false, heardAt: 0 }, phase: 'warn' as const, at: Date.now(), effortAt: Date.now() + 3_000, endAt: Date.now() + 13_000, control: 'erg' as const, targetW: 280, words: '280 W', state: null, bolt: null, serverEnd: null, segment: null, mode: 'erg', showOnly: false, firstWarn: Date.now(), momentId: 'd2', held: false, restarts: 0 }
    act(() => {
      rideStore.setState({ cue: null, snapshot: { coachLine: null } as LiveRide })
      watchHostStore.setState({ dares: { line: [], live, shield: null, open: true, pool: 0 } })
    })
    const first = render(<CueBanner />)
    expect(screen.getByTestId('dare-banner').textContent).toContain('in 3. Hold W for your shield to skip it')
    first.unmount()
    const was = globalThis.matchMedia
    globalThis.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
    try {
      render(<CueBanner />)
      expect(screen.getByTestId('dare-banner').textContent).toContain('Tap Shield to skip it')
    } finally {
      globalThis.matchMedia = was
      act(() => watchHostStore.setState({ dares: { line: [], live: null, shield: null, open: true, pool: 0 } }))
    }
  })

  it('puts an arrival before a note, and the coach’s own lines after both', () => {
    render(<CueBanner />)
    say('Hold it. Hold it.', 'drill-sergeant')
    act(() => watchHostStore.setState({ note: { text: 'Your own coach is back.', at: Date.now() } }))
    expect(screen.getByTestId('watch-note')).toBeTruthy()
    act(() => watchHostStore.setState({ banner: { ids: ['a'], names: ['Mia'] } }))
    expect(screen.getByTestId('watch-banner').textContent).toContain('Mia is watching')
  })
})
