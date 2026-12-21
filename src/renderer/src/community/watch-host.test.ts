import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreApi } from 'zustand'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/settings'
import type { WatchHeard } from '@core/community/watch'
import type * as Pets from '../hogbucks/pets'

// The rider's host (watch-host.ts) with its room, the cloud and the coach stood in: friends arriving, waving at them,
// and gifts and pranks landing.

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const D = '44444444-4444-4444-8444-444444444444'

const h = vi.hoisted(() => ({
  listener: null as ((x: WatchHeard) => void) | null,
  ops: [] as unknown[],
  modes: [] as string[],
  /** Each room that said it plays tossed treats. */
  treats: 0,
  /** Full-up toasts for a pet. */
  full: [] as string[],
  said: [] as string[],
  /** The priority each line was spoken at. */
  priorities: [] as number[],
  shaved: 0,
  swapped: [] as (string | null)[],
  sounds: [] as string[],
  /** Dares called off or settled: [id, result]. */
  results: [] as [string, string][],
}))
vi.mock('./watch-link', () => ({
  watchOp: async (op: unknown) => {
    h.ops.push(op)
    return { topic: 'watch:x', refused: null, id: null }
  },
  onWatchHeard: (l: (x: WatchHeard) => void) => {
    h.listener = l
    return () => undefined
  },
}))
vi.mock('./client', () => ({ community: { riderAvatar: async () => null } }))
vi.mock('../hogbucks/client', () => ({
  hogbucksCloud: {
    watchMode: async (m: string) => void h.modes.push(m),
    watchTreats: async () => void h.treats++,
    shaveBlocked: async () => {
      h.shaved++
      return false
    },
    me: async () => null,
    dareResult: async (id: string, r: string) => {
      h.results.push([id, r])
      return { status: r, won: 0, capped: false }
    },
    dareGate: async () => undefined,
  },
}))
vi.mock('../hogbucks/shop', () => ({ refreshShop: async () => undefined, after: async () => undefined, tapKey: () => 'key-00000001' }))
vi.mock('../hogbucks/pets', async (orig) => ({ ...(await orig<typeof Pets>()), fullUp: (pet: string) => void h.full.push(pet) }))
vi.mock('../runtime/composition', () => ({
  getRuntime: () => ({
    coach: {
      speak: (t: string, priority = 0) => {
        h.said.push(t)
        h.priorities.push(priority)
        return true
      },
      swapPersona: (p: { meta: { id: string } } | null) => h.swapped.push(p?.meta.id ?? null),
    },
  }),
}))
vi.mock('../audio/watch-sounds', () => ({ playWatchSound: (s: string) => h.sounds.push(s) }))
vi.mock('../platform/web-profiles', () => ({ profileKey: (k: string) => k }))
vi.mock('../cloud/runtime', async () => {
  const { createStore } = await import('zustand')
  return { cloudStore: createStore(() => ({ status: { signedIn: true } })) }
})
vi.mock('./runtime', async () => {
  const { createStore } = await import('zustand')
  return {
    communityStore: createStore(() => ({
      loaded: true,
      friends: [
        { userId: '11111111-1111-4111-8111-111111111111', name: 'Mia', direction: 'friend' },
        { userId: '22222222-2222-4222-8222-222222222222', name: 'Sam', direction: 'friend' },
        { userId: '33333333-3333-4333-8333-333333333333', name: 'Priya', direction: 'friend' },
        { userId: '44444444-4444-4444-8444-444444444444', name: 'Dana', direction: 'friend' },
      ],
    })),
  }
})
const settings: AppSettings = {
  ...DEFAULT_SETTINGS,
  community: { ...DEFAULT_SETTINGS.community, shareRides: true, sharingPaused: false },
}
vi.mock('../stores/settings', async () => {
  const { createStore } = await import('zustand')
  return { settingsStore: createStore(() => settings) }
})
vi.mock('@core/community/safety', () => ({ agreedToTerms: () => true }))

