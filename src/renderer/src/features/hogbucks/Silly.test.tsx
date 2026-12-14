import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as Settings from '../../stores/settings'

// The pets and silly shelves in the shop and on the rider's pages: what each does once it's theirs.
const calls: string[] = []
const cloud = {
  nameSet: vi.fn(async () => calls.push('nameSet')),
  boardBuy: vi.fn(async () => ({ id: 'b', until: Date.now() + 7 * 86_400_000, balance: 0 })),
  boardDown: vi.fn(async () => true),
  boardsMine: vi.fn(async () => [{ id: 'b0', friend: 'f1', friendName: 'Bob', words: 'Slowpoke', until: Date.now() + 86_400_000, up: true }]),
  showcase: vi.fn(async () => ({ toilet: true, statue: null, star: { id: 's1', name: 'Bobstar' }, hill: null })),
  owned: vi.fn(async () => []),
  statueSet: vi.fn(async () => undefined),
  sillyRoad: vi.fn(async () => ({ stars: [], hills: [], statues: [], boards: [] })),
}
vi.mock('../../hogbucks/client', () => ({ hogbucksCloud: cloud }))
const giveTreat = vi.fn(async () => 1)
const dietPet = vi.fn(async () => 0)
vi.mock('../../hogbucks/pets', () => ({ giveTreat: () => giveTreat(), dietPet: () => dietPet(), sentence: (w: string) => (/[.?!]$/u.test(w) ? w : `${w}.`) }))
const buyItem = vi.fn(async () => undefined)
const useItem = vi.fn(async () => true)
vi.mock('../../hogbucks/shop', () => ({ buyItem: (...a: unknown[]) => buyItem(...(a as [])), useItem: (...a: unknown[]) => useItem(...(a as [])), refreshShop: async () => undefined, tapKey: () => 'key-00000001' }))
vi.mock('../../audio/tts', () => ({ speak: () => true }))
const openReport = vi.fn()
vi.mock('../../community/safety', () => ({ openReport: (...a: unknown[]) => openReport(...a) }))
const patchSettings = vi.fn(async (_p: unknown) => undefined)
vi.mock('../../stores/settings', async (orig) => ({ ...(await orig<typeof Settings>()), patchSettings: (p: unknown) => patchSettings(p) }))
vi.mock('../../community/course-outline', () => ({ JOURNEY_CHOICES: [{ id: 'ventoux', name: 'Mont Ventoux', kind: 'drop', lengthM: 43_000 }], builtInCourse: async () => null }))

const { hogbucksStore } = await import('../../hogbucks/store')
const { settingsStore } = await import('../../stores/settings')
const { communityStore } = await import('../../community/runtime')
const { cloudStore } = await import('../../cloud/runtime')
const { sillyStore } = await import('../../hogbucks/silly')
const { wardrobeStore } = await import('../../wardrobe/store')
const { resolveLook } = await import('@core/wardrobe')
const { shopItem } = await import('@core/hogbucks/shop')
const { BoardsOnMyRoad, NamesOnMyRoad, PetShopBits, ShopShelf, SillyPanel } = await import('./Silly')

const own = (...items: string[]) => hogbucksStore.setState({ owned: items.map((item) => ({ item, uses: 0, until: null })), prices: null })
const friends = [{ userId: 'f1', name: 'Bob', photo: null, ftpW: null, weightKg: null, direction: 'friend' as const, since: 0 }]
const rude = 'shpx'.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  calls.length = 0
})

