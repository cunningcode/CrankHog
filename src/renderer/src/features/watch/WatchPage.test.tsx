import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Watching in 3D when it can't draw (December 2026: it sat blank): back to the Pixel Road, with a note that says so.

const h = vi.hoisted(() => ({ fail: null as (() => void) | null }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => () => undefined,
  useParams: () => ({ userId: 'bbbbbbbb-0000-4000-8000-00000000000b' }),
}))
vi.mock('../../community/watch-view', async (original) => ({ ...(await original<object>()), startWatching: () => undefined, stopWatching: () => undefined }))
vi.mock('../../community/riding-beside', async (original) => ({ ...(await original<object>()), useFollowRidingBeside: () => undefined }))
vi.mock('../journeys/TileMap', () => ({
  TileMap: ({ onFail }: { onFail: () => void }) => {
    h.fail = onFail
    return <div data-testid="tile-map" />
  },
}))
vi.mock('./WatchedRoad', () => ({ WatchedRoad: () => <div data-testid="watched-road" /> }))
vi.mock('./WatchSky', () => ({ WatchSky: () => null }))
vi.mock('./WatchTray', () => ({ WatchTray: () => null }))
vi.mock('../community/safety', () => ({ SafetyDialogs: () => null, SafetyMenu: () => null }))

const { watchViewStore } = await import('../../community/watch-view')
const { WatchPage } = await import('./WatchPage')

afterEach(cleanup)

describe('watching in 3D', () => {
  it('says when 3D can’t draw, shows the Pixel Road instead, and tries again when asked', async () => {
    watchViewStore.setState({
      status: 'watching',
      tickAt: Date.now(),
      hello: { name: 'Jax', course: { id: 'stelvio', lengthM: 24_000 }, ftpW: 250, share: { power: true, heartRate: true }, steps: null } as never,
      tick: { state: 'riding', m: 1_000, v: 5, e: 600, g: 7, p: 200, c: 85, h: null, rest: null, pos: { m: 1_000, rev: false } } as never,
    })
    render(<WatchPage />)
    expect(screen.getByTestId('watched-road')).toBeTruthy()
    fireEvent.click(screen.getByText('3D'))
    await screen.findByTestId('tile-map')
    expect(screen.queryByTestId('watch-no-3d')).toBeNull()

    act(() => h.fail?.())
    expect(screen.queryByTestId('tile-map')).toBeNull()
    expect(screen.getByTestId('watched-road')).toBeTruthy()
    expect(screen.getByTestId('watch-no-3d').textContent).toContain('The 3D view couldn’t draw')

    fireEvent.click(screen.getByTestId('watch-retry-3d'))
    await screen.findByTestId('tile-map')
    expect(screen.queryByTestId('watch-no-3d')).toBeNull()
  })
})
