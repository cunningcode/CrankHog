import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ dared: [] as unknown[][] }))
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: {
    prices: async () => [],
    me: async () => null,
    dare: async (...a: unknown[]) => {
      h.dared.push(a)
      throw new Error('rider can’t cover this one.')
    },
  },
}))

const { watchViewStore } = await import('../../community/watch-view')
const { hogbucksStore } = await import('../../hogbucks/store')
const { DareTray } = await import('./DareTray')

const RIDER = 'bbbbbbbb-0000-4000-8000-00000000000b'
const room = (more: object = {}) => ({ open: true, shield: null, offer: ['dare-bolt', 'dare-mosquito', 'gift-tailwind', 'counter-storm'], line: [], pool: 40, ...more })

function watching(dares: object | null, me: object = { earned: 2_000, rode: true }) {
  act(() => {
    watchViewStore.setState({ rider: RIDER, status: 'watching', hello: { gifts: true } as never, dares: dares as never, joinedAt: Date.now() - 60_000, daredAt: 0 })
    hogbucksStore.setState({ me: { balance: 500, owed: 0, ...me } as never })
  })
}

afterEach(() => cleanup())

describe('the dare tray', () => {
  it('offers what fits how the rider rides, and says why the rest can’t go', () => {
    watching(room())
    render(<DareTray name="Jack" />)
    expect((screen.getByTestId('dare-dare-bolt') as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByTestId('dare-dare-paparazzi') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('dare-dare-paparazzi').getAttribute('title')).toContain('doesn’t fit how Jack is riding')
    expect(screen.getByTestId('dare-storm').textContent).toContain('40 of 200')
  })

  it('opens after the sender’s first ride in CrankHog, with no Hogbucks to earn first', () => {
    // a first ride that paid 40: dares are open (it was 1,000 earned and a week-old account)
    watching(room(), { earned: 40, rode: true })
    const { unmount } = render(<DareTray name="Jack" />)
    expect((screen.getByTestId('dare-dare-bolt') as HTMLButtonElement).disabled).toBe(false)
    unmount()
    // no ride yet: said, and the storm too; a gift still goes
    watching(room(), { earned: 0, rode: false })
    render(<DareTray name="Jack" />)
    expect((screen.getByTestId('dare-dare-bolt') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('dare-why-dare-bolt').textContent).toBe('Dares open after your first ride in CrankHog.')
    expect(screen.getByTestId('dare-storm').textContent).toContain('Dares open after your first ride in CrankHog.')
    expect((screen.getByTestId('dare-gift-tailwind') as HTMLButtonElement).disabled).toBe(false)
  })

  it('waits for a wave where an older app asks for one, holds off while shields are up, and says an app that can’t take dares', () => {
    watching(room({ open: false }))
    const { unmount } = render(<DareTray name="Jack" />)
    expect(screen.getByTestId('dare-dare-bolt').getAttribute('title')).toContain('Dares open once Jack waves')
    // the tailwind is a gift: it doesn't wait for the wave
    expect((screen.getByTestId('dare-gift-tailwind') as HTMLButtonElement).disabled).toBe(false)
    unmount()
    watching(room({ open: false, shield: 'hr' }))
    const second = render(<DareTray name="Jack" />)
    expect(screen.getByTestId('dare-dare-bolt').getAttribute('title')).toContain('Jack’s shields are up while their heart rate is high')
    second.unmount()
    // the rider's own shield: the tailwind neither
    watching(room({ open: false, shield: 'manual', offer: [] }))
    const third = render(<DareTray name="Jack" />)
    for (const id of ['dare-dare-bolt', 'dare-gift-tailwind']) expect(screen.getByTestId(id).getAttribute('title')).toContain('Jack’s shield is up, so nothing that changes their resistance.')
    third.unmount()
    watching(null)
    render(<DareTray name="Jack" />)
    expect(screen.getByTestId('dare-dare-bolt').getAttribute('title')).toContain('can’t take dares')
  })

  it('doubles the stake for a double dare, and says the database’s refusal', async () => {
    watching(room())
    render(<DareTray name="Jack" />)
    fireEvent.click(screen.getByTestId('dare-double'))
    expect(screen.getByTestId('dare-dare-bolt').textContent).toContain('100')
    await act(async () => {
      fireEvent.click(screen.getByTestId('dare-dare-bolt'))
    })
    expect(h.dared[0]?.slice(0, 4)).toEqual([RIDER, 'dare-bolt', true, 100])
    expect(screen.getByTestId('dare-said').textContent).toContain('can’t cover this one')
  })
})
