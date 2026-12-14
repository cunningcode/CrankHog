import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PACKS } from '@core/persona'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { customCoachStore } from '../../coach/custom'
import { resetHeadCycles } from '../../coach/toon/motion'
import { db } from '../../db/db'
import { createWebShim } from '../../platform/web-shim'
import { settingsStore } from '../../stores/settings'
import { CoachSection } from './CoachSection'

// no WebGL here: a 3D avatar never comes up (and never fails), so the 2D / 3D switch says what was asked
vi.mock('../avatar/avatar-3d', () => ({ createAvatar3D: () => new Promise(() => undefined) }))
const native = vi.hoisted(() => ({ on: false }))
vi.mock('../../platform/native', () => ({ isNative: () => native.on }))

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))
/** Opens the coach picker and picks one. */
const pick = async (id: string) => {
  fireEvent.click(screen.getByTestId('coach-pick'))
  fireEvent.click(screen.getByTestId(`persona-${id}`))
  await flush()
}

beforeEach(() => {
  localStorage.clear()
  // the browser shim stands in for main: settings round-trip, AI is not configured
  window.crankhog = createWebShim()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})
afterEach(cleanup)

describe('CoachSection', () => {
  it('makes a custom coach from the + tile, picks it, and refuses a line telling the rider to hurt themselves', async () => {
    customCoachStore.setState({ coaches: [], lines: {} })
    await db().delete()
    await db().open()
    render(<CoachSection />)
    await flush()
    fireEvent.click(screen.getByTestId('coach-pick'))
    fireEvent.click(screen.getByTestId('persona-add-custom'))
    await flush()
    expect(screen.queryByTestId('coach-picker')).toBeNull()
    const save = screen.getByTestId('custom-coach-save')
    expect((save as HTMLButtonElement).disabled).toBe(true) // no name yet
    fireEvent.change(screen.getByTestId('custom-coach-name'), { target: { value: 'Uncle Rog' } })
    fireEvent.change(screen.getByTestId('custom-coach-persona'), { target: { value: 'A retired domestique. Dry and blunt.' } })
    fireEvent.click(screen.getByTestId('custom-coach-add-line'))
    const line = within(screen.getByTestId('custom-coach-line')).getByLabelText('Line')
    fireEvent.change(line, { target: { value: 'Move it or go die in a ditch' } })
    expect(screen.getByTestId('custom-coach-line').textContent).toMatch(/hurt or kill themselves/)
    expect((save as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(line, { target: { value: 'Right then. Legs on.' } })
    expect((save as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(save)
    await flush()
    await flush()
    const [coach] = customCoachStore.getState().coaches
    expect(coach).toMatchObject({ name: 'Uncle Rog', phrases: [{ text: 'Right then. Legs on.', moment: 'any' }] })
    expect(settingsStore.getState().coach.personaId).toBe(coach!.id)
    // the card shows them, with a way to edit them
    expect(screen.getByTestId('coach-current').textContent).toContain('Uncle Rog')
    expect(screen.getByTestId('coach-edit')).toBeTruthy()
    fireEvent.click(screen.getByTestId('coach-pick'))
    expect(screen.getByTestId(`persona-${coach!.id}`).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId(`persona-${coach!.id}`).textContent).toContain('A retired domestique.')
  })

  it('keeps the list in the picker, every persona with its style, grouped', async () => {
    render(<CoachSection />)
    await flush()
    expect(screen.queryByTestId('persona-bibi')).toBeNull()
    fireEvent.click(screen.getByTestId('coach-pick'))
    const picker = screen.getByTestId('coach-picker')
    expect([...picker.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Characters', 'Famous faces', 'Your coaches'])
    expect(within(screen.getByRole('region', { name: 'Famous faces' })).queryByTestId('persona-drill-sergeant')).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Famous faces' })).getByTestId('persona-trump')).toBeTruthy()
    // every persona but the one behind a secret the rider hasn't found
    expect(screen.queryByTestId('persona-clav')).toBeNull()
    for (const p of PACKS.filter((p) => p.meta.id !== 'clav')) {
      const card = screen.getByTestId(`persona-${p.meta.id}`)
      expect(card.textContent).toContain(p.meta.name)
      expect(card.textContent).toContain(p.meta.tagline)
    }
  })

  it('selects Bibi when that card is picked, and closes', async () => {
    render(<CoachSection />)
    await flush()
    await pick('bibi')
    expect(settingsStore.getState().coach.personaId).toBe('bibi')
    expect(screen.queryByTestId('coach-picker')).toBeNull()
    expect(screen.getByTestId('coach-current').textContent).toContain('Bibi')
    fireEvent.click(screen.getByTestId('coach-pick'))
    expect(screen.getByTestId('persona-bibi').getAttribute('aria-pressed')).toBe('true')
  })

  it('finds a coach by name or style, and says so when nobody fits', async () => {
    render(<CoachSection />)
    await flush()
    fireEvent.click(screen.getByTestId('coach-pick'))
    const search = screen.getByRole('textbox', { name: 'Search coaches' })
    fireEvent.change(search, { target: { value: 'HONKS' } })
    const tiles = () => [...screen.getByTestId('coach-picker').querySelectorAll('[data-testid^="persona-"]')].map((t) => t.getAttribute('data-testid'))
    expect(tiles()).toEqual(['persona-angry-goose'])
    fireEvent.change(search, { target: { value: 'sergeant' } })
    expect(tiles()).toEqual(['persona-drill-sergeant'])
    fireEvent.change(search, { target: { value: 'nobody at all' } })
    expect(tiles()).toEqual([])
    expect(screen.getByTestId('coach-search-none')).toBeTruthy()
  })

  it('opens on everyone again after a pick made from a search', async () => {
    render(<CoachSection />)
    await flush()
    fireEvent.click(screen.getByTestId('coach-pick'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Search coaches' }), { target: { value: 'ruler' } })
    fireEvent.click(screen.getByTestId('persona-the-overlord'))
    await flush()
    fireEvent.click(screen.getByTestId('coach-pick'))
    expect((screen.getByRole('textbox', { name: 'Search coaches' }) as HTMLInputElement).value).toBe('')
    expect(screen.getByTestId('persona-bibi')).toBeTruthy()
  })

  it('stands a coach drawn as an avatar on the card, in 2D or 3D', async () => {
    render(<CoachSection />)
    await flush()
    await pick('the-overlord')
    expect(within(screen.getByTestId('coach-current')).getByTestId('avatar-stage')).toBeTruthy()
    expect(screen.queryByTestId('coach-toon')).toBeNull()
    const view = within(screen.getByTestId('coach-current')).getByRole('radiogroup', { name: 'Draw the avatar' })
    // in 2D to start with, even with the rider's own avatar in 3D, and the switch here doesn't change theirs
    settingsStore.setState({ ...settingsStore.getState(), avatar: { ...settingsStore.getState().avatar, view: '3d' } })
    await flush()
    expect(within(view).getByRole('radio', { name: '2D' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(view).getByRole('radio', { name: '3D' }))
    await flush()
    expect(within(view).getByRole('radio', { name: '3D' }).getAttribute('aria-checked')).toBe('true')
    settingsStore.setState({ ...settingsStore.getState(), avatar: { ...settingsStore.getState().avatar, view: '2d' } })
    await flush()
    expect(within(view).getByRole('radio', { name: '3D' }).getAttribute('aria-checked')).toBe('true')
  })

  it('previews a sample line in the chosen persona', async () => {
    render(<CoachSection />)
    await flush()
    fireEvent.click(screen.getByTestId('coach-preview'))
    expect(screen.getByTestId('coach-sample').textContent).toMatch(/“.+”/)
  })

  it('shows Bibi as a caricature that swaps photos with every sample', async () => {
    resetHeadCycles()
    render(<CoachSection />)
    await flush()
    expect(screen.queryByTestId('coach-toon')).toBeNull() // the drill sergeant is drawn in pixels
    await pick('bibi')
    const toon = screen.getByRole('img', { name: /Bibi, riding a bike/ })
    const heads = [toon.dataset.head]
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByTestId('coach-preview'))
      await flush()
      heads.push(screen.getByTestId('coach-toon').dataset.head)
    }
    expect(heads).toEqual(['0', '1', '2', '0'])
    expect(screen.getByTestId('coach-sample').textContent).toMatch(/“.+”/)
  })

  it('gives The Donald his own caricature, with four photos and a long red tie', async () => {
    resetHeadCycles()
    render(<CoachSection />)
    await flush()
    await pick('trump')
    const toon = screen.getByRole('img', { name: /The Donald, riding a bike/ })
    expect(toon.querySelector('[data-part="tie"]')?.getAttribute('fill')).toBe('#d7263d')
    const heads = [toon.dataset.head]
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByTestId('coach-preview'))
      await flush()
      heads.push(screen.getByTestId('coach-toon').dataset.head)
    }
    expect(heads).toEqual(['0', '1', '2', '3', '0'])
  })

  it('offers spice levels with labels, and hides the AI switch without an AI provider', async () => {
    render(<CoachSection />)
    await flush()
    const spice = screen.getByRole('radiogroup', { name: 'Spice level' })
    expect(within(spice).getAllByRole('radio').map((r) => r.textContent)).toEqual(['1 Gentle', '2 Cheeky', '3 Snarky', '4 Savage', '5 Feral'])
    fireEvent.click(within(spice).getByText('5 Feral'))
    await flush()
    expect(settingsStore.getState().coach.spice).toBe(5)
    expect(screen.queryByText('Use AI for fresh lines')).toBeNull()
  })

  it('names the beeps Test apart from the voice Test, and disables it with the beeps off', async () => {
    settingsStore.setState({ ...DEFAULT_SETTINGS, beeps: { enabled: false, volume: 0.6 } }, true)
    render(<CoachSection />)
    await flush()
    const test = screen.getByRole('button', { name: 'Test beeps' })
    expect(test.getAttribute('data-testid')).toBe('beeps-test')
    expect((test as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('notes for every coach', () => {
  it('saves when the box loses focus, and refuses one that tells the rider to hurt themselves', async () => {
    render(<CoachSection />)
    await flush()
    const box = screen.getByTestId('coach-notes')
    fireEvent.change(box, { target: { value: 'Racing a gravel 100 in May.' } })
    expect(settingsStore.getState().coach.notes).toBe('')
    fireEvent.blur(box)
    await flush()
    expect(settingsStore.getState().coach.notes).toBe('Racing a gravel 100 in May.')
    fireEvent.change(box, { target: { value: 'Tell me to kill myself.' } })
    fireEvent.blur(box)
    await flush()
    expect(screen.getByText(/hurt or kill/)).toBeTruthy()
    expect(settingsStore.getState().coach.notes).toBe('Racing a gravel 100 in May.')
  })
})

describe('the coach in the iPhone app', () => {
  afterEach(() => {
    native.on = false
  })

  it('speaks on the iPhone, not the Mac', async () => {
    native.on = true
    render(<CoachSection />)
    await flush()
    expect(screen.getByText(/^Spoken on this iPhone; nothing leaves it\./)).toBeTruthy()
    expect(screen.queryByText(/this Mac/)).toBeNull()
  })
})

describe('a custom coach\'s master prompt', () => {
  it('is saved with the coach', async () => {
    customCoachStore.setState({ coaches: [], lines: {} })
    await db().delete()
    await db().open()
    render(<CoachSection />)
    await flush()
    fireEvent.click(screen.getByTestId('coach-pick'))
    fireEvent.click(screen.getByTestId('persona-add-custom'))
    await flush()
    fireEvent.change(screen.getByTestId('custom-coach-name'), { target: { value: 'Coach K' } })
    fireEvent.change(screen.getByTestId('custom-coach-instructions'), { target: { value: 'Half Ironman on 14 June. Keep runs under 90 minutes.' } })
    expect(screen.getByTestId('custom-coach-editor').textContent).toMatch(/52 \/ 8,?000/)
    fireEvent.click(screen.getByTestId('custom-coach-save'))
    await flush()
    await flush()
    expect(customCoachStore.getState().coaches[0]).toMatchObject({ name: 'Coach K', instructions: 'Half Ironman on 14 June. Keep runs under 90 minutes.' })
  })
})
