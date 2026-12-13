import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OverlayShape } from '@core/control/trainer-controller'
import type { Moment } from '@core/hogbucks/moments'
import { GAP_START_M, OVERLAY_SPARE_MS, SHIFT_DOWN } from '@core/hogbucks/boars'

const h = vi.hoisted(() => ({
  overlays: [] as (OverlayShape | null)[],
  forMs: [] as number[],
  gates: [] as unknown[][],
  results: [] as [string, string][],
  starts: [] as string[],
  desired: 'erg' as 'erg' | 'sim' | 'resistance' | 'idle',
  /** The next pass is refused "Too soon" this many times. */
  tooSoon: 0,
  /** dareStart answers this long after it's asked, ms. */
  startLag: 0,
  state: 'riding',
  guard: 'none' as string,
  watts: 200,
  banner: false,
  kind: 'free',
  quiet: false,
  /** The rider's FTP is the app's stand-in (never set). */
  ftpDefault: false,
  /** The trainer takes Slope commands. */
  takesSim: true,
  sharesPower: true,
}))
vi.mock('../runtime/composition', () => ({
  getRuntime: () => ({
    rides: { session: { kind: h.kind, currentState: h.state, options: { athlete: { ftpW: 250, maxHr: 190, ...(h.ftpDefault ? { ftpDefault: true } : {}) } } } },
    controller: {
      snapshot: { desired: { mode: h.desired, watts: h.watts }, guard: h.guard },
      currentSettings: { intensityPct: 100, ergOffsetW: 0 },
      get takesSim() {
        return h.takesSim
      },
      setOverlay: (o: OverlayShape | null, ms = 0) => {
        h.overlays.push(o)
        h.forMs.push(ms)
      },
    },
  }),
}))
vi.mock('./client', () => ({
  hogbucksCloud: {
    dareGate: async (...a: unknown[]) => void h.gates.push(a),
    dareStart: async (id: string) => {
      h.starts.push(id)
      if (h.startLag) await new Promise((res) => setTimeout(res, h.startLag))
      return Date.now() + 13_000
    },
    boarResult: async (id: string, r: string) => {
      h.results.push([id, `boar:${r}`])
      return { status: r === 'pass' ? 'passed' : r === 'fail' ? 'failed' : r, won: r === 'pass' ? 100 : r === 'fail' ? -100 : 0, capped: false }
    },
    dareResult: async (id: string, r: string) => {
      h.results.push([id, r])
      if (r === 'pass' && h.tooSoon > 0) {
        h.tooSoon--
        throw new Error('Too soon.')
      }
      return { status: r === 'pass' ? 'passed' : r === 'fail' ? 'failed' : r, won: r === 'pass' ? 50 : r === 'fail' ? -50 : 0, capped: false }
    },
    me: async () => null,
  },
}))
vi.mock('../brand/hog/useHogRace', () => ({ hogIsOut: () => true }))
vi.mock('../stores/settings', async () => {
  const { createStore } = await import('zustand')
  const { DEFAULT_SETTINGS } = await import('@shared/settings')
  return { settingsStore: createStore(() => ({ ...DEFAULT_SETTINGS, community: { ...DEFAULT_SETTINGS.community, watchers: { ...DEFAULT_SETTINGS.community.watchers, dares: 'anytime' as const } } })) }
})

const { DareHost, NO_DARES } = await import('./dare-host')
const { liveStore } = await import('../stores/live')
const { rideStore } = await import('../stores/ride')
const { settingsStore } = await import('../stores/settings')

const A = 'aaaaaaaa-0000-4000-8000-00000000000a'
let view = NO_DARES
let moments: Moment[] = []
let signals: { kind: string; phase?: string; won?: number }[] = []
let notes: string[] = []
let said: string[] = []
let ended: { outcome: string; won: number; boar?: unknown }[] = []
let shown: string[] = []
let sounds: string[] = []

const host = () =>
  new DareHost({
    view: () => view,
    setView: (v) => (view = v),
    addMoment: (m) => moments.push(m),
    endMoment: (id, at) => (moments = moments.map((m) => (m.id === id ? { ...m, endAt: at } : m))),
    signal: (s) => signals.push(s as never),
    sound: (s) => void sounds.push(s),
    speak: (t) => said.push(t),
    note: (t) => notes.push(t),
    nameOf: () => 'Dana',
    chain: (fn) => void fn(),
    ended: (d) => ended.push(d),
    bannerHeld: () => h.banner,
    quiet: () => h.quiet,
    show: (t) => shown.push(t),
    sharesPower: () => h.sharesPower,
  })

