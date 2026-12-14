import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeUnlocks, DEFAULT_OUTFIT, itemById, resolveLook, type Look } from '@core/wardrobe'
import { SHOP } from '@core/hogbucks/shop'
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings, type AppSettingsPatch } from '@shared/settings'
import type * as Settings from '../../stores/settings'
import { settingsStore } from '../../stores/settings'
import { wardrobeStore } from '../../wardrobe/store'
import { hogbucksStore, EMPTY } from '../../hogbucks/store'
import { LockerView, TroughPage } from './WardrobePage'
import { TROUGH_PARTS, type TroughPart } from './trough-search'

/** What the page sent, and the settings main holds: it applies a patch as it arrives, and the page's store only hears back a round trip later. */
const main = vi.hoisted(() => ({ patches: [] as AppSettingsPatch[], settings: null as AppSettings | null }))

vi.mock('../../stores/settings', async (importOriginal) => {
  const actual = await importOriginal<typeof Settings>()
  return {
    ...actual,
    patchSettings: async (p: AppSettingsPatch) => {
      main.patches.push(p)
      const s = mergeSettings(main.settings!, p)
      main.settings = s
      // the round trip
      for (let i = 0; i < 3; i++) await Promise.resolve()
      actual.settingsStore.setState(s, true)
      return s
    },
  }
})
const cloud = vi.hoisted(() => ({ status: { available: true, signedIn: false } }))
const bought = vi.hoisted(() => ({ items: [] as string[] }))
const nav = vi.hoisted(() => ({ to: [] as unknown[], slot: undefined as string | undefined }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => (to: unknown) => void nav.to.push(to), useSearch: () => ({ slot: nav.slot }) }))
vi.mock('../../cloud/runtime', () => ({ useCloud: <T,>(pick: (s: typeof cloud) => T) => pick(cloud) }))
vi.mock('../../hogbucks/shop', () => ({
  buyItem: async (item: string) => void bought.items.push(item),
  refreshShop: async () => undefined,
  tapKey: () => 'key',
  burnHogbucks: async () => undefined,
}))
vi.mock('../../hogbucks/runtime', () => ({ refreshHogbucks: async () => undefined }))
// no canvas or WebGL here
vi.mock('./pixel', () => ({ PixelScene: () => null, PixelSprite: () => null }))
vi.mock('../hogbucks/RoadPreview', () => ({ RoadPreview: () => null }))
vi.mock('../hogbucks/SkyPreview', () => ({ SkyPreview: () => null }))
vi.mock('./rider-live', () => ({ createRidingView: () => new Promise(() => undefined) }))
// the avatar, stood in for: what it's asked to draw
const stage = vi.hoisted(() => ({ look: null as Look | null }))
vi.mock('../avatar/AvatarStage', () => ({
  AvatarStage: ({ look }: { look: Look }) => {
    stage.look = look
    return null
  },
  WavingAvatar: () => null,
}))

/** Three new unlocks, one each under Helmet, Jersey and Pants. */
const FRESH = ['helmet.leather', 'jersey.plain-red', 'pants.plain-grey']