describe('the pets shelf', () => {
  it('shows nothing on the Wardrobe while signed out (or in a build without accounts), as the shop does', () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, signedIn: false } })
    wardrobeStore.setState({ look: resolveLook({ pet: 'pet.dog' }, '#1e59cd') })
    const { container } = render(<PetShopBits />)
    expect(container.innerHTML).toBe('')
  })

  it('gives a treat from the Wardrobe when there’s a pet, and offers the hats once they’re bought', async () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
    own()
    wardrobeStore.setState({ look: resolveLook({ pet: 'pet.dog' }, '#1e59cd') })
    render(<PetShopBits />)
    expect(screen.queryByTestId('pet-hat-picker')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Give a treat for 50/ }))
    await waitFor(() => expect(giveTreat).toHaveBeenCalled())
    expect(await screen.findByRole('status')).toBeTruthy()
    cleanup()
    own('pet-hat')
    render(<PetShopBits />)
    fireEvent.click(screen.getByRole('radio', { name: 'Crown' }))
    await waitFor(() => expect(patchSettings).toHaveBeenCalledWith({ wardrobe: { petHat: 'crown' } }))
  })

  it('says to pick a pet first when there’s none', () => {
    wardrobeStore.setState({ look: resolveLook({}, '#1e59cd') })
    render(<SillyPanel item={shopItem('pet-treat')!} />)
    expect(screen.getByText(/Pick a pet in your Locker first/)).toBeTruthy()
  })

  it('shows how fed the pet is by its name, puts it on a diet, and stops the treats once it’s full', async () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
    own()
    settingsStore.setState({ wardrobe: { ...settingsStore.getState().wardrobe, petNames: { 'pet.goose': 'Biscuit' } } })
    wardrobeStore.setState({ look: resolveLook({ pet: 'pet.goose' }, '#1e59cd') })
    const me = { startedAt: 0, balance: 500, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [], ftpPerWatt: 10 }
    hogbucksStore.setState({ me: { ...me, petFed: { goose: 32 } } })
    render(<PetShopBits />)
    expect(screen.getByTestId('pet-growth').textContent).toContain('Biscuit · 32 of 50 treats')
    fireEvent.click(screen.getByRole('button', { name: 'Put on a diet' }))
    await waitFor(() => expect(dietPet).toHaveBeenCalled())
    cleanup()
    hogbucksStore.setState({ me: { ...me, petFed: { goose: 50 } } })
    render(<PetShopBits />)
    expect(screen.getByRole('button', { name: 'Can’t eat another bite' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByTestId('pet-full').textContent).toMatch(/^Biscuit is full\. /)
    cleanup()
    hogbucksStore.setState({ me: { ...me, petFed: {} } })
    render(<PetShopBits />)
    expect(screen.getByRole('button', { name: 'Put on a diet' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('the silly shelf', () => {
  it('refuses a name with a listed word before it goes up, and saves a fine one', async () => {
    own('star')
    sillyStore.setState({ road: { stars: [], hills: [], statues: [], boards: [] }, at: 1 })
    render(<SillyPanel item={shopItem('star')!} />)
    const input = screen.getByLabelText('Your star’s name')
    fireEvent.change(input, { target: { value: `big ${rude}` } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText("That has a word Community doesn't allow.")).toBeTruthy()
    expect(cloud.nameSet).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '  Annie  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(cloud.nameSet).toHaveBeenCalledWith('star', 'Annie', null, null))
  })

  it('puts a board on a friend’s road with the words, and lists the rider’s boards', async () => {
    own()
    communityStore.setState({ friends })
    render(<SillyPanel item={shopItem('billboard')!} />)
    expect(await screen.findByText(/“Slowpoke” on Bob’s road/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('What it says'), { target: { value: 'Pedal faster' } })
    fireEvent.click(screen.getByTestId('board-buy'))
    await waitFor(() => expect(cloud.boardBuy).toHaveBeenCalledWith('f1', 'Pedal faster', 'key-00000001'))
    fireEvent.click(screen.getByRole('button', { name: 'Take down' }))
    await waitFor(() => expect(cloud.boardDown).toHaveBeenCalledWith('b0'))
  })

  it('says a board needs a friend', () => {
    communityStore.setState({ friends: [] })
    render(<SillyPanel item={shopItem('billboard')!} />)
    expect(screen.getByText(/Add a friend in Community first/)).toBeTruthy()
  })

  it('tosses a coin into the well (buying one first) and the coach reads a fortune', async () => {
    own()
    render(<SillyPanel item={shopItem('well')!} />)
    await act(async () => fireEvent.click(screen.getByTestId('well-toss')))
    await waitFor(() => expect(useItem).toHaveBeenCalledWith('well', 'key-00000001'))
    expect(buyItem).toHaveBeenCalledWith('well', 'key-00000001')
    expect(await screen.findByText(/reads your fortune/)).toBeTruthy()
  })
})

describe('boards friends put on your road', () => {
  it('are listed in Settings to report or take down', async () => {
    sillyStore.setState({ road: { stars: [], hills: [], statues: [], boards: [{ id: 'b9', user: 'f1', words: 'Hi Bob', name: 'Ann', avatar: null, until: Date.now() + 1 }] }, at: 1 })
    render(<BoardsOnMyRoad />)
    expect(screen.getByText('“Hi Bob”')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Report Ann’s billboard' }))
    expect(openReport).toHaveBeenCalledWith(expect.objectContaining({ kind: 'hog_board', id: 'b9', rider: { userId: 'f1', name: 'Ann' } }), expect.any(Function))
    fireEvent.click(screen.getByRole('button', { name: 'Take Ann’s billboard down' }))
    await waitFor(() => expect(cloud.boardDown).toHaveBeenCalledWith('b9'))
    expect(screen.queryByText('“Hi Bob”')).toBeNull()
  })

  it('show nothing when there are none', () => {
    sillyStore.setState({ road: { stars: [], hills: [], statues: [], boards: [] }, at: 1 })
    const { container } = render(<BoardsOnMyRoad />)
    expect(container.innerHTML).toBe('')
  })
})

describe('names friends gave on your road', () => {
  it('are listed in Settings with their owner, each reportable where it’s seen', () => {
    communityStore.setState({ friends })
    sillyStore.setState({
      road: {
        stars: [{ id: 's1', user: 'f1', name: 'Bobstar', mine: false }, { id: 's0', user: 'me', name: 'Mine', mine: true }],
        hills: [{ id: 'h1', user: 'f1', name: 'Mont Bob', course: 'ventoux', climb: 's215', at: 0, mine: false }],
        statues: [],
        boards: [],
      },
      at: 1,
    })
    render(<NamesOnMyRoad />)
    expect(screen.getByText('Bobstar')).toBeTruthy()
    expect(screen.queryByText('Mine')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Report Bob’s hill name' }))
    expect(openReport).toHaveBeenCalledWith(expect.objectContaining({ kind: 'hog_name', id: 'h1', rider: { userId: 'f1', name: 'Bob' } }), expect.any(Function))
  })
})

describe('a profile’s shelf', () => {
  it('shows the toilet and a friend’s star, the name reportable', async () => {
    communityStore.setState({ profile: { userId: 'me' } as never })
    render(<ShopShelf userId="f1" mine={false} name="Bob" look={resolveLook({}, '#1e59cd')} />)
    expect(await screen.findByText('Golden toilet')).toBeTruthy()
    expect(screen.getByText('Bobstar')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Report this name' }))
    expect(openReport).toHaveBeenCalledWith(expect.objectContaining({ kind: 'hog_name', id: 's1' }), expect.any(Function))
  })
})
