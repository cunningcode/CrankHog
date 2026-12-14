import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useRef } from 'react'
import { crownWords, type PetLook } from '@core/wardrobe'
import { BANNER_HOLD_MS, BANNER_TAP_MS, CrownBanner } from './CrownBanner'

function Picture({ pet }: { pet: PetLook }) {
  const box = useRef<HTMLDivElement>(null)
  return (
    <div ref={box} data-testid="picture">
      <CrownBanner pet={pet} target={box} />
    </div>
  )
}
const move = (type: 'pointermove' | 'pointerdown', pointerType: string) => act(() => void screen.getByTestId('picture').dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType })))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the banner over a full pet', () => {
  it('shows only while the pointer moves over the picture, fading a couple of seconds after it stops', () => {
    vi.useFakeTimers()
    render(<Picture pet={{ kind: 'goose', fed: 50 }} />)
    const banner = screen.getByTestId('crown-banner')
    expect(banner.getAttribute('aria-label')).toBe(crownWords('goose'))
    expect(banner.dataset.shown).toBeUndefined()
    // a finger moving (a scroll) shows nothing; the mouse does
    move('pointermove', 'touch')
    expect(banner.dataset.shown).toBeUndefined()
    move('pointermove', 'mouse')
    expect(banner.dataset.shown).toBe('true')
    act(() => void vi.advanceTimersByTime(BANNER_HOLD_MS - 100))
    move('pointermove', 'mouse')
    act(() => void vi.advanceTimersByTime(BANNER_HOLD_MS - 100))
    expect(banner.dataset.shown).toBe('true')
    act(() => void vi.advanceTimersByTime(200))
    expect(banner.dataset.shown).toBeUndefined()
  })

  it('shows for a moment after a tap on a phone', () => {
    vi.useFakeTimers()
    render(<Picture pet={{ kind: 'dog', fed: 50 }} />)
    const banner = screen.getByTestId('crown-banner')
    move('pointerdown', 'touch')
    expect(banner.dataset.shown).toBe('true')
    act(() => void vi.advanceTimersByTime(BANNER_TAP_MS + 10))
    expect(banner.dataset.shown).toBeUndefined()
  })

  it('isn’t there for a pet that isn’t full, or no pet', () => {
    render(<Picture pet={{ kind: 'goose', fed: 49 }} />)
    expect(screen.queryByTestId('crown-banner')).toBeNull()
    cleanup()
    render(<Picture pet={{ kind: 'none' }} />)
    expect(screen.queryByTestId('crown-banner')).toBeNull()
  })
})