/** Rides on for `ms`, ticking four times a second at `power` and `cadence`. */
async function ride(d: InstanceType<typeof DareHost>, ms: number, power: number | null = 260, cadence: number | null = 90) {
  for (let t = 0; t < ms; t += 250) {
    liveStore.setState({ power, power3s: power, cadence, hr: 140 } as never)
    await vi.advanceTimersByTimeAsync(250)
    d.tick(Date.now())
  }
}


const boar = (id: string, more: Partial<{ item: string; double: boolean; counter: 'decoy' | null; boar: { size: string; name: string; of?: string; rel?: string } | null; herd: unknown[] }> = {}) =>
  ({ id, from: A, item: 'boar-wild', stake: 100, double: false, counter: null, capped: false, crowd: [], boar: { size: 'wild', name: 'Gary' }, herd: [], ...more }) as never

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] })
  view = NO_DARES
  moments = []
  signals = []
  notes = []
  said = []
  ended = []
  shown = []
  sounds = []
  h.ftpDefault = false
  h.takesSim = true
  h.sharesPower = true
  h.forMs.length = h.overlays.length = h.gates.length = h.results.length = h.starts.length = 0
  h.desired = 'erg'
  h.kind = 'free'
  h.tooSoon = 0
  h.startLag = 0
  h.state = 'riding'
  h.guard = 'none'
  h.watts = 200
  h.banner = false
  h.quiet = false
  ;(settingsStore as unknown as { setState: (p: unknown) => void }).setState((st: { community: { watchers: object } }) => ({ community: { ...st.community, watchers: { ...st.community.watchers, dares: 'anytime', dareBudgetS: 180 } } }))
  rideStore.setState({ active: true, snapshot: { state: 'riding', movingS: 900 } as never, plan: { targetW: 200 } as never })
  liveStore.setState({ power: 200, power3s: 200, cadence: 90, hr: 140, trainer: { ...liveStore.getState().trainer, connected: true, targetW: 200 } } as never)
})

