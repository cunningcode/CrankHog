import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const at = Date.now() - 1000
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a>{children}</a> }))
vi.mock('../../community/client', () => ({
  community: {
    activities: async () => [{ userId: 'jax', startedAt: at, movingS: 3600, distanceM: 30_000, kj: 700, tss: 60 }],
    sportShares: async () => [
      { userId: 'me', startedAt: at, sport: 'run', movingS: 6240, distanceM: 19_312 },
      { userId: 'me', startedAt: at, sport: 'other', movingS: 1800, distanceM: 0 },
    ],
  },
}))
const state = { profile: { userId: 'me', displayName: 'Ray', photo: null, ftpW: null, weightKg: null }, friends: [{ userId: 'jax', name: 'Jax', photo: null, ftpW: 250, weightKg: 75, direction: 'friend' }] }
vi.mock('../../community/runtime', () => ({ useCommunity: <T,>(pick: (s: typeof state) => T) => pick(state) }))
vi.mock('./HillBoard', () => ({ HillBoard: () => null }))
vi.mock('../hogbucks/HogBoards', () => ({ HogBoards: () => null }))
vi.mock('../hogbucks/HogsOfTheWeek', () => ({ HogsOfTheWeek: () => null }))
vi.mock('../hogbucks/Flair', () => ({ GoldName: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('../garmin/GarminCredit', () => ({ GarminTotalsCredit: () => null }))
vi.mock('./shared', () => ({ RiderFace: () => null, Empty: ({ title }: { title: string }) => <div>{title}</div> }))

const { BoardsTab } = await import('./BoardsTab')
afterEach(() => cleanup())

const rows = () => screen.getAllByRole('listitem').map((l) => l.textContent)

describe('the Boards tab', () => {
  it('opens on every sport, a runner over a rider who did less', async () => {
    render(<BoardsTab />)
    await waitFor(() => expect(screen.getByTestId('leaderboard')).toBeTruthy())
    expect(rows()[0]).toContain('Ray (you)')
    expect(rows()[0]).toContain('1 run · 1 other')
    expect(screen.queryByRole('tab', { name: 'Distance' })).toBeNull()
  })

  it('ranks one sport by its own numbers, and never keeps one the next sport hasn’t got', async () => {
    render(<BoardsTab />)
    await waitFor(() => expect(screen.getByTestId('leaderboard')).toBeTruthy())
    fireEvent.click(screen.getByRole('radio', { name: 'Ride' }))
    expect(rows()[0]).toContain('Jax')
    fireEvent.click(screen.getByRole('tab', { name: 'FTP W/kg' }))
    expect(rows()[0]).toContain('3.33 W/kg')
    fireEvent.click(screen.getByRole('radio', { name: 'Run' }))
    expect(screen.getByRole('tab', { name: 'Time' }).getAttribute('aria-selected')).toBe('true')
    expect(rows()[0]).toContain('1 run')
    expect(rows()[1]).toContain('0 runs')
  })
})