const { rideStore } = await import('../stores/ride')
const { settingsStore } = await import('../stores/settings')
const { hogbucksStore } = await import('../hogbucks/store')
const { recapStore } = await import('../hogbucks/watch-recap')
const { bannerHeld, CUE_MARGIN_MS, noteShown, NOTE_MS, startWatchHost, waveNow, watchHostStore } = await import('./watch-host')
const { CUE_SHOW_MS } = await import('../stores/ride')
const { GONE_MS, TICK_MS } = await import('@core/community/watch')
const { PACKS } = await import('@core/persona')

const here = (from: string, on = true) => h.listener!({ role: 'rider', signal: { kind: 'here', from, on, first: on } })
const gift = (id: string, from: string, item: string, amount: number) => h.listener!({ role: 'rider', signal: { kind: 'gift', id, from, item, amount } })
const sent = (kind: string) => h.ops.filter((o): o is { op: 'signal'; signal: { kind: string; to?: string[] } } => (o as { op: string }).op === 'signal' && (o as { signal: { kind: string } }).signal.kind === kind)
const flush = () => vi.advanceTimersByTimeAsync(0)
const set = (patch: Partial<AppSettings['community']['watchers']>) =>
  (settingsStore as unknown as StoreApi<AppSettings>).setState((s) => ({ community: { ...s.community, watchers: { ...s.community.watchers, ...patch } } }))

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] })
  startWatchHost({ simulated: false })
})
afterAll(() => vi.useRealTimers())

let ride = 0
beforeEach(async () => {
  // a fresh ride each time: the room opens, nobody's in it
  rideStore.setState({ active: false, rideId: null, snapshot: null })
  await flush()
  h.ops.length = h.modes.length = h.said.length = h.priorities.length = h.swapped.length = h.sounds.length = 0
  h.shaved = 0
  h.results.length = 0
  set({ dares: 'wave', autoWave: false, announce: true, handsFreeWave: true, coastWave: false })
  rideStore.setState({ active: true, rideId: `ride-${++ride}`, snapshot: { state: 'riding', distanceM: 0, movingS: 0, elapsedS: 0 } as never })
  await vi.advanceTimersByTimeAsync(10)
  h.listener!({ role: 'rider', status: 'joined' })
})

describe('their coach on the road', () => {
  const coach = (patch: Partial<AppSettings['coach']>) => (settingsStore as unknown as StoreApi<AppSettings>).setState((s) => ({ coach: { ...s.coach, ...patch } }))
  const lastCoach = async () => {
    await vi.advanceTimersByTimeAsync(TICK_MS)
    return (sent('tick').at(-1)?.signal as unknown as { tick: { coach?: unknown } } | undefined)?.tick.coach
  }

  it('says in every tick which coach rides beside them and where, naming only a coach every build ships', async () => {
    here(A)
    coach({ personaId: 'drill-sergeant', onRoad: 'alongside' })
    expect(await lastCoach()).toEqual({ id: 'drill-sergeant', gap: 0 })
    // a custom coach of their own, or one behind a secret, rides unnamed
    coach({ personaId: 'custom-1234' })
    expect(await lastCoach()).toEqual({ id: null, gap: 0 })
    coach({ personaId: 'clav' })
    expect(await lastCoach()).toEqual({ id: null, gap: 0 })
    // kept off their 3D road, still on their Pixel Road
    coach({ personaId: 'drill-sergeant', onRoad: 'off' })
    expect(await lastCoach()).toEqual({ id: 'drill-sergeant', gap: 0, off3d: true })
    // a friend's coach swap: the swapped coach while it lasts
    const other = PACKS.find((p) => p.meta.id !== 'drill-sergeant' && p.meta.id !== 'clav')!.meta.id
    coach({ onRoad: 'alongside' })
    watchHostStore.setState({ swap: { personaId: other, until: Date.now() + 60_000, by: B } })
    expect(await lastCoach()).toEqual({ id: other, gap: 0 })
    watchHostStore.setState({ swap: null })
    coach({ personaId: DEFAULT_SETTINGS.coach.personaId })
  })
})

