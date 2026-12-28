import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import type * as Settings from '../../../stores/settings'
import { settingsStore } from '../../../stores/settings'
import { CrewBanner } from './CrewBanner'

let reduced = false
vi.mock('../../../ui/use-reduced-motion', () => ({ useReducedMotion: () => reduced }))

const patched = vi.hoisted(() => [] as unknown[])

// the 3D scene, stood in for (happy-dom has no WebGL): each made is kept, to see what the banner asks of it
interface Fake3D {
  setRiders: ReturnType<typeof vi.fn>
  setHogbucks: ReturnType<typeof vi.fn>
  setNight: ReturnType<typeof vi.fn>
  kick: ReturnType<typeof vi.fn>
  setPaused: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
}
const three = vi.hoisted(() => ({ cantDraw: false, nobodyBuilt: false, made: [] as Fake3D[] }))
vi.mock('./crew-banner-3d', () => ({
  createCrewBanner3D: async () => {
    if (three.cantDraw) throw new Error('no WebGL here')
    const s: Fake3D = {
      setRiders: vi.fn(async () => {
        if (three.nobodyBuilt) throw new Error('no rider on the banner could be built')
      }),
      setHogbucks: vi.fn(),
      setNight: vi.fn(),
      kick: vi.fn(),
      setPaused: vi.fn(),
      dispose: vi.fn(),
    }
    three.made.push(s)
    return s
  },
}))
vi.mock('../../../stores/settings', async (original) => {
  const real = await original<typeof Settings>()
  return {
    ...real,
    patchSettings: vi.fn(async (patch: { avatar?: { view?: '2d' | '3d' } }) => {
      patched.push(patch)
      const s = real.settingsStore.getState()
      real.settingsStore.setState({ ...s, avatar: { ...s.avatar, ...patch.avatar } }, true)
      return real.settingsStore.getState()
    }),
  }
})

const riders = [
  { userId: 'u1', name: 'Ray' },
  { userId: 'u2', name: 'Priya' },
]
const banner = () => render(<CrewBanner name="Lake Placid Crankers" riders={riders} avatars={new Map()} race={null} me="u1" />)
const rider = (name: string) => screen.getByRole('button', { name: `Wave at ${name}` })
const named = () => screen.queryByTestId('crew-banner-name')?.textContent ?? null
const pixelCanvas = () => screen.getByTestId('crew-banner').querySelector(':scope > canvas')!
const layer3d = () => screen.queryByTestId('crew-banner-3d')
const flip = () => screen.getByTestId('crew-banner-view')
const view = (v: '2d' | '3d') => settingsStore.setState({ ...DEFAULT_SETTINGS, avatar: { ...DEFAULT_SETTINGS.avatar, view: v } }, true)

afterEach(async () => {
  cleanup()
  // a scene still on its way when the last test ended lands in `made` after it's cleared, and the next test would read
  // it as its own (it failed CI: a leftover scene in made[0], never the one that test's banner disposed)
  await vi.dynamicImportSettled()
  reduced = false
  patched.length = 0
  three.cantDraw = false
  three.nobodyBuilt = false
  three.made.length = 0
  settingsStore.setState(DEFAULT_SETTINGS, true)
  vi.restoreAllMocks()
})