const seen = () => main.patches.filter((p) => p.wardrobe?.seen).map((p) => p.wardrobe!.seen)
/** A part of the equipment screen, by its label (with " (new)" while it has new things not looked at). */
const tab = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}( \\(new\\))?$`) })
const isNew = (name: string) => tab(name).getAttribute('aria-label')!.endsWith('(new)')
/** The Locker, with its part held as the You page holds it in the URL. */
function Locker({ start = 'body' }: { start?: TroughPart }) {
  const [part, setPart] = useState<TroughPart>(start)
  return <LockerView part={part} onPart={setPart} />
}
/** Lets the page's writes, and their round trips, finish. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  vi.useFakeTimers()
  main.patches.length = 0
  main.settings = DEFAULT_SETTINGS
  settingsStore.setState(DEFAULT_SETTINGS, true)
  const unlocks = computeUnlocks({ rides: [], achievements: new Set(['ftp-test']), journeysFinished: 0, secrets: [] })
  wardrobeStore.setState({ data: { rides: [], ftp: [], weightKg: 75, journeysFinishedBy: [], secrets: [] }, unlocks, worn: DEFAULT_OUTFIT, look: resolveLook(DEFAULT_OUTFIT, '#2f6fd6'), fresh: FRESH })
  cloud.status = { available: true, signedIn: false }
  bought.items.length = 0
  nav.to.length = 0
  nav.slot = undefined
  hogbucksStore.setState(EMPTY)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the Locker', () => {
  it('opens on the bike, and counts as seen only the new items in the parts the rider looked at, when they leave', async () => {
    const { unmount } = render(<LockerView part={undefined} onPart={() => undefined} />)
    expect(tab('Bike').getAttribute('aria-pressed')).toBe('true')
    cleanup()
    const { unmount: leave } = render(<Locker />)
    expect(isNew('Jersey')).toBe(true)
    expect(isNew('Helmet')).toBe(true)
    act(() => vi.advanceTimersByTime(600))
    // the body has nothing to earn; nothing is seen until a part with things in it is looked at
    expect(isNew('Helmet')).toBe(true)
    fireEvent.click(tab('Helmet'))
    act(() => vi.advanceTimersByTime(600))
    // the open part has been looked at: its dot goes; the others keep theirs
    expect(isNew('Helmet')).toBe(false)
    expect(isNew('Jersey')).toBe(true)
    // a glance at Pants on the way to Jersey doesn't count
    fireEvent.click(tab('Pants'))
    act(() => vi.advanceTimersByTime(100))
    fireEvent.click(tab('Jersey'))
    act(() => vi.advanceTimersByTime(600))
    await settle()
    expect(seen()).toEqual([])
    leave()
    unmount()
    await settle()
    expect(seen()).toEqual([['helmet.leather', 'jersey.plain-red']])
  })

  it('counts them as seen when the app is put away, and keeps them marked New while the rider is still here', async () => {
    render(<Locker />)
    fireEvent.click(tab('Helmet'))
    act(() => vi.advanceTimersByTime(600))
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    await settle()
    expect(seen()).toEqual([['helmet.leather']])
    // the store no longer counts it (the badge clears), but the tile here still says so
    act(() => wardrobeStore.setState({ fresh: FRESH.slice(1) }))
    expect(document.querySelector('[data-item="helmet.leather"]')!.textContent).toContain('New')
  })

  it("isn't cleared by React's trial unmount in development", async () => {
    const { unmount } = render(
      <StrictMode>
        <Locker />
      </StrictMode>,
    )
    await settle()
    expect(seen()).toEqual([])
    fireEvent.click(tab('Helmet'))
    act(() => vi.advanceTimersByTime(600))
    unmount()
    await settle()
    expect(seen()).toEqual([['helmet.leather']])
  })

  it('never puts the old outfit back when the rider wears something and leaves at once', async () => {
    const { unmount } = render(<Locker />)
    fireEvent.click(tab('Helmet'))
    act(() => vi.advanceTimersByTime(600))
    fireEvent.click(document.querySelector('[data-item="helmet.leather"]')!)
    // gone before the patch has come back
    unmount()
    await settle()
    expect(main.settings!.wardrobe.outfit.helmet).toBe('helmet.leather')
    expect(main.settings!.wardrobe.seen).toEqual(['helmet.leather'])
    // each write sent only its own field
    expect(main.patches.map((p) => Object.keys(p.wardrobe!))).toEqual([['outfit'], ['seen']])
  })

  it('takes the word typed on the page, but not while a dialog is open', async () => {
    render(<Locker />)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    for (const key of 'spqr') fireEvent.keyDown(window, { key })
    await settle()
    expect(main.settings!.wardrobe.secrets).toEqual([])
    dialog.remove()
    for (const key of 'spqr') fireEvent.keyDown(window, { key })
    await settle()
    expect(main.settings!.wardrobe.secrets).toEqual(['spqr'])
    expect(main.patches.map((p) => p.wardrobe)).toEqual([{ secrets: ['spqr'] }])
  })
})

/** The rider bought the BMX in the Trough: the wardrobe opens what's been bought. */
function boughtBmx() {
  const unlocks = computeUnlocks({ rides: [], achievements: new Set(['ftp-test']), journeysFinished: 0, secrets: [], bought: new Set(['bike.bmx']) })
  wardrobeStore.setState({ unlocks, fresh: [] })
}
const me = { startedAt: 0, balance: 5_000, earned: 9_000, earnedYear: 9_000, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [1, 2, 3, 5, 7], ftpPerWatt: 10 }

describe('the new dots', () => {
  it('puts the dot back on a part looked at when something else new turns up in it', () => {
    function Seen() {
      const [part, setPart] = useState<TroughPart>('bike')
      return <LockerView part={part} onPart={setPart} />
    }
    render(<Seen />)
    // the bike looked at, then the helmet
    act(() => void vi.advanceTimersByTime(600))
    fireEvent.click(tab('Helmet'))
    expect(isNew('Bike')).toBe(false)
    // the secret's chariot turns up under Bike
    act(() => wardrobeStore.setState({ fresh: [...FRESH, 'bike.chariot'] }))
    expect(isNew('Bike')).toBe(true)
  })
})

describe('the Locker and the Trough', () => {
  it('keeps what was bought with what was earned, and leaves what is for sale to the Trough', async () => {
    boughtBmx()
    cloud.status = { available: true, signedIn: true }
    render(<Locker start="bike" />)
    const yours = screen.getByRole('region', { name: 'Yours' })
    expect(yours.querySelector('[data-item="bike.bmx"]')!.textContent).toContain('Bought')
    // the penny-farthing is the Trough's until it's bought
    expect(document.querySelector('[data-item="bike.penny"]')).toBeNull()
    fireEvent.click(screen.getByTestId('locker-to-trough'))
    expect(nav.to).toEqual([{ to: '/trough', search: { slot: 'bike' } }])
  })

  it('asks to sign in before it sells anything', () => {
    render(<TroughPage />)
    expect(screen.getByText(/The Trough sells silly things for Hogbucks/)).toBeTruthy()
    expect(screen.queryByTestId('trough')).toBeNull()
  })

  it('tries a bike on, buys it, and puts it on', async () => {
    boughtBmx()
    cloud.status = { available: true, signedIn: true }
    hogbucksStore.setState({ ...EMPTY, me, owned: [{ item: 'bike-bmx', uses: 0, until: null }] })
    render(<TroughPage />)
    // the BMX is the rider's already: tagged Owned, and a tap tries it on here (never off to the Locker), with Equip
    // in the tile's corner and under the rider
    const bmx = document.querySelector('[data-item="bike.bmx"]')!
    expect(bmx.querySelector('[data-testid=trough-owned]')).toBeTruthy()
    expect(bmx.textContent).toContain('Try it on')
    fireEvent.click(bmx)
    expect(nav.to).toEqual([])
    expect(bmx.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('trough-try-on').textContent).toContain('BMX')
    expect(screen.queryByTestId('trough-buy')).toBeNull()
    expect(bmx.querySelector('[data-testid=trough-owned]')).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByTestId('trough-equip-tile'))
    })
    await settle()
    expect(main.settings!.wardrobe.outfit.bike).toBe('bike.bmx')
    // worn (as WardrobeSync would have it): Equip's done, and the way to it in the Locker
    act(() => wardrobeStore.setState({ worn: { ...wardrobeStore.getState().worn, bike: 'bike.bmx' } }))
    expect(screen.queryByTestId('trough-equip-tile')).toBeNull()
    expect(screen.queryByTestId('trough-equip')).toBeNull()
    expect(bmx.textContent).toContain('Wearing')
    fireEvent.click(screen.getByTestId('trough-view-in-locker'))
    expect(nav.to).toEqual([{ to: '/you', search: { tab: 'locker', slot: 'bike' } }])
    // what's worn, tapped, takes off whatever's being tried
    fireEvent.click(bmx)
    expect(screen.queryByTestId('trough-try-on')).toBeNull()
    const penny = document.querySelector('[data-item="bike.penny"]')!
    expect(penny.textContent).toContain('6,000')
    expect(penny.textContent).toContain('1,000 to go')
    const cart = document.querySelector('[data-item="bike.cart"]')!
    fireEvent.click(cart)
    expect(screen.getByTestId('trough-try-on').textContent).toContain('Shopping cart')
    await act(async () => {
      fireEvent.click(screen.getByTestId('trough-buy'))
    })
    await settle()
    expect(bought.items).toEqual(['bike-cart'])
    expect(main.settings!.wardrobe.outfit.bike).toBe('bike.cart')
    // bought: the way to it in the Locker
    fireEvent.click(screen.getByTestId('trough-view-in-locker'))
    expect(nav.to.at(-1)).toEqual({ to: '/you', search: { tab: 'locker', slot: 'bike' } })
    // the next thing tried on gets a card of its own: the BMX, owned and not worn, offers Equip, never the cart's sale
    act(() => wardrobeStore.setState({ worn: { ...wardrobeStore.getState().worn, bike: 'bike.road' } }))
    fireEvent.click(document.querySelector('[data-item="bike.bmx"]')!)
    expect(screen.getByTestId('trough-try-on').textContent).toContain('BMX')
    expect(screen.getByTestId('trough-equip')).toBeTruthy()
    expect(screen.queryByTestId('trough-buy')).toBeNull()
  })

  it('tries things on over the rider’s own body and dressing, never a shop rider’s body they’re wearing', () => {
    cloud.status = { available: true, signedIn: true }
    hogbucksStore.setState({ ...EMPTY, me })
    // wearing a whole rider from the shop, whose body is over theirs in the real look; a friend's mustache on
    const own = { sex: 'female' as const, skin: '#c58c62', hair: '#7a4a21' }
    const real = { ...resolveLook(DEFAULT_OUTFIT, '#2f6fd6', { sex: 'male', skin: '#f2f2f2', hair: '#f2f2f2' }), mustache: true }
    act(() => wardrobeStore.setState({ look: real, body: own, dressing: { petHat: null, petFed: undefined, mustache: true } }))
    render(<TroughPage />)
    expect(stage.look).toBe(real)
    fireEvent.click(document.querySelector('[data-item="bike.cart"]')!)
    expect(stage.look!.bike).toEqual(itemById('bike.cart')!.look)
    expect(stage.look!.body).toEqual(own)
    expect(stage.look!.mustache).toBe(true)
  })

  it('lists everything for a part cheapest first: prices, what it cost, and what riding still takes', () => {
    cloud.status = { available: true, signedIn: true }
    hogbucksStore.setState({ ...EMPTY, me })
    nav.slot = 'hat'
    render(<TroughPage />)
    const tiles = [...document.querySelectorAll('[data-testid=trough] [data-item]')]
    const ids = tiles.map((t) => t.getAttribute('data-item'))
    // the free "no hat" first, the shop's 300 and 400 in order, and the minutes ladder's top last
    expect(ids[0]).toBe('hat.none')
    expect(ids.indexOf('hat.googly')).toBeLessThan(ids.indexOf('hat.duck'))
    expect(ids.at(-1)).toBe('hat.halo')
    // what riding opens is greyed, with the minutes still to ride on its tag
    const halo = tiles.at(-1)!
    expect(halo.querySelector('[data-testid=trough-earn]')!.textContent).toMatch(/min to go$/)
    expect((halo as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows what the rider has off the bike in the Locker, and the rest in the Trough', () => {
    cloud.status = { available: true, signedIn: true }
    hogbucksStore.setState({ ...EMPTY, me, owned: [{ item: 'road-snow', uses: 0, until: null }] })
    const { unmount } = render(<Locker start="road" />)
    expect(screen.getByTestId('locker-item-road-snow')).toBeTruthy()
    expect(screen.queryByTestId('shop-item-road-rain')).toBeNull()
    unmount()
    nav.slot = 'road'
    render(<TroughPage />)
    // the Trough lists it all, the rider's own tagged Owned
    expect(screen.getByTestId('shop-item-road-rain')).toBeTruthy()
    expect(screen.getByTestId('shop-item-road-snow').textContent).toContain('Owned')
  })

  it('shows no secret in any part until it is found, and takes the found ones from the wardrobe alone', () => {
    cloud.status = { available: true, signedIn: true }
    hogbucksStore.setState({ ...EMPTY, me })
    /** Every item the Trough shows, part by part: the wearables' ids and the off-the-bike cards' shop ids. */
    const everything = () => {
      const ids: string[] = []
      for (const part of TROUGH_PARTS) {
        nav.slot = part
        const { unmount } = render(<TroughPage />)
        document.querySelectorAll('[data-item]').forEach((e) => ids.push(e.getAttribute('data-item')!))
        document.querySelectorAll('[data-testid^="shop-item-"]').forEach((e) => ids.push(e.getAttribute('data-testid')!.slice('shop-item-'.length)))
        unmount()
      }
      return ids
    }
    const secret = (id: string) => {
      const worn = itemById(id)
      if (worn) return worn.unlock.kind === 'secret' || worn.secret !== undefined
      return SHOP.find((i) => i.id === id)?.secret !== undefined
    }
    // nothing found: no Roman set, no brainrot set, no Clav
    const none = everything()
    expect(none.length).toBeGreaterThan(50)
    expect(none.filter(secret)).toEqual([])
    // the settings name both, but the wardrobe has left mog out (as WardrobeSync does on the iPhone): still none
    settingsStore.setState({ ...DEFAULT_SETTINGS, wardrobe: { ...DEFAULT_SETTINGS.wardrobe, secrets: ['spqr', 'mog'] } }, true)
    expect(everything().filter((id) => SHOP.find((i) => i.wardrobe === id)?.secret === 'mog' || itemById(id)?.secret === 'mog')).toEqual([])
    // found on the Mac: Clav is for sale
    wardrobeStore.setState({ data: { rides: [], ftp: [], weightKg: 75, journeysFinishedBy: [], secrets: ['mog'] } })
    expect(everything()).toContain('jersey.clav')
  })

  it('tags the egg with the long ride it hatches on once its minutes are in', () => {
    cloud.status = { available: true, signedIn: true }
    hogbucksStore.setState({ ...EMPTY, me })
    // 40,000 minutes in (500 rides of 80), the egg's 30,000 long past, and never a ride of 90 minutes
    const rides = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, startedAt: i * 86_400_000, movingS: 80 * 60, distanceM: 30_000, climbM: 0, kind: 'free', simulated: false, utcOffsetMin: 0 }))
    const unlocks = computeUnlocks({ rides, achievements: new Set(), journeysFinished: 0, secrets: [] })
    wardrobeStore.setState({ unlocks })
    nav.slot = 'pet'
    render(<TroughPage />)
    const egg = document.querySelector('[data-item="pet.hatchling"]')
    expect(egg?.querySelector('[data-testid=trough-earn]')?.textContent).toContain('A 90-min ride')
    // its line from the minutes ladder, as Ray approved it
    expect(egg?.querySelector('[data-testid=item-blurb]')?.textContent).toContain('The egg hatches.')
  })
})
