import { beforeEach, describe, expect, it, vi } from 'vitest'

// The pets shelf at runtime: a treat given now and again at the next ride, tricks after finished work intervals.
const cloud = { owned: [] as { item: string; uses: number; until: number | null }[], bought: 0, used: 0, fed: {} as Record<string, number> }
vi.mock('./client', () => ({
  hogbucksCloud: {
    // hogbucks_feed_pet: refused full before anything's spent, else a treat in hand or one bought, and one more
    feedPet: async (pet: string) => {
      if ((cloud.fed[pet] ?? 0) >= 50) throw new Error('Can’t eat another bite.')
      let o = cloud.owned.find((x) => x.item === 'pet-treat')
      if (!o || o.uses <= 0) {
        cloud.bought++
        if (o) o.uses++
        else cloud.owned.push((o = { item: 'pet-treat', uses: 1, until: null }))
      }
      o.uses--
      cloud.used++
      cloud.fed[pet] = (cloud.fed[pet] ?? 0) + 1
      return { pet, fed: cloud.fed[pet] }
    },
    dietPet: async (pet: string) => {
      cloud.fed[pet] = Math.max(0, (cloud.fed[pet] ?? 0) - 1)
      return { pet, fed: cloud.fed[pet] }
    },
    buy: async (item: string) => {
      cloud.bought++
      const o = cloud.owned.find((x) => x.item === item)
      if (o) o.uses++
      else cloud.owned.push({ item, uses: 1, until: null })
      return { price: 50, balance: 0 }
    },
    use: async (item: string) => {
      const o = cloud.owned.find((x) => x.item === item)
      if (!o || o.uses <= 0) return false
      o.uses--
      cloud.used++
      return true
    },
    owned: async () => cloud.owned.map((o) => ({ ...o })),
    prices: async () => [],
    me: async () => null,
    ledger: async () => [],
    shaveBlocked: async () => false,
    myFlair: async () => null,
    roastsBack: async () => 0,
  },
}))
vi.mock('./earn-pass', () => ({ refreshLedger: async () => undefined }))

const { rideStore } = await import('../stores/ride')
const { hogbucksStore } = await import('./store')
const { wardrobeStore } = await import('../wardrobe/store')
const { resolveLook } = await import('@core/wardrobe')
const pets = await import('./pets')

/** The rider with a goose, and a piggy bank the page has read. */
function withGoose(store = wardrobeStore, bank = hogbucksStore): void {
  store.setState({ look: resolveLook({ pet: 'pet.goose' }, '#2456c9') })
  bank.setState({ me: { startedAt: 0, balance: 1000, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [], ftpPerWatt: 10, petFed: {} } })
}

const own = (...items: string[]) => hogbucksStore.setState({ owned: items.map((item) => ({ item, uses: 0, until: null })) })
const snapshot = (movingS: number) => ({ state: 'riding', movingS, distanceM: movingS * 8 }) as never

beforeEach(() => {
  cloud.owned = []
  cloud.bought = 0
  cloud.used = 0
  cloud.fed = {}
  withGoose()
  localStorage.clear()
  pets.petActsStore.setState({ avatar: null, road: null })
})

describe('pet treats', () => {
  it('buy one when there’s none, spend it, play now beside the avatar, and again a few seconds into the next ride', async () => {
    pets.startPetActs()
    own()
    await pets.giveTreat()
    expect(cloud.bought).toBe(1)
    expect(cloud.used).toBe(1)
    expect(pets.avatarPetAct()?.kind).toBe('treat')
    // the next ride: nothing until a few seconds of riding, then the treat, once
    rideStore.setState({ active: true, snapshot: snapshot(1) })
    expect(pets.roadPetAct()).toBeNull()
    rideStore.setState({ snapshot: snapshot(pets.TREAT_AT_S) })
    expect(pets.roadPetAct()?.kind).toBe('treat')
    pets.petActsStore.setState({ road: null })
    rideStore.setState({ snapshot: snapshot(pets.TREAT_AT_S + 5) })
    expect(pets.roadPetAct()).toBeNull()
    rideStore.setState({ active: false, snapshot: null })
    // and not on the ride after
    rideStore.setState({ active: true, snapshot: snapshot(30) })
    expect(pets.roadPetAct()).toBeNull()
    rideStore.setState({ active: false, snapshot: null })
  })

  it('grow the pet a size each, refuse a full one before spending, and shrink it a size on a diet with nothing back', async () => {
    expect(await pets.giveTreat()).toBe(1)
    expect(await pets.giveTreat()).toBe(2)
    expect(hogbucksStore.getState().me?.petFed).toEqual({ goose: 2 })
    expect(await pets.dietPet()).toBe(1)
    expect(hogbucksStore.getState().me?.petFed).toEqual({ goose: 1 })
    expect(cloud.used).toBe(2)
    cloud.fed.goose = 50
    const spent = cloud.used
    await expect(pets.giveTreat()).rejects.toThrow(/another bite/)
    expect(cloud.used).toBe(spent)
  })

  it('say to pick a pet first when there’s none', async () => {
    wardrobeStore.setState({ look: resolveLook({}, '#2456c9') })
    await expect(pets.giveTreat()).rejects.toThrow(/Pick a pet/)
  })

  it('spend one already bought before buying another', async () => {
    cloud.owned = [{ item: 'pet-treat', uses: 2, until: null }]
    hogbucksStore.setState({ owned: [{ item: 'pet-treat', uses: 2, until: null }] })
    await pets.giveTreat()
    expect(cloud.bought).toBe(0)
    expect(cloud.owned[0]!.uses).toBe(1)
  })

  it('end once they’ve played', () => {
    pets.playOnRoad('treat', 1_000)
    expect(pets.roadPetAct(1_500)?.s).toBeCloseTo(0.5)
    expect(pets.roadPetAct(1_000 + 60_000)).toBeNull()
  })
})

describe('a ride on simulated devices', () => {
  it('leaves the waiting treat for a real ride', async () => {
    vi.resetModules()
    const { rideStore: rides } = await import('../stores/ride')
    const sim = await import('./pets')
    sim.startPetActs({ simulated: true })
    const { hogbucksStore: store } = await import('./store')
    const { wardrobeStore: looks } = await import('../wardrobe/store')
    withGoose(looks, store)
    store.setState({ owned: [] })
    await sim.giveTreat()
    rides.setState({ active: true, snapshot: snapshot(30) })
    expect(sim.roadPetAct()).toBeNull()
    rides.setState({ active: false, snapshot: null })
    // still waiting
    expect(Object.values(localStorage).includes('1')).toBe(true)
  })
})

describe('pet tricks', () => {
  it('play at the end of a work interval only with the tricks owned, taking turns', () => {
    own()
    pets.workFinished(1_000)
    expect(pets.roadPetAct(1_100)).toBeNull()
    own('pet-tricks')
    const kinds: string[] = []
    for (let i = 0; i < 4; i++) {
      pets.workFinished(10_000 * i)
      kinds.push(pets.roadPetAct(10_000 * i + 100)!.kind)
    }
    expect(kinds.slice(0, 3).sort()).toEqual(['fetch', 'flip', 'howl'])
    expect(kinds[3]).toBe(kinds[0])
  })
})
