import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChaseTrack } from '@core/hogbucks/boars'

const h = vi.hoisted(() => ({ sent: [] as unknown[][], chipped: [] as unknown[][], decoy: false }))
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: {
    prices: async () => [],
    me: async () => null,
    boar: async (...a: unknown[]) => {
      h.sent.push(a)
      if (h.decoy) return { id: 'x', item: a[1], stake: a[3], double: a[2], boar: { size: 'wild', name: 'Gary' }, counter: 'decoy', capped: false, balance: 400, again: false }
      return { id: 'x', item: a[1], stake: a[3], double: a[2], boar: { size: 'razorback', name: 'Spike' }, counter: null, capped: false, balance: 400, again: false }
    },
    stampede: async (...a: unknown[]) => {
      h.chipped.push(a)
      return { id: 'y', pooled: 170, full: false }
    },
  },
}))

const { watchViewStore } = await import('../../community/watch-view')
const { hogbucksStore } = await import('../../hogbucks/store')
const { BoarTray } = await import('./BoarTray')

const RIDER = 'bbbbbbbb-0000-4000-8000-00000000000b'
const OFFER = ['boar-piglet', 'boar-wild', 'boar-razor', 'boar-father', 'boar-stampede']
const room = (more: object = {}) => ({ open: true, shield: null, offer: OFFER, line: [], pool: 0, herd: 120, ...more })

function watching(dares: object | null, rode = true, earned = 2_000) {
  act(() => {
    watchViewStore.setState({ rider: RIDER, status: 'watching', hello: { gifts: true } as never, dares: dares as never, joinedAt: Date.now() - 60_000, daredAt: 0, moments: [] })
    hogbucksStore.setState({ me: { balance: 500, earned, rode, owed: 0 } as never })
  })
}

afterEach(() => {
  cleanup()
  h.sent.length = h.chipped.length = 0
  h.decoy = false
})

describe('the boar tray', () => {
  it('offers the four boars and the stampede’s pool, under the dares’ rules', () => {
    watching(room())
    render(<BoarTray name="Jack" />)
    for (const id of ['boar-piglet', 'boar-wild', 'boar-razor', 'boar-father']) expect((screen.getByTestId(`boar-${id}`) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByTestId('boar-boar-father').textContent).toContain('500')
    expect(screen.getByTestId('boar-stampede').textContent).toContain('120 of 300')
    cleanup()
    // the sender's bar: one ride in CrankHog, however little it earned
    watching(room(), false)
    render(<BoarTray name="Jack" />)
    expect(screen.getByTestId('boar-boar-wild').getAttribute('title')).toContain('Dares open after your first ride in CrankHog')
    expect((screen.getByTestId('boar-boar-wild') as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    watching(room(), true, 40)
    render(<BoarTray name="Jack" />)
    expect((screen.getByTestId('boar-boar-wild') as HTMLButtonElement).disabled).toBe(false)
  })

  it('waits for the rider’s wave, and holds off while shields are up', () => {
    watching(room({ open: false }))
    render(<BoarTray name="Jack" />)
    expect(screen.getByTestId('boar-boar-wild').getAttribute('title')).toContain('Dares open once Jack waves')
    // said once over the boars, in words, not only on hover
    expect(screen.getByTestId('boar-locked').textContent).toBe('Dares open once Jack waves.')
    expect(screen.queryByTestId('boar-why-boar-wild')).toBeNull()
    cleanup()
    // a reason of one boar's own stands on that one
    watching(room({ offer: OFFER.filter((i) => i !== 'boar-father') }))
    render(<BoarTray name="Jack" />)
    expect(screen.queryByTestId('boar-locked')).toBeNull()
    expect(screen.getByTestId('boar-why-boar-father').textContent).toBe('That doesn’t fit how Jack is riding right now.')
    cleanup()
    watching(room({ open: false }))
    render(<BoarTray name="Jack" />)
    expect((screen.getByTestId('boar-boar-wild') as HTMLButtonElement).disabled).toBe(true)
  })

  it('sends a boar (twice the stake for a double) and names the boar the database picked', async () => {
    watching(room())
    render(<BoarTray name="Jack" />)
    fireEvent.click(screen.getByTestId('boar-double'))
    expect(screen.getByTestId('boar-boar-razor').textContent).toContain('400')
    await act(async () => {
      fireEvent.click(screen.getByTestId('boar-boar-razor'))
    })
    expect(h.sent[0]?.slice(0, 4)).toEqual([RIDER, 'boar-razor', true, 400])
    expect(screen.getByTestId('boar-said').textContent).toBe('Spike the razorback is on the way. 400 each is held until it’s over.')
  })

  it('says when the rider’s bacon decoy met it, and chips into the stampede', async () => {
    h.decoy = true
    watching(room())
    render(<BoarTray name="Jack" />)
    await act(async () => {
      fireEvent.click(screen.getByTestId('boar-boar-wild'))
    })
    expect(screen.getByTestId('boar-said').textContent).toBe('Jack’s bacon decoy sent Gary the wild boar off the road. Stakes back.')
    await act(async () => {
      fireEvent.click(screen.getByTestId('boar-stampede-chip'))
    })
    expect(h.chipped[0]?.slice(0, 2)).toEqual([RIDER, 50])
    expect(screen.getByTestId('boar-said').textContent).toBe('In. 170 of 300 so far.')
  })

  it('shows how far back the boar is while a chase plays', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'Date'] })
    const track = new ChaseTrack(0)
    const now = Date.now()
    track.push(now - 1_000, 12)
    watching(room())
    act(() => watchViewStore.setState({ moments: [{ id: 'c1', kind: 'wildboar', from: null, at: now - 10_000, boar: { size: 'wild', name: 'Gary' }, track }] }))
    render(<BoarTray name="Jack" />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(screen.getByTestId('boar-gap').textContent).toContain('Gary is 12 m behind Jack')
    vi.useRealTimers()
  })
})
