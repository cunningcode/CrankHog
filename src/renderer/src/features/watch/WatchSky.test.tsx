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
    render(<WatchSky sky={sky()} scale={2} top={0} bottom={300} labels host={{ wave: vi.fn(), highFive, boot, blocked: vi.fn() }} />)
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
    render(<WatchSky sky={sky()} scale={2} top={0} bottom={300} labels host={{ wave: vi.fn(), highFive: vi.fn(), boot, blocked: vi.fn() }} />)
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

  it('waves at everyone not greeted yet from any cloud, beside the high five', () => {
    const wave = vi.fn()
    render(<WatchSky sky={sky()} scale={2} top={0} bottom={300} labels host={{ wave, highFive: vi.fn(), boot: vi.fn(), blocked: vi.fn() }} />)
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[1]!)
    fireEvent.click(screen.getByTestId('watch-wave'))
    expect(wave).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('watch-wave').textContent).toContain('Waved')
  })

  it('keeps drawing a sky with gifts playing, and offers a watcher no wave', () => {
    const now = Date.now()
    render(
      <WatchSky
        sky={sky({ moments: [{ id: 'g1', kind: 'cowbell', from: dana.id, at: now }], greeted: { [dana.id]: now }, arrived: { [dana.id]: now } })}
        scale={2}
        top={0}
        bottom={300}
        labels
        me={ray.id}
        viewer={{ blocked: vi.fn() }}
      />,
    )
    expect(screen.getAllByTestId('watch-cloud')).toHaveLength(2)
    fireEvent.pointerEnter(screen.getAllByTestId('watch-cloud')[1]!)
    expect(screen.queryByTestId('watch-wave')).toBeNull()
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

  it('sits each watcher in their ride, the ride’s width, with the high five, wave, boot and menu working on every one', () => {
    const rides = (['storm', 'tub', 'blimp', 'ufo', 'throne'] as const).map((ride, i) => ({ id: `${i}`.padStart(8, '0') + '-1111-4111-8111-111111111111', name: `R${i}`, avatar: null, ride, sign: `R${i}` }))
    const highFive = vi.fn()
    const wave = vi.fn()
    const blocked = vi.fn()
    render(<WatchSky sky={{ ...EMPTY_SKY, watchers: rides }} scale={2} top={0} bottom={300} labels host={{ wave, highFive, boot: vi.fn(), blocked }} />)
    const clouds = screen.getAllByTestId('watch-cloud')
    expect(screen.getByRole('img', { name: 'R2, watching from a blimp' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'R4, watching from a floating throne' })).toBeTruthy()
    // the blimp is wider than a cloud, never taller
    const blimp = clouds[2]!
    expect(blimp.style.width).toBe(`${72 * 2}px`)
    expect(blimp.style.height).toBe(`${52 * 2}px`)
    for (const [i, cloud] of clouds.entries()) {
      fireEvent.pointerEnter(cloud)
      fireEvent.click(screen.getByTestId('watch-high-five'))
      expect(highFive).toHaveBeenLastCalledWith(rides[i]!.id)
      fireEvent.click(screen.getByTestId('watch-wave'))
      expect(screen.getByTestId('watch-boot')).toBeTruthy()
      expect(screen.getByRole('button', { name: `Report or block R${i}` })).toBeTruthy()
      fireEvent.pointerLeave(cloud)
      act(() => void vi.advanceTimersByTime(400))
    }
    expect(wave).toHaveBeenCalledTimes(rides.length)
  })

  it('brings a cloud in by its entrance, never over the band’s top, and lands it in place', () => {
    const now = Date.now()
    const rainbow = { ...dana, entrance: 'rainbow' as const }
    render(<WatchSky sky={{ ...EMPTY_SKY, watchers: [rainbow], arrived: { [dana.id]: now } }} scale={2} top={40} bottom={300} labels={false} />)
    const cloud = screen.getAllByTestId('watch-cloud')[0]!
    // a moment in: not there yet (the rainbow arcs out first)
    act(() => void vi.advanceTimersByTime(100))
    expect(Number(cloud.style.opacity)).toBeLessThan(0.5)
    act(() => void vi.advanceTimersByTime(2_100))
    expect(cloud.style.transform).toBe('')
    expect(cloud.style.opacity).toBe('')
    expect(cloud.style.clipPath).toBe('')
  })
})