describe('friends arriving', () => {
  it('tells the database the rider’s Dares as the room opens, and again when they change', async () => {
    expect(h.modes).toEqual(['wave'])
    set({ dares: 'off' })
    await vi.advanceTimersByTimeAsync(10)
    expect(h.modes).toEqual(['wave', 'off'])
  })

  it('takes the shield down as a ride ends, and keeps one put up before the start', async () => {
    const { setShield, shieldStore } = await import('../hogbucks/shield')
    rideStore.setState({ active: false })
    setShield(true)
    rideStore.setState({ active: true })
    expect(shieldStore.getState().on).toBe(true)
    rideStore.setState({ active: false })
    expect(shieldStore.getState().on).toBe(false)
    rideStore.setState({ active: true })
  })

  it('floats each new cloud in with a chime, a banner and the coach saying who came; bunches within ten seconds', async () => {
    here(A)
    expect(watchHostStore.getState().arrived[A]).toBeDefined()
    expect(watchHostStore.getState().moments.some((m) => m.kind === 'arrive' && m.from === A)).toBe(true)
    expect(watchHostStore.getState().banner?.names).toEqual(['Mia'])
    expect(h.sounds).toContain('chime')
    await vi.advanceTimersByTimeAsync(300)
    expect(h.said).toEqual(['Mia’s watching'])
    here(B)
    await vi.advanceTimersByTimeAsync(1_000)
    here(C)
    expect(watchHostStore.getState().banner?.names).toEqual(['Mia', 'Sam', 'Priya'])
    await vi.advanceTimersByTimeAsync(3_000)
    expect(h.said.at(-1)).toBe('Sam and Priya are watching')
  })

  it('past three, a newcomer only adds to the door’s count', async () => {
    for (const id of [A, B, C]) here(id)
    await vi.advanceTimersByTimeAsync(20_000)
    for (const id of [A, B, C]) here(id)
    const chimes = h.sounds.filter((s) => s === 'chime').length
    here(D)
    expect(watchHostStore.getState().watchers.map((w) => w.id)).toContain(D)
    expect(watchHostStore.getState().banner).toBeNull()
    expect(h.sounds.filter((s) => s === 'chime').length).toBe(chimes)
  })

  it('stays quiet with the coach’s announcements off', async () => {
    set({ announce: false })
    here(A)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(h.said).toEqual([])
  })
})

