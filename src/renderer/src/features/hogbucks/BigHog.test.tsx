import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogbucksMe } from '@cloud/hogbucks'

const cloud = vi.hoisted(() => ({
  hog: { total: 12_000, feeds: 40, mine: 0 },
  fed: [] as { amount: number; key: string }[],
  refuse: null as string | null,
}))
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: {
    bigHog: async () => cloud.hog,
    feedBigHog: async (amount: number, key: string) => {
      if (cloud.refuse) throw new Error(cloud.refuse)
      cloud.fed.push({ amount, key })
      return { balance: 1_000 - amount, total: cloud.hog.total + amount }
    },
    me: async () => null,
  },
}))
vi.mock('../../hogbucks/earn-pass', () => ({ refreshLedger: async () => undefined }))
vi.mock('../../ui/use-reduced-motion', () => ({ useReducedMotion: () => true }))
const settings = vi.hoisted(() => ({ view: '2d' as '2d' | '3d', patched: [] as unknown[] }))
vi.mock('../../stores/settings', () => ({
  useSettings: <T,>(pick: (s: { avatar: { view: string } }) => T) => pick({ avatar: { view: settings.view } }),
  patchSettings: async (p: unknown) => void settings.patched.push(p),
}))
// happy-dom has no WebGL: the 3D hog is stood in for
const three = vi.hoisted(() => ({ made: 0, chews: 0, totals: [] as number[] }))
vi.mock('./big-hog-3d', () => ({
  createBigHog3D: async (_el: HTMLCanvasElement, o: { total?: number }) => {
    three.made++
    three.totals.push(o.total ?? -1)
    return { setTotal: (t: number) => three.totals.push(t), chew: () => three.chews++, setPaused: () => undefined, dispose: () => undefined }
  },
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { BigHogPanel } = await import('./BigHog')
const { unlocksStore } = await import('../../hogbucks/big-hog-unlocks')

const me = (balance: number, owed = 0) => ({ startedAt: 0, balance, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed, rates: [1, 2, 3, 4, 5, 6, 7], ftpPerWatt: 10 }) as HogbucksMe

afterEach(() => {
  cleanup()
  cloud.fed.length = 0
  cloud.refuse = null
  settings.view = '2d'
  settings.patched.length = 0
  three.made = 0
  three.chews = 0
  three.totals.length = 0
  hogbucksStore.setState({ ...EMPTY })
})

describe('the Big Hog', () => {
  it('shows how big everyone has fed it, the next size and what you gave', async () => {
    hogbucksStore.setState({ me: me(1_000) })
    render(<BigHogPanel />)
    await waitFor(() => expect(screen.getByTestId('big-hog-stage').textContent).toBe('A porker'))
    expect(screen.getByTestId('big-hog').textContent).toContain('12,000')
    expect(screen.getByTestId('big-hog').textContent).toContain('Next size at 50,000: 38,000 to go.')
    expect(screen.getByTestId('big-hog').textContent).toContain('You haven’t fed it yet.')
  })

  it('lists what its sizes unlock for everyone, and where each stands', async () => {
    hogbucksStore.setState({ me: me(1_000) })
    unlocksStore.setState({
      unlocks: [
        { id: 'statue', kind: 'statue', atTotal: 10_000, reachedAt: Date.now() - 1, weekend: null },
        { id: 'hogday-1', kind: 'hogday', atTotal: 250_000, reachedAt: null, weekend: null },
      ],
      total: 12_000,
    })
    render(<BigHogPanel />)
    await waitFor(() => expect(screen.getByTestId('big-hog-stage').textContent).toBe('A porker'))
    expect(screen.getByTestId('big-hog-unlock-statue').textContent).toBe('A golden hog statue on every roadUnlocked: it stands on every road')
    expect(screen.getByTestId('big-hog-unlock-hogday-1').textContent).toContain('At 250,000: 238,000 to go')
  })

  it('feeds it any amount once a tap, a fresh key after each feed, and says when it can’t', async () => {
    hogbucksStore.setState({ me: me(1_000) })
    render(<BigHogPanel />)
    await waitFor(() => screen.getByTestId('big-hog-stage'))
    const box = screen.getByLabelText('Hogbucks to feed the Big Hog')
    fireEvent.change(box, { target: { value: '5000' } })
    expect(screen.getByRole('status').textContent).toBe('You only have 1,000 to feed it.')
    expect((screen.getByTestId('big-hog-feed') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(box, { target: { value: '250' } })
    await act(async () => fireEvent.click(screen.getByTestId('big-hog-feed')))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('It ate 250.'))
    expect(screen.getByTestId('big-hog').textContent).toContain('12,250')
    expect(screen.getByTestId('big-hog').textContent).toContain('You’ve fed it 250.')
    fireEvent.change(box, { target: { value: '10' } })
    await act(async () => fireEvent.click(screen.getByTestId('big-hog-feed')))
    await waitFor(() => expect(cloud.fed).toHaveLength(2))
    expect(cloud.fed[0]!.key).not.toBe(cloud.fed[1]!.key)
    cloud.refuse = 'You owe 5 from a deleted workout. Your next workouts pay it off first.'
    fireEvent.change(box, { target: { value: '10' } })
    await act(async () => fireEvent.click(screen.getByTestId('big-hog-feed')))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(cloud.refuse))
  })

  it('won’t feed while a deleted workout is owed for', async () => {
    hogbucksStore.setState({ me: me(1_000, 12) })
    render(<BigHogPanel />)
    await waitFor(() => screen.getByTestId('big-hog-stage'))
    fireEvent.change(screen.getByLabelText('Hogbucks to feed the Big Hog'), { target: { value: '5' } })
    expect(screen.getByRole('status').textContent).toBe('You owe 12 from a deleted workout. Your next workouts pay it off first.')
  })

  it('draws it in 3D as the avatar is drawn, flipped by its corner tag', async () => {
    settings.view = '3d'
    hogbucksStore.setState({ me: me(1_000) })
    render(<BigHogPanel />)
    await waitFor(() => expect(three.made).toBe(1))
    expect(screen.getByTestId('big-hog-view').textContent).toBe('2D')
    fireEvent.click(screen.getByTestId('big-hog-view'))
    expect(settings.patched).toEqual([{ avatar: { view: '2d' } }])
  })
})
