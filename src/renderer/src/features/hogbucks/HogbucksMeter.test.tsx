import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const DANA = '00000000-0000-0000-0000-00000000000b'
let boars: number | null = null
let shows = true
let counts: { escaped: number; caught: number; grounded: number; rodded: number; whisperer: boolean; lightning: boolean } | null = null
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: { card: async () => (shows ? { startedMonth: '2026-12', earned: 12_000, earnedYear: 3_000 } : null), boarCounts: async () => (shows ? counts : null) },
}))
vi.mock('../../hogbucks/social', () => ({ hogbucksSocial: { card: async () => (shows ? { boars } : null) } }))

const { HogbucksMeter } = await import('./HogbucksMeter')

afterEach(() => {
  cleanup()
  boars = null
  shows = true
  counts = null
})

describe('a friend’s meter', () => {
  it('shows the boars they’ve escaped beside it, once the database counts boars', async () => {
    boars = 12
    render(<HogbucksMeter userId={DANA} mine={false} name="Dana" />)
    expect((await screen.findByTestId('meter-boars')).textContent).toBe('12 boars escaped')
    expect(screen.getByTestId('hogbucks-meter').textContent).toContain('Porker')
  })

  it('shows no boar count before there are boars, and nothing when they don’t show their meter', async () => {
    render(<HogbucksMeter userId={DANA} mine={false} name="Dana" />)
    await screen.findByTestId('hogbucks-meter')
    expect(screen.queryByTestId('meter-boars')).toBeNull()
    cleanup()
    shows = false
    render(<HogbucksMeter userId={DANA} mine={false} name="Dana" />)
    await Promise.resolve()
    expect(screen.queryByTestId('hogbucks-meter')).toBeNull()
  })

  it('puts up the tusk trophies from the database’s counts: a tusk each, escaped and caught, the titles earned', async () => {
    boars = 27
    counts = { escaped: 27, caught: 3, grounded: 4, rodded: 1, whisperer: true, lightning: false }
    render(<HogbucksMeter userId={DANA} mine={false} name="Dana" />)
    expect((await screen.findByTestId('tusk-words')).textContent).toBe('Boars escaped 27 · caught 3')
    expect(screen.getByTestId('tusk-trophies').textContent).toContain('+2')
    expect(screen.getAllByTestId('earned-title').map((t) => t.textContent)).toEqual(['Boar Whisperer'])
    // the wall takes the place of the plain count
    expect(screen.queryByTestId('meter-boars')).toBeNull()
  })
})
