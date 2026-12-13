import { describe, expect, it, vi } from 'vitest'

// Your road at runtime: the kv choice, what applies (owned and on), the fans' names, and fireworks for finished work.
const kv = new Map<string, unknown>()
vi.mock('../db/db', () => ({
  db: () => ({
    kv: {
      get: async (key: string) => (kv.has(key) ? { key, value: kv.get(key) } : undefined),
      put: async (row: { key: string; value: unknown }) => void kv.set(row.key, row.value),
    },
  }),
}))
// the coach's view of the workout's steps: step 1 is the work interval
vi.mock('@core/coach/segments', () => ({ workoutSegments: () => (i: number) => ({ hard: i === 1 }) }))

const { BURST_S } = await import('@core/pixel-road')
const { communityStore } = await import('../community/runtime')
const { rideStore } = await import('../stores/ride')
const { hogbucksStore } = await import('./store')
const road = await import('./road')

const own = (...items: string[]) => hogbucksStore.setState({ owned: items.map((item) => ({ item, uses: 0, until: null })) })

describe('Your road at runtime', () => {
  it('keeps the choice in kv, one weather at a time, and draws only what is owned', async () => {
    await road.setRoadPack('road-snow', true)
    await road.setRoadPack('road-fog', true)
    await road.setRoadPack('road-moon', true)
    expect(kv.get(road.ROAD_KEY)).toEqual({ weather: 'road-fog', on: ['road-moon'] })
    own()
    expect(road.roadPacksNow()).toMatchObject({ weather: null, moon: false })
    own('road-fog', 'road-moon', 'road-snow')
    expect(road.roadPacksNow()).toMatchObject({ weather: 'fog', moon: true })
    // the same object every frame until something changes
    expect(road.roadPacksNow()).toBe(road.roadPacksNow())
    await road.setRoadPack('road-moon', false)
    expect(road.roadPacksNow().moon).toBe(false)
  })

  it('holds up friends’ names, never requests, and generic signs with none', () => {
    communityStore.setState({ friends: [] })
    expect(road.crowdNames()).toContain('ALLEZ')
    communityStore.setState({
      friends: [
        { userId: 'a', name: 'Jax Smith', photo: null, ftpW: null, weightKg: null, direction: 'friend', since: 0 },
        { userId: 'b', name: 'Stranger Danger', photo: null, ftpW: null, weightKg: null, direction: 'incoming', since: 0 },
      ],
    })
    expect(road.crowdNames()).toEqual(['JAX'])
  })

  it('lets off fireworks a little over a second apart, never faster, and lets them go once burnt out', () => {
    road.launchFireworks(0)
    road.launchFireworks(500)
    // six bursts, the second show queued after the first; four are still going 5.8 s on
    const ages = road.burstsNow(5_800)
    expect(ages).toHaveLength(4)
    const starts = ages.map((b) => 5_800 - b.ageS * 1000).sort((a, b) => a - b)
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(1_000)
    expect(road.burstsNow(5_800 + (BURST_S + 6) * 1000)).toHaveLength(0)
  })

  it('bursts when a workout’s work interval runs out, only with the pack on', async () => {
    road.startRoadPacks()
    const plan = (segmentIndex: number, segmentRemainingS: number) => ({ segmentIndex, segmentRemainingS, finished: false, timelineRev: 0 }) as never
    const ride = (fireworks: boolean) => {
      own(...(fireworks ? ['road-fireworks'] : []))
      rideStore.setState({ active: true, workout: { plan: {} as never, rev: 0 }, plan: plan(1, 5) })
      rideStore.setState({ plan: plan(1, 0.5) })
      rideStore.setState({ plan: plan(2, 60) })
      rideStore.setState({ active: false, plan: null, workout: null })
    }
    await road.setRoadPack('road-fireworks', true)
    const t = performance.now() + 50
    ride(false)
    expect(road.burstsNow(t + 4_000)).toHaveLength(0)
    ride(true)
    expect(road.burstsNow(t + 4_000).length).toBeGreaterThan(0)
  })
})