describe('waving', () => {
  it('greets everyone waiting with one wave: their figure waves, the room hears who, the banner goes', async () => {
    here(A)
    here(B)
    waveNow('button')
    const s = watchHostStore.getState()
    expect(Object.keys(s.greeted).sort()).toEqual([A, B].sort())
    expect(s.moments.some((m) => m.kind === 'wave')).toBe(true)
    expect(s.banner).toBeNull()
    expect(sent('wave').at(-1)?.signal.to?.sort()).toEqual([A, B].sort())
    // nobody new: a second press during the wave does nothing more
    waveNow('key')
    expect(sent('wave')).toHaveLength(1)
  })

  it('waves hands-free on a spin-up only when someone’s waiting', async () => {
    const { liveStore } = await import('../stores/live')
    liveStore.setState({ cadence: 85 })
    await vi.advanceTimersByTimeAsync(12_000)
    liveStore.setState({ cadence: 105 })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(sent('wave')).toHaveLength(0)
    here(A)
    liveStore.setState({ cadence: 85 })
    await vi.advanceTimersByTimeAsync(12_000)
    liveStore.setState({ cadence: 105 })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(sent('wave')).toHaveLength(1)
    expect(sent('wave')[0]!.signal.to).toEqual([A])
  })

  it('greets arrivals for the rider with Auto-wave, once the cloud has landed', async () => {
    set({ autoWave: true })
    here(A)
    expect(sent('wave')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(sent('wave')[0]!.signal.to).toEqual([A])
  })
})

describe('gifts and pranks', () => {
  it('plays each send once as a moment, and remembers who sent what for the recap', async () => {
    here(A)
    gift('aaaaaaaa-0000-4000-8000-000000000001', A, 'prank-cowbell', 5)
    gift('aaaaaaaa-0000-4000-8000-000000000001', A, 'prank-cowbell', 5)
    expect(watchHostStore.getState().moments.filter((m) => m.kind === 'cowbell')).toHaveLength(1)
    expect(h.sounds.filter((s) => s === 'clang')).toHaveLength(1)
    gift('aaaaaaaa-0000-4000-8000-000000000002', A, 'gift-tip', 50)
    expect(recapStore.getState().live?.sends.map((s) => [s.item, s.amount])).toEqual([
      ['prank-cowbell', 5],
      ['gift-tip', 50],
    ])
  })

  it('has the coach pay the compliment, naming the sender, in the banner and at banter’s priority, never as a cue', async () => {
    const { PRIORITY } = await import('@core/persona')
    const cue = { text: 'Next: 3 minutes at 280 W', at: Date.now() }
    rideStore.setState({ cue })
    here(D)
    gift('aaaaaaaa-0000-4000-8000-000000000003', D, 'gift-compliment', 20)
    await vi.advanceTimersByTimeAsync(300)
    expect(watchHostStore.getState().note?.text).toContain('Dana')
    expect(h.said.at(-1)).toContain('Dana')
    expect(h.priorities.at(-1)).toBe(PRIORITY.banter)
    // the workout cue is left as it was, whatever the coach is set to
    expect(rideStore.getState().cue).toBe(cue)
    // while the cue holds the banner the note waits, unseen; its time starts once the banner shows it
    await vi.advanceTimersByTimeAsync(9_000)
    expect(watchHostStore.getState().note?.text).toContain('Dana')
    noteShown()
    await vi.advanceTimersByTimeAsync(NOTE_MS - 1_000)
    expect(watchHostStore.getState().note).not.toBeNull()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(watchHostStore.getState().note).toBeNull()
  })

  it('lets a note nobody ever saw go after a minute', async () => {
    here(D)
    gift('aaaaaaaa-0000-4000-8000-000000000004', D, 'gift-compliment', 20)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(watchHostStore.getState().note).not.toBeNull()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(watchHostStore.getState().note).toBeNull()
  })

  it('says each compliment the database let through at once (it holds them 30 s apart), and swaps each coach it took', async () => {
    here(D)
    gift('aaaaaaaa-0000-4000-8000-000000000101', D, 'gift-compliment', 20)
    expect(h.said.filter((t) => t.includes('Dana') && t !== 'Dana’s watching')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(31_000)
    gift('aaaaaaaa-0000-4000-8000-000000000102', D, 'gift-compliment', 20)
    expect(h.said.filter((t) => t.includes('Dana') && t !== 'Dana’s watching')).toHaveLength(2)
    gift('aaaaaaaa-0000-4000-8000-000000000201', D, 'prank-swap', 80)
    gift('aaaaaaaa-0000-4000-8000-000000000202', D, 'prank-swap', 80)
    expect(h.swapped.filter((x) => x !== null)).toHaveLength(2)
  })

  it('carries a second fog on rather than laying another over it', async () => {
    here(A)
    here(B)
    gift('aaaaaaaa-0000-4000-8000-000000000301', A, 'prank-fog', 40)
    await vi.advanceTimersByTimeAsync(30_000)
    gift('aaaaaaaa-0000-4000-8000-000000000302', B, 'prank-fog', 40)
    const fogs = watchHostStore.getState().moments.filter((m) => m.kind === 'fog')
    expect(fogs).toHaveLength(1)
    // already in, and a full minute's hold from now
    expect(fogs[0]!.from).toBe(B)
    expect(Date.now() - fogs[0]!.at).toBe(2_000)
  })

  it('stops what a blocked sender set going at once, and asks for their mustache to come off free', async () => {
    const { afterBlock } = await import('./watch-host')
    here(A)
    gift('aaaaaaaa-0000-4000-8000-000000000401', A, 'prank-swap', 80)
    gift('aaaaaaaa-0000-4000-8000-000000000402', A, 'prank-chicken', 25)
    expect(watchHostStore.getState().swap?.by).toBe(A)
    afterBlock(A)
    expect(watchHostStore.getState().swap).toBeNull()
    expect(h.swapped.at(-1)).toBeNull()
    expect(watchHostStore.getState().moments.filter((m) => m.from === A)).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2_100)
    expect(h.shaved).toBe(1)
  })

  it('swaps the coach for five minutes, never for the rider’s own, then puts theirs back', async () => {
    here(A)
    gift('aaaaaaaa-0000-4000-8000-000000000004', A, 'prank-swap', 80)
    const swap = watchHostStore.getState().swap
    expect(swap?.personaId).toBeTruthy()
    expect(swap?.personaId).not.toBe(settingsStore.getState().coach.personaId)
    expect(h.swapped.at(-1)).toBe(swap?.personaId)
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 10)
    expect(watchHostStore.getState().swap).toBeNull()
    expect(h.swapped.at(-1)).toBeNull()
  })

  it('draws the mustache on for a day', async () => {
    here(A)
    gift('aaaaaaaa-0000-4000-8000-000000000005', A, 'prank-mustache', 150)
    const m = hogbucksStore.getState().owned.find((o) => o.item === 'prank-mustache')
    expect(m!.until! - Date.now()).toBeGreaterThan(23 * 3_600_000)
  })

  it('plays nothing with Dares off, from a booted watcher, or an item this version doesn’t know', async () => {
    const { boot } = await import('./watch-host')
    here(A)
    set({ dares: 'off' })
    gift('aaaaaaaa-0000-4000-8000-000000000006', A, 'prank-confetti', 15)
    set({ dares: 'wave' })
    gift('aaaaaaaa-0000-4000-8000-000000000007', A, 'prank-unicorn', 99)
    here(B)
    boot(B)
    gift('aaaaaaaa-0000-4000-8000-000000000008', B, 'prank-confetti', 15)
    expect(watchHostStore.getState().moments.filter((m) => m.kind === 'confetti')).toHaveLength(0)
  })
})