describe('a boar chase', () => {
  it('warns with the boar’s name, hands ERG to Slope for its length, and escapes at the boar’s pace', async () => {
    const d = host()
    d.tick(Date.now())
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000001'), Date.now())
    await ride(d, 300, 225)
    const m = moments.find((x) => x.kind === 'wildboar')!
    expect(m.boar).toEqual({ size: 'wild', name: 'Gary' })
    expect(m.track).toBeDefined()
    // in ERG, told to shift down: the trainer goes to Slope for it
    expect(said[0]).toBe(`Gary the wild boar, from Dana, in 3… 2… 1. ${SHIFT_DOWN}`)
    expect(signals.some((s) => s.kind === 'dare' && s.phase === 'start' && (s as { boar?: unknown }).boar)).toBe(true)
    await ride(d, 3_000, 225)
    // ERG handed to Slope (90 % of FTP: 1.5 %) for the minute, ending by itself just after
    expect(h.overlays.at(-1)).toMatchObject({ ergAs: { mode: 'sim', gradePct: 1.5 } })
    expect(h.forMs.at(-1)).toBeGreaterThan(59_000)
    expect(h.forMs.at(-1)).toBeLessThanOrEqual(60_000 + OVERLAY_SPARE_MS)
    expect(view.live?.words).toMatch(/^Hold 225 W · Gary is 30 m back$/)
    // the room hears the gap about once a second
    await ride(d, 10_000, 225)
    const gaps = signals.filter((s) => s.kind === 'chase')
    expect(gaps.length).toBeGreaterThanOrEqual(9)
    expect(gaps.length).toBeLessThanOrEqual(11)
    expect(m.track!.gapAt(Date.now() + 1_000)).toBeCloseTo(GAP_START_M, 0)
    await ride(d, 51_000, 225)
    expect(h.overlays.at(-1)).toBeNull()
    const end = moments.find((x) => x.kind === 'escaped')!
    expect(end.boar).toEqual({ size: 'wild', name: 'Gary' })
    expect(end.track).toBe(m.track)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(h.results).toEqual([['bbbbbbbb-0000-4000-8000-000000000001', 'boar:pass']])
    expect(notes.at(-1)).toMatch(/^You escaped Gary the wild boar\. 100 Hogbucks\./)
    expect(ended.at(-1)).toMatchObject({ outcome: 'passed', won: 100, boar: { size: 'wild', name: 'Gary' } })
  })

  it('is caught the moment the gap closes: a fail, the collector, and the coach’s roast', async () => {
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000002'), Date.now())
    await ride(d, 3_300, 120)
    await ride(d, 40_000, 120)
    expect(moments.some((x) => x.kind === 'caught')).toBe(true)
    expect(view.live).toBeNull()
    expect(h.overlays.at(-1)).toBeNull()
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)).toEqual(['bbbbbbbb-0000-4000-8000-000000000002', 'boar:fail'])
    expect(moments.some((x) => x.kind === 'collector' && x.amount === 100)).toBe(true)
    expect(notes.at(-1)).toMatch(/100 Hogbucks to Dana\.$/)
  })

  it('runs the Hogfather’s two legs as two overlays, each ending with its own leg', async () => {
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000003', { item: 'boar-father', boar: { size: 'hogfather', name: 'Sir Oinksalot' } }), Date.now())
    await ride(d, 3_300, 300)
    expect(h.overlays.at(-1)).toMatchObject({ ergAs: { mode: 'sim', gradePct: 4.5 } })
    expect(h.forMs.at(-1)).toBeLessThanOrEqual(30_000 + OVERLAY_SPARE_MS)
    await ride(d, 30_000, 300)
    expect(h.overlays.at(-1)).toMatchObject({ ergAs: { mode: 'sim', gradePct: 1.5 } })
    expect(h.forMs.at(-1)).toBeLessThanOrEqual(60_000 + OVERLAY_SPARE_MS)
    expect(h.forMs.at(-1)).toBeGreaterThan(58_000)
  })

  it('calls a chase off for safety when the rider stops, stakes back, and never lets the boar catch them', async () => {
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000009'), Date.now())
    await ride(d, 3_300, 225)
    await ride(d, 4_000, 225)
    // the rider stops dead: no power, no cadence (in trouble, or coasting)
    await ride(d, 6_000, 0, 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(moments.some((x) => x.kind === 'caught')).toBe(false)
    expect(h.results.at(-1)).toEqual(['bbbbbbbb-0000-4000-8000-000000000009', 'boar:void'])
    expect(view.shield?.reason).toBe('safety')
    expect(h.overlays.at(-1)).toBeNull()
  })

  it('leaves the trainer alone on Slope', async () => {
    h.desired = 'sim'
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000004'), Date.now())
    await ride(d, 5_000, 225)
    expect(view.live?.phase).toBe('effort')
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
  })

  it('is called off with stakes back on too few readings, never lost for them', async () => {
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000005', { item: 'boar-piglet', boar: { size: 'piglet', name: 'Kevin' } }), Date.now())
    await ride(d, 3_300, 30)
    // power drops out (a meter gone, cadence still there): the gap holds, and the chase can't be judged
    await ride(d, 46_000, null, 90)
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)).toEqual(['bbbbbbbb-0000-4000-8000-000000000005', 'boar:void'])
    expect(moments.some((x) => x.kind === 'caught')).toBe(false)
  })

  it('plays a bacon decoy the database already settled, stakes back, and never queues it', () => {
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000006', { counter: 'decoy' }), Date.now())
    expect(moments.at(-1)).toMatchObject({ kind: 'decoy', boar: { size: 'wild', name: 'Gary' } })
    expect(ended.at(-1)).toMatchObject({ outcome: 'decoyed', won: 0 })
    expect(view.line).toHaveLength(0)
    expect(notes.at(-1)).toBe('Your bacon decoy sent Gary the wild boar off the road. Stakes back.')
    expect(h.results).toHaveLength(0)
  })

  it('keeps its words to the banner while the coach must be heard', async () => {
    h.quiet = true
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000007'), Date.now())
    await ride(d, 3_300, 120)
    await ride(d, 40_000, 120)
    await vi.advanceTimersByTimeAsync(10)
    expect(said).toHaveLength(0)
    expect(shown.at(-1)).toMatch(/100 Hogbucks to Dana\.$/)
  })

  it('never plays on a stand-in FTP: called off, stakes back, and the tray told why', async () => {
    h.ftpDefault = true
    const d = host()
    d.tick(Date.now())
    const room = signals.filter((s) => s.kind === 'dares').at(-1) as unknown as { dares: { ftp?: boolean; offer: string[] } }
    expect(room.dares.ftp).toBe(false)
    expect(room.dares.offer.some((i) => i.startsWith('boar-') || i === 'dare-bolt' || i === 'dare-wall' || i === 'counter-storm')).toBe(false)
    expect(room.dares.offer).toContain('dare-headwind')
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-00000000000a'), Date.now())
    await ride(d, 3_000, 225)
    await vi.advanceTimersByTimeAsync(10)
    expect(moments.some((x) => x.kind === 'wildboar')).toBe(false)
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
    expect(h.results).toEqual([['bbbbbbbb-0000-4000-8000-00000000000a', 'boar:void']])
    expect(view.line).toHaveLength(0)
  })

  it('never plays in ERG on a trainer that only takes ERG; on Slope it does', async () => {
    h.takesSim = false
    const d = host()
    d.tick(Date.now())
    const room = signals.filter((s) => s.kind === 'dares').at(-1) as unknown as { dares: { sim?: boolean; offer: string[] } }
    expect(room.dares.sim).toBe(false)
    expect(room.dares.offer.some((i) => i.startsWith('boar-'))).toBe(false)
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-00000000000b'), Date.now())
    await ride(d, 3_000, 225)
    await vi.advanceTimersByTimeAsync(10)
    expect(moments.some((x) => x.kind === 'wildboar')).toBe(false)
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
    expect(h.results.at(-1)).toEqual(['bbbbbbbb-0000-4000-8000-00000000000b', 'boar:void'])
    // on Slope the trainer's left alone, so the same trainer takes a chase (and no shift-down line)
    h.desired = 'sim'
    const e = host()
    e.heardDare(boar('bbbbbbbb-0000-4000-8000-00000000000c'), Date.now())
    await ride(e, 4_000, 225)
    expect(moments.some((x) => x.kind === 'wildboar')).toBe(true)
    expect(said.at(-1)).not.toContain(SHIFT_DOWN)
  })

  it('is called off when the rider lowers their budget under it, never left blocking the line', async () => {
    const d = host()
    ;(settingsStore as unknown as { setState: (p: unknown) => void }).setState((st: { community: { watchers: object } }) => ({ community: { ...st.community, watchers: { ...st.community.watchers, dareBudgetS: 30 } } }))
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-00000000000d'), Date.now())
    await ride(d, 1_000, 225)
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results).toEqual([['bbbbbbbb-0000-4000-8000-00000000000d', 'boar:void']])
    expect(view.line).toHaveLength(0)
    expect(moments.some((x) => x.kind === 'wildboar')).toBe(false)
  })

  it('keeps the countdown’s ticks and its call-off lines quiet while the coach must be heard', async () => {
    h.quiet = true
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-00000000000e'), Date.now())
    await ride(d, 3_300, 225)
    expect(view.live?.phase).toBe('effort')
    expect(sounds.filter((s) => s === 'tick' || s === 'snort' || s === 'go')).toHaveLength(0)
    await ride(d, 2_000, 225)
    await ride(d, 6_000, 0, 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(said).toHaveLength(0)
    expect(notes).toHaveLength(0)
    expect(shown.some((t) => /called off for safety/.test(t))).toBe(true)
    // and with the coach free again, three ticks
    h.quiet = false
    sounds = []
    const e = host()
    e.heardDare(boar('bbbbbbbb-0000-4000-8000-00000000000f'), Date.now())
    await ride(e, 3_300, 225)
    expect(sounds.filter((s) => s === 'tick')).toHaveLength(3)
  })

  it('tells the room only how the chase is going when the rider doesn’t share their power', async () => {
    h.sharesPower = false
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000010'), Date.now())
    await ride(d, 3_300, 225)
    await ride(d, 4_000, 225)
    // then falls off the boar's pace: it closes
    await ride(d, 4_000, 120)
    const told = signals.filter((s) => s.kind === 'chase') as unknown as { gap?: number; trend?: string }[]
    expect(told.length).toBeGreaterThanOrEqual(6)
    expect(told.every((s) => s.gap === undefined && s.trend !== undefined)).toBe(true)
    expect(told.slice(0, 3).every((s) => s.trend === 'holding')).toBe(true)
    expect(told.at(-1)!.trend).toBe('closing')
  })

  it('fails when the rider ends it early', async () => {
    const d = host()
    d.heardDare(boar('bbbbbbbb-0000-4000-8000-000000000008'), Date.now())
    await ride(d, 5_000, 225)
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)).toEqual(['bbbbbbbb-0000-4000-8000-000000000008', 'boar:fail'])
    expect(moments.some((x) => x.kind === 'caught')).toBe(true)
  })
})