describe('the crew banner', () => {
  beforeEach(() => {
    view('2d')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('names a crew-mate while they’re pointed at, and the rider as You', () => {
    banner()
    expect(named()).toBeNull()
    fireEvent.pointerEnter(rider('Priya'), { pointerType: 'mouse' })
    expect(named()).toBe('Priya')
    fireEvent.pointerLeave(rider('Priya'))
    expect(named()).toBeNull()
    fireEvent.pointerEnter(rider('yourself'), { pointerType: 'mouse' })
    expect(named()).toBe('You')
  })

  it('keeps a tapped name up for two seconds, and two more from a second tap', () => {
    banner()
    fireEvent.click(rider('Priya'))
    expect(named()).toBe('Priya')
    act(() => vi.advanceTimersByTime(1500))
    fireEvent.click(rider('Priya'))
    act(() => vi.advanceTimersByTime(1500))
    expect(named()).toBe('Priya')
    act(() => vi.advanceTimersByTime(600))
    expect(named()).toBeNull()
  })

  it('names them under Reduce Motion too', () => {
    reduced = true
    banner()
    fireEvent.pointerEnter(rider('Priya'), { pointerType: 'mouse' })
    expect(named()).toBe('Priya')
  })
})

describe('the crew banner’s 2D / 3D switch', () => {
  it('sits small in the corner, named for the other view, and keeps the choice as the avatar’s', () => {
    view('2d')
    banner()
    expect(flip().textContent).toBe('3D')
    expect(flip().getAttribute('aria-label')).toBe('Show the banner in 3D')
    fireEvent.click(flip())
    expect(patched).toEqual([{ avatar: { view: '3d' } }])
  })

  it('stands the crew in 3D once they’re built, the pixels hidden, and draws a wave asked for there too', async () => {
    view('3d')
    banner()
    // the pixel banner stays up while the 3D one comes up
    expect(layer3d()!.className).toContain('invisible')
    expect(pixelCanvas().className).not.toContain('invisible')
    await waitFor(() => expect(layer3d()!.className).not.toContain('invisible'))
    expect(pixelCanvas().className).toContain('invisible')
    expect(flip().textContent).toBe('2D')
    const s = three.made[0]!
    expect(s.setRiders).toHaveBeenCalledTimes(1)
    fireEvent.pointerEnter(rider('Priya'), { pointerType: 'mouse' })
    expect(s.kick).toHaveBeenCalledTimes(1)
    fireEvent.click(rider('Priya'))
    expect(s.kick).toHaveBeenCalledTimes(2)
  })

  it('puts the crew’s Hogbucks on the 3D banner (the crown, what the pot bought, the crew’s colour), and changes them as they change', async () => {
    view('3d')
    const { rerender } = render(<CrewBanner name="Lake Placid Crankers" riders={riders} avatars={new Map()} race={null} me="u1" crowned={['u2']} upgrades={['crew-boar']} colourKey="crew-1" />)
    await waitFor(() => expect(layer3d()!.className).not.toContain('invisible'))
    const s = three.made[0]!
    const first = s.setHogbucks.mock.calls[0]![0] as { crowned: string[]; upgrades: string[]; colour: string }
    expect(first.crowned).toEqual(['u2'])
    expect(first.upgrades).toEqual(['crew-boar'])
    expect(first.colour).toMatch(/^#[0-9a-f]{6}$/)
    const calls = s.setHogbucks.mock.calls.length
    // a new poll of the same crew says nothing new
    rerender(<CrewBanner name="Lake Placid Crankers" riders={riders} avatars={new Map()} race={null} me="u1" crowned={['u2']} upgrades={['crew-boar']} colourKey="crew-1" />)
    expect(s.setHogbucks.mock.calls.length).toBe(calls)
    rerender(<CrewBanner name="Lake Placid Crankers" riders={riders} avatars={new Map()} race={null} me="u1" crowned={['u1']} upgrades={['crew-boar', 'crew-banner']} colourKey="crew-1" />)
    const last = s.setHogbucks.mock.calls.at(-1)![0] as { crowned: string[]; upgrades: string[]; colour: string }
    expect(last.crowned).toEqual(['u1'])
    expect(last.upgrades).toEqual(['crew-boar', 'crew-banner'])
    expect(last.colour).toBe(first.colour)
  })

  it('lets the 3D banner go and puts the pixels back when flipped to 2D', async () => {
    view('3d')
    banner()
    await waitFor(() => expect(layer3d()!.className).not.toContain('invisible'))
    fireEvent.click(flip())
    await waitFor(() => expect(layer3d()).toBeNull())
    // the scene that couldn't stand anyone up is the one let go
    const failed = three.made.filter((s) => s.setRiders.mock.results.length > 0)
    expect(failed).toHaveLength(1)
    expect(failed[0]!.dispose).toHaveBeenCalledTimes(1)
    expect(pixelCanvas().className).not.toContain('invisible')
    // a flip back isn't a failure
    expect(flip().getAttribute('title')).toBe('Show the banner in 3D')
  })

  it('goes back to pixels where the device can’t draw 3D, and offers it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    three.cantDraw = true
    view('3d')
    banner()
    await waitFor(() => expect(layer3d()).toBeNull())
    expect(pixelCanvas().className).not.toContain('invisible')
    expect(flip().textContent).toBe('3D')
    expect(flip().getAttribute('title')).toMatch(/couldn’t draw/)
    // a wave and its name still work in pixels
    fireEvent.pointerEnter(rider('Priya'), { pointerType: 'mouse' })
    expect(named()).toBe('Priya')
    fireEvent.pointerLeave(rider('Priya'))
    act(() => rider('Priya').click())
    expect(named()).toBe('Priya')
  })

  it('goes back to pixels when the 3D banner loses its context once it’s up, and tries 3D again when the page is back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    view('3d')
    banner()
    await waitFor(() => expect(layer3d()!.className).not.toContain('invisible'))
    fireEvent(layer3d()!.querySelector('canvas')!, new Event('webglcontextlost'))
    await waitFor(() => expect(layer3d()).toBeNull())
    expect(three.made[0]!.dispose).toHaveBeenCalledTimes(1)
    expect(pixelCanvas().className).not.toContain('invisible')
    // not "this device can't": it stopped (the iPhone app went to the background, say)
    expect(flip().getAttribute('title')).toMatch(/stopped/)
    expect(flip().getAttribute('title')).not.toMatch(/couldn’t draw/)
    // the page coming back brings the 3D banner back
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(three.made).toHaveLength(2))
    await waitFor(() => expect(layer3d()!.className).not.toContain('invisible'))
    expect(patched).toEqual([])
  })

  it('goes back to pixels when none of the crew could be built, rather than show an empty arch', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    three.nobodyBuilt = true
    view('3d')
    banner()
    // (the 3D layer isn't there before the scene loads either, so wait for the scene it gave up on)
    await waitFor(() => expect(three.made[0]?.dispose).toHaveBeenCalledTimes(1))
    expect(layer3d()).toBeNull()
    expect(pixelCanvas().className).not.toContain('invisible')
    expect(flip().getAttribute('title')).toMatch(/couldn’t draw/)
  })
})