describe('Your cloud', () => {
  const hereIn = (from: string, ride: string | null, entrance: string | null, first = true) => h.listener!({ role: 'rider', signal: { kind: 'here', from, on: true, first, ride, entrance } })
  const watcher = (id: string) => watchHostStore.getState().watchers.find((w) => w.id === id)

  it('sits each watcher in what the database says they ride, and brings them in by their entrance', async () => {
    hereIn(A, 'cloud-blimp', 'entrance-rainbow')
    expect(watcher(A)).toMatchObject({ ride: 'blimp', entrance: 'rainbow', sign: 'MIA' })
    expect(watchHostStore.getState().arrived[A]).toBeDefined()
    // a plain cloud, floating in, for someone who has neither (or an item this build doesn't know)
    hereIn(B, 'cloud-unicorn', null)
    expect(watcher(B)).toMatchObject({ ride: null, entrance: null })
  })

  it('changes their ride at their next "here"', async () => {
    hereIn(A, null, null)
    expect(watcher(A)?.ride).toBeNull()
    await vi.advanceTimersByTimeAsync(30_000)
    hereIn(A, 'cloud-throne', null, false)
    expect(watcher(A)?.ride).toBe('throne')
  })

  it('grumbles a little thunder as a storm cloud cheers', async () => {
    hereIn(A, 'cloud-storm', null)
    hereIn(B, null, null)
    h.sounds.length = 0
    h.listener!({ role: 'rider', signal: { kind: 'cheer', id: 'aaaaaaaa-0000-4000-8000-0000000000c1', from: B, body: 'Go', emote: null } })
    expect(h.sounds).not.toContain('rumble')
    h.listener!({ role: 'rider', signal: { kind: 'cheer', id: 'aaaaaaaa-0000-4000-8000-0000000000c2', from: A, body: null, emote: 'fire' } })
    expect(h.sounds).toContain('rumble')
  })

  it('waits for an entrance to land before Auto-wave greets them', async () => {
    set({ autoWave: true })
    hereIn(A, null, 'entrance-parachute')
    await vi.advanceTimersByTimeAsync(1_900)
    expect(sent('wave')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(400)
    expect(sent('wave')[0]!.signal.to).toEqual([A])
  })
})

describe('dares and the room (the ride-safety verification)', () => {
  it('sends a quiet watcher’s waiting dares back once they’re gone from the roster, stakes back', async () => {
    here(D)
    h.listener!({ role: 'rider', signal: { kind: 'dare', id: 'dddddddd-0000-4000-8000-000000000301', from: D, item: 'dare-bolt', stake: 50, double: false, counter: null, capped: false, crowd: [] } as never })
    await flush()
    expect(watchHostStore.getState().dares.line).toHaveLength(1)
    expect(watchHostStore.getState().watchers.map((w) => w.id)).toContain(D)
    // no word from them past GONE_MS (a closed lid, a dropped network): off the sky, and their dare goes back
    await vi.advanceTimersByTimeAsync(GONE_MS + 5_000)
    expect(watchHostStore.getState().watchers.map((w) => w.id)).not.toContain(D)
    expect(watchHostStore.getState().dares.line).toHaveLength(0)
    expect(h.results).toEqual([['dddddddd-0000-4000-8000-000000000301', 'void']])
  })

  it('holds a dare’s warning back a second past a cue’s own time on the banner', () => {
    rideStore.setState({ cue: { text: 'Next: 5 min at 220 W', at: Date.now() - CUE_SHOW_MS - CUE_MARGIN_MS / 2 } })
    expect(bannerHeld()).toBe(true)
    rideStore.setState({ cue: { text: 'Next: 5 min at 220 W', at: Date.now() - CUE_SHOW_MS - CUE_MARGIN_MS - 100 } })
    expect(bannerHeld()).toBe(false)
    rideStore.setState({ cue: null })
  })
})

describe('a treat tossed to the pet', () => {
  const treat = (id: string, from: string, pet: string, fed: number) => h.listener!({ role: 'rider', signal: { kind: 'treat', id, from, pet, fed } })
  const me = { startedAt: 0, balance: 0, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [], ftpPerWatt: 10 }

  it('says the room plays them each time it opens', async () => {
    expect(h.treats).toBeGreaterThan(0)
  })

  it('takes the pet’s count as the database says it, plays the toss once, and says who in the banner and the coach’s voice', async () => {
    hogbucksStore.setState({ me: { ...me, petFed: { goose: 32 } } })
    here(D)
    treat('aaaaaaaa-0000-4000-8000-000000000201', D, 'goose', 33)
    treat('aaaaaaaa-0000-4000-8000-000000000201', D, 'goose', 33)
    expect(hogbucksStore.getState().me?.petFed).toEqual({ goose: 33 })
    expect(watchHostStore.getState().moments.filter((m) => m.kind === 'treat')).toHaveLength(1)
    expect(watchHostStore.getState().note?.text).toBe('Dana tossed your goose a treat · 33 of 50')
    expect(h.said.at(-1)).toBe('Dana tossed your goose a treat.')
    expect(recapStore.getState().live?.sends.at(-1)).toMatchObject({ from: D, item: 'pet-treat' })
    expect(h.full).toEqual([])
  })

  it('names the pet as the rider does, and fills it up after the burp at 50', async () => {
    ;(settingsStore as unknown as StoreApi<AppSettings>).setState((s) => ({ wardrobe: { ...s.wardrobe, petNames: { 'pet.dog': 'Biscuit' } } }))
    hogbucksStore.setState({ me: { ...me, petFed: { dog: 49 } } })
    here(A)
    treat('aaaaaaaa-0000-4000-8000-000000000202', A, 'dog', 50)
    expect(watchHostStore.getState().note?.text).toBe('Mia tossed Biscuit a treat · 50 of 50')
    expect(h.full).toEqual([])
    // after the burp (the act's length), and no later timers of the ride's than that
    await vi.advanceTimersByTimeAsync(4_600)
    expect(h.full).toEqual(['dog'])
  })
})
