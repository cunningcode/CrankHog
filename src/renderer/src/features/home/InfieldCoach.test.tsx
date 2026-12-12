import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CoachBubble } from './InfieldCoach'
import { CoachTalk } from './infield-coach'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduce, addEventListener: () => undefined, removeEventListener: () => undefined }))

describe('the coach’s bubble', () => {
  it('writes the line out as the coach says it, the whole line there for a screen reader', () => {
    motion(false)
    const talk = new CoachTalk(1, 0)
    const { container } = render(<CoachBubble talk={talk} name="Drill Sergeant" />)
    expect(screen.queryByTestId('hero-coach')).toBeNull()
    // the bubble's room is kept before the first line, so the page doesn't move when it comes
    expect(container.firstElementChild!.className).toContain('min-h-29')
    act(() => talk.say('Saddle. Now.', 0))
    const bubble = screen.getByTestId('hero-coach')
    expect(bubble.textContent).toContain('Drill Sergeant')
    expect(bubble.querySelector('.sr-only')!.textContent).toBe('Saddle. Now.')
    // what's on screen is cut at four lines; the whole line is there for a screen reader
    const [said, unsaid] = [...bubble.querySelectorAll('.line-clamp-4 > span')] as HTMLElement[]
    // nothing said yet, but the room for all of it kept
    expect(said!.textContent).toBe('')
    expect(unsaid!.textContent).toBe('Saddle. Now.')
    act(() => talk.frame({ shown: 7, across: 0 }))
    expect(said!.textContent).toBe('Saddle.')
    expect(unsaid!.textContent).toBe(' Now.')
    act(() => talk.frame({ shown: Infinity, across: 0 }))
    expect(said!.textContent).toBe('Saddle. Now.')
  })

  it('shows the whole line at once under Reduce Motion', () => {
    motion(true)
    const talk = new CoachTalk(1, 0)
    render(<CoachBubble talk={talk} name="Drill Sergeant" />)
    act(() => talk.say('Saddle. Now.', 0))
    const said = screen.getByTestId('hero-coach').querySelector('.line-clamp-4 > span')!
    expect(said.textContent).toBe('Saddle. Now.')
  })
})
