import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_SKY, type SkyState } from '../../community/watch-sky'

const { WatchSky, BOOT_HOLD_MS } = await import('./WatchSky')

const ray = { id: '11111111-1111-4111-8111-111111111111', name: 'Ray', avatar: null }
const dana = { id: '22222222-2222-4222-8222-222222222222', name: 'Dana', avatar: null }
const sky = (patch: Partial<SkyState> = {}): SkyState => ({ ...EMPTY_SKY, watchers: [ray, dana], ...patch })

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the sky over a watched ride', () => {
  it('puts each watcher on a cloud, with their cheer over it, and says who you are', () => {
    render(<WatchSky sky={sky({ cheers: [{ id: 'c1', from: dana.id, text: 'Dig in', at: Date.now() }] })} scale={2} top={0} bottom={300} labels={false} me={ray.id} />)
    expect(screen.getAllByTestId('watch-cloud')).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'You, watching from a cloud' })).toBeTruthy()
    expect(screen.getByTestId('watch-bubble').textContent).toBe('Dig in')
    // a watcher's screen offers no high five or boot
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[1]!)
    expect(screen.queryByTestId('watch-host-menu')).toBeNull()
  })

  it('gives the rider a big high five, and a boot only once it has been held', () => {
    const highFive = vi.fn()
    const boot = vi.fn()
    render(<WatchSky sky={sky()} scale={2} top={0} bottom={300} labels host={{ highFive, boot, blocked: vi.fn() }} />)
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[0]!)
    fireEvent.click(screen.getByTestId('watch-high-five'))
    expect(highFive).toHaveBeenCalledWith(ray.id)
    expect(screen.getByTestId('watch-high-five').textContent).toContain('High five sent')

    // a quick press (a wobbly mouse on the bike) never boots anyone
    const button = screen.getByTestId('watch-boot')
    fireEvent.pointerDown(button)
    act(() => void vi.advanceTimersByTime(BOOT_HOLD_MS - 200))
    fireEvent.pointerUp(button)
    act(() => void vi.advanceTimersByTime(BOOT_HOLD_MS))
    expect(boot).not.toHaveBeenCalled()
    // sliding off it lets go too
    fireEvent.pointerDown(button)
    fireEvent.pointerLeave(button)
    act(() => void vi.advanceTimersByTime(BOOT_HOLD_MS * 2))
    expect(boot).not.toHaveBeenCalled()

    // held for the whole second, it does
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[0]!)
    const again = screen.getByTestId('watch-boot')
    fireEvent.pointerDown(again)
    expect(again.dataset.holding).toBe('true')
    act(() => void vi.advanceTimersByTime(BOOT_HOLD_MS))
    expect(boot).toHaveBeenCalledWith(ray.id)
  })

  it('boots from the keyboard only while Space or Enter is held', () => {
    const boot = vi.fn()
    render(<WatchSky sky={sky()} scale={2} top={0} bottom={300} labels host={{ highFive: vi.fn(), boot, blocked: vi.fn() }} />)
    fireEvent.focus(screen.getAllByTestId('watch-cloud')[1]!)
    const button = screen.getByTestId('watch-boot')
    fireEvent.keyDown(button, { key: 'Enter' })
    fireEvent.keyUp(button, { key: 'Enter' })
    act(() => void vi.advanceTimersByTime(BOOT_HOLD_MS * 2))
    expect(boot).not.toHaveBeenCalled()
    fireEvent.keyDown(button, { key: ' ' })
    act(() => void vi.advanceTimersByTime(BOOT_HOLD_MS))
    expect(boot).toHaveBeenCalledWith(dana.id)
  })

  it('draws no more than eight clouds, and counts the rest', () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ id: `${i}`.padStart(8, '0') + '-1111-4111-8111-111111111111', name: `R${i}`, avatar: null }))
    render(<WatchSky sky={{ ...EMPTY_SKY, watchers: many }} scale={1} top={0} bottom={200} labels={false} />)
    expect(screen.getAllByTestId('watch-cloud')).toHaveLength(8)
    expect(screen.getByText('+3 watching')).toBeTruthy()
  })

  it('gives a watcher the "…" on everyone else’s cloud, with the last cheer still reportable after its bubble', () => {
    const blocked = vi.fn()
    const last = { [dana.id]: { id: 'c9', from: dana.id, text: 'Dig in', at: 0 } }
    render(<WatchSky sky={sky({ last })} scale={2} top={0} bottom={300} labels me={ray.id} viewer={{ blocked }} />)
    // their own cloud has no menu
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[0]!)
    expect(screen.queryByTestId('watch-viewer-menu')).toBeNull()
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[1]!)
    expect(screen.getByTestId('watch-viewer-menu')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Choices for Dana' })).toBeTruthy()
  })
})
