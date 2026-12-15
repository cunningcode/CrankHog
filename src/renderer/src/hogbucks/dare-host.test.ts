import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OverlayShape } from '@core/control/trainer-controller'
import type { Moment } from '@core/hogbucks/moments'

const h = vi.hoisted(() => ({
  overlays: [] as (OverlayShape | null)[],
  forMs: [] as number[],
  gates: [] as unknown[][],
  results: [] as [string, string][],
  starts: [] as string[],
  desired: 'erg' as 'erg' | 'sim' | 'resistance' | 'idle',
  /** The next pass is refused "Too soon" this many times. */
  tooSoon: 0,
  /** The next results hit a deadlock this many times. */
  deadlock: 0,
  /** dareStart answers this long after it's asked, ms. */
  startLag: 0,
  /** The next results find the dare's row held elsewhere ("busy") this many times. */
  busy: 0,
  /** The next starts find it held this many times. */
  startBusy: 0,
  state: 'riding',
  guard: 'none' as string,
  /** The controller has a soft start asked for, not yet begun. */
  soft: false,
  /** What the trainer is really commanded (a soft start's ramp). */
  effective: null as { kind: string; watts?: number } | null,
  watts: 200,
  banner: false,
  kind: 'free',
}))
vi.mock('../runtime/composition', () => ({
  getRuntime: () => ({
    rides: { session: { kind: h.kind, currentState: h.state, options: { athlete: { ftpW: 250, maxHr: 190 } } } },
    controller: {
      snapshot: { desired: { mode: h.desired, watts: h.watts }, guard: h.guard, wantsSoftStart: h.soft, effective: h.effective ?? { kind: 'erg', watts: h.watts } },
      currentSettings: { intensityPct: 100, ergOffsetW: 0 },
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
      if (h.startBusy > 0) {
        h.startBusy--
        return 'busy'
      }
      return Date.now() + 13_000
    },
    dareResult: async (id: string, r: string) => {
      h.results.push([id, r])
      if (h.busy > 0) {
        h.busy--
        return { status: 'busy', won: 0, capped: false }
      }
      if (r === 'pass' && h.tooSoon > 0) {
        h.tooSoon--
        throw new Error('Too soon.')
      }
      if (h.deadlock > 0) {
        h.deadlock--
        throw new Error('deadlock detected')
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
let ended: { outcome: string; won: number }[] = []

const host = () =>
  new DareHost({
    view: () => view,
    setView: (v) => (view = v),
    addMoment: (m) => moments.push(m),
    endMoment: (id, at) => (moments = moments.map((m) => (m.id === id ? { ...m, endAt: at } : m))),
    signal: (s) => signals.push(s as never),
    sound: () => undefined,
    speak: (t) => said.push(t),
    note: (t) => notes.push(t),
    nameOf: () => 'Dana',
    chain: (fn) => void fn(),
    ended: (d) => ended.push(d),
    bannerHeld: () => h.banner,
  })

/** Rides on for `ms`, ticking four times a second at `power` and `cadence`. */
async function ride(d: InstanceType<typeof DareHost>, ms: number, power: number | null = 260, cadence: number | null = 90) {
  for (let t = 0; t < ms; t += 250) {
    liveStore.setState({ power, power3s: power, cadence, hr: 140 } as never)
    await vi.advanceTimersByTimeAsync(250)
    d.tick(Date.now())
  }
}

const bolt = (id = 'dddddddd-0000-4000-8000-000000000001', more: Partial<{ double: boolean; counter: 'rod' | 'umbrella' | null; item: string }> = {}) => ({ id, from: A, item: 'dare-bolt', stake: 50, double: false, counter: null, capped: false, crowd: [], ...more })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] })
  view = NO_DARES
  moments = []
  signals = []
  notes = []
  said = []
  ended = []
  h.forMs.length = h.overlays.length = h.gates.length = h.results.length = h.starts.length = 0
  h.desired = 'erg'
  h.kind = 'free'
  h.tooSoon = 0
  h.deadlock = 0
  h.startLag = 0
  h.busy = 0
  h.startBusy = 0
  h.state = 'riding'
  h.guard = 'none'
  h.soft = false
  h.effective = null
  h.watts = 200
  h.banner = false
  ;(settingsStore as unknown as { setState: (p: unknown) => void }).setState((st: { community: { watchers: object } }) => ({ community: { ...st.community, watchers: { ...st.community.watchers, dares: 'anytime' } } }))
  rideStore.setState({ active: true, snapshot: { state: 'riding', movingS: 900 } as never, plan: { targetW: 200 } as never })
  liveStore.setState({ power: 200, power3s: 200, cadence: 90, hr: 140, trainer: { ...liveStore.getState().trainer, connected: true, targetW: 200 } } as never)
})

describe('the bar for staked dares', () => {
  it('tells the room the rider takes them once they have a ride in CrankHog, however little it earned', async () => {
    const { hogbucksStore } = await import('./store')
    hogbucksStore.setState({ me: { balance: 40, earned: 40, rode: true, owed: 0 } as never })
    const d = host()
    d.tick(Date.now())
    expect(d.room()?.staked).toBe(true)
    // no ride yet: gifts and pranks only
    hogbucksStore.setState({ me: { balance: 0, earned: 0, rode: false, owed: 0 } as never })
    d.tick(Date.now())
    expect(d.room()?.staked).toBe(false)
    // not known (a database from before `rode`): the database says
    hogbucksStore.setState({ me: { balance: 0, earned: 0, owed: 0 } as never })
    d.tick(Date.now())
    expect(d.room()?.staked).toBe(true)
  })
})

describe('running a dare', () => {
  it('warns, raises ERG for the effort, judges it and says how it went', async () => {
    const d = host()
    d.tick(Date.now())
    d.heardDare(bolt(), Date.now())
    await ride(d, 300)
    expect(moments.find((m) => m.kind === 'bolt')).toBeTruthy()
    expect(said[0]).toBe('Bolt from Dana in 3… 2… 1.')
    expect(signals.some((s) => s.kind === 'dare' && s.phase === 'start')).toBe(true)
    expect(h.starts).toHaveLength(1)
    await ride(d, 3_000)
    // FTP (250) beats the target + 25 % (250): the trainer holds 250 for ten seconds
    expect(h.overlays.at(-1)).toMatchObject({ ergScale: 1.25, ergFloorW: 250 })
    // laid with its own end: the effort's ten seconds and a little, so the controller takes it off if this never does
    expect(h.forMs.at(-1)).toBeGreaterThan(10_000)
    expect(h.forMs.at(-1)).toBeLessThanOrEqual(11_500)
    expect(view.live?.targetW).toBe(250)
    await ride(d, 10_500)
    expect(h.overlays.at(-1)).toBeNull()
    expect(moments.some((m) => m.kind === 'pass' && m.dare === 'bolt')).toBe(true)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(h.results).toEqual([['dddddddd-0000-4000-8000-000000000001', 'pass']])
    expect(signals.some((s) => s.kind === 'dare' && s.phase === 'pass' && s.won === 50)).toBe(true)
  })

  it('fails a dare the rider ends early, and brings the collector', async () => {
    const d = host()
    d.heardDare(bolt(), Date.now())
    await ride(d, 4_000)
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)?.[1]).toBe('fail')
    expect(h.overlays.at(-1)).toBeNull()
    expect(moments.some((m) => m.kind === 'collector' && m.amount === 50)).toBe(true)
  })

  it('calls it off with stakes back for a pause, a stop or a safety call', async () => {
    for (const how of ['pause', 'stop', 'safety'] as const) {
      h.results.length = 0
      const d = host()
      d.heardDare(bolt(`dddddddd-0000-4000-8000-00000000000${how.length}`), Date.now())
      await ride(d, 4_000)
      if (how === 'pause') {
        // the session itself, never the once-a-second snapshot: a pause lets go at once
        h.state = 'paused'
        d.tick(Date.now())
        h.state = 'riding'
      } else if (how === 'stop') await ride(d, 3_500, 0, 0)
      else d.safety(Date.now())
      await vi.advanceTimersByTimeAsync(10)
      expect(h.results.at(-1)?.[1]).toBe('void')
      expect(h.overlays.at(-1)).toBeNull()
    }
  })

  it('fails a dare being ridden as the ride is saved, and calls the waiting ones off', async () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000011'), Date.now())
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000012', { item: 'dare-mosquito' }), Date.now())
    await ride(d, 4_000)
    d.rideSaving(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results).toEqual([
      ['dddddddd-0000-4000-8000-000000000011', 'fail'],
      ['dddddddd-0000-4000-8000-000000000012', 'void'],
    ])
  })

  it('waits ten seconds for a wave on a double dare, then gives the sender their Hogbucks back', async () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000021', { double: true }), Date.now())
    await ride(d, 500)
    expect(moments.some((m) => m.kind === 'double')).toBe(true)
    expect(h.starts).toHaveLength(0)
    await ride(d, 10_000)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000021', 'declined'])
    // a wave takes the next one
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000022', { double: true }), Date.now())
    await ride(d, 4_500)
    d.onWave('button', Date.now())
    expect(h.starts).toEqual(['dddddddd-0000-4000-8000-000000000022'])
  })

  it('plays a counter the database already settled', () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000031', { counter: 'rod' }), Date.now())
    expect(moments.at(-1)?.kind).toBe('rod')
    expect(ended.at(-1)).toMatchObject({ outcome: 'reflected', won: 50 })
    expect(h.results).toHaveLength(0)
  })
})

const setDares = (mode: string) =>
  (settingsStore as unknown as { setState: (p: unknown) => void }).setState((st: { community: { watchers: object } }) => ({ community: { ...st.community, watchers: { ...st.community.watchers, dares: mode } } }))

describe('the rider’s legs and say-so (the ride-safety review)', () => {
  it('calls off what’s queued and playing the moment Dares go Off or to gifts only', async () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000101'), Date.now())
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000102', { item: 'dare-mosquito' }), Date.now())
    await ride(d, 4_000)
    expect(h.overlays.at(-1)).not.toBeNull()
    setDares('pranks')
    await ride(d, 250)
    expect(h.results.map((r) => r[1]).sort()).toEqual(['void', 'void'])
    expect(h.overlays.at(-1)).toBeNull()
  })

  it('on a safety call, calls off the whole queue and keeps shields up five minutes', async () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000111'), Date.now())
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000112', { item: 'dare-wall' }), Date.now())
    await ride(d, 4_000)
    d.safety(Date.now())
    await ride(d, 500)
    expect(h.results.map((r) => r[1])).toEqual(['void', 'void'])
    expect(view.shield?.reason).toBe('safety')
    expect(h.gates.at(-1)?.[1]).toBe(true)
    // a new one waits under the shield
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000113'), Date.now())
    await ride(d, 10_000)
    expect(h.starts).toEqual(['dddddddd-0000-4000-8000-000000000111'])
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    d.tick(Date.now())
    expect(view.shield?.reason ?? null).not.toBe('safety')
  })

  it('calls a dare off when the ride moves to a new step or mode under it, and never starts one across a step’s end', async () => {
    const d = host()
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 3, segmentRemainingS: 120 } as never })
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000121'), Date.now())
    await ride(d, 4_000)
    rideStore.setState({ plan: { targetW: 290, segmentIndex: 4, segmentRemainingS: 120 } as never })
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000121', 'void'])
    expect(h.overlays.at(-1)).toBeNull()
    // eight seconds left in the step: a 13-second bolt waits
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 5, segmentRemainingS: 8 } as never })
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000122'), Date.now())
    await ride(d, 5_000)
    expect(h.starts).toHaveLength(1)
    // a mode switch (M) under a dare calls it off too
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 6, segmentRemainingS: 300 } as never })
    await ride(d, 500)
    expect(h.starts).toHaveLength(2)
    h.desired = 'sim'
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000122', 'void'])
  })

  it('shields manual ERG over 120 % of FTP, HR-ERG and max efforts', () => {
    const d = host()
    h.watts = 310
    d.tick(Date.now())
    expect(view.shield?.reason).toBe('hard')
    h.watts = 200
    h.desired = 'hr' as never
    d.tick(Date.now())
    expect(view.shield?.reason).toBe('hard')
    h.desired = 'erg'
    rideStore.setState({ plan: { targetW: null, segmentKind: 'maxeffort' } as never })
    d.tick(Date.now())
    expect(view.shield?.reason).toBe('hard')
  })

  it('waits out a soft start, calls a spiral trip off for safety, and judges ERG by what the trainer is commanded', async () => {
    const d = host()
    h.guard = 'soft-start'
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000131'), Date.now())
    await ride(d, 5_000)
    expect(h.starts).toHaveLength(0)
    h.guard = 'none'
    await ride(d, 3_500)
    // the trainer is commanded 240 (the rider's own intensity under the dare's 250): holding exactly that passes
    liveStore.setState({ trainer: { ...liveStore.getState().trainer, targetW: 240 } } as never)
    await ride(d, 11_000, 240)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000131', 'pass'])
    // a spiral trip mid-dare is a safety stop
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000132'), Date.now())
    await ride(d, 9_000)
    h.guard = 'spiral'
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000132', 'void'])
    expect(view.shield?.reason).toBe('safety')
  })

  it('holds a warning back while a cue holds the banner, starts it over, and calls it off past twenty seconds', async () => {
    const d = host()
    h.banner = true
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000141'), Date.now())
    await ride(d, 3_000)
    expect(h.starts).toHaveLength(0)
    h.banner = false
    await ride(d, 1_500)
    expect(h.starts).toHaveLength(1)
    // a cue mid-warning: it waits, then the warning starts over, its whole three seconds again
    h.banner = true
    await ride(d, 2_000)
    h.banner = false
    await ride(d, 2_500)
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
    await ride(d, 1_000)
    expect(h.overlays.at(-1)).not.toBeNull()
    // held past twenty seconds: off
    d.endDare(Date.now())
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000142'), Date.now())
    await ride(d, 4_500)
    h.banner = true
    await ride(d, 21_000)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000142', 'void'])
  })

  it('makes the tailwind only a picture under gifts only, and when a shield is up', async () => {
    setDares('pranks')
    const d = host()
    d.heardDare({ ...bolt('dddddddd-0000-4000-8000-000000000151'), item: 'gift-tailwind', stake: 30 }, Date.now())
    await ride(d, 2_000)
    expect(h.starts).toHaveLength(1)
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
  })

  it('calls off a booted or departed watcher’s dares, and a dare only warned of as the ride ends is no fail', async () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000161'), Date.now())
    d.heardDare({ ...bolt('dddddddd-0000-4000-8000-000000000162'), from: 'bbbbbbbb-0000-4000-8000-000000000002' }, Date.now())
    await ride(d, 500)
    d.callOffFrom(A, Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results).toEqual([['dddddddd-0000-4000-8000-000000000161', 'void']])
    await ride(d, 5_000)
    // in its warning as the ride is saved: nothing was ridden, so nothing is lost
    expect(view.live?.phase).toBe('warn')
    d.rideSaving(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000162', 'void'])
    expect(d.busy()).toBe(false)
  })
})

describe('the way out that isn’t a fail', () => {
  it('calls a dare off, stakes back, when shields go up in its warning; once it’s under way they only hold back the rest', async () => {
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000171'), Date.now())
    await ride(d, 1_000)
    expect(view.live?.phase).toBe('warn')
    d.toggleShield(Date.now())
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000171', 'void'])
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
    d.toggleShield(Date.now())
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000172'), Date.now())
    await ride(d, 4_500 + 3_500)
    expect(view.live?.phase).toBe('effort')
    d.toggleShield(Date.now())
    await ride(d, 500)
    expect(view.live?.entry.id).toBe('dddddddd-0000-4000-8000-000000000172')
  })
})

describe('saying how it went', () => {
  it('waits for the database’s end before saying a pass, and says it again once after "Too soon"', async () => {
    h.startLag = 2_000
    h.tooSoon = 1
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000051'), Date.now())
    await ride(d, 13_500)
    // our end has come, but the database heard the start two seconds late: nothing said yet
    await vi.advanceTimersByTimeAsync(1_300)
    expect(h.results).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(h.results).toEqual([['dddddddd-0000-4000-8000-000000000051', 'pass']])
    // refused as too soon, it goes again a moment later, and only once
    await vi.advanceTimersByTimeAsync(1_600)
    expect(h.results.map((r) => r[1])).toEqual(['pass', 'pass'])
    expect(signals.some((s) => s.kind === 'dare' && s.phase === 'pass')).toBe(true)
  })

  it('says a result once more after a deadlock, so a real fail isn’t lost', async () => {
    h.deadlock = 1
    const d = host()
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000052'), Date.now())
    await ride(d, 5_000)
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.map((r) => r[1])).toEqual(['fail'])
    await vi.advanceTimersByTimeAsync(1_600)
    expect(h.results.map((r) => r[1])).toEqual(['fail', 'fail'])
    expect(signals.some((sig) => sig.kind === 'dare' && sig.phase === 'fail')).toBe(true)
  })

  it('fails a storm ended early: the bolts ridden as they went, the rest failed', async () => {
    const d = host()
    d.heardDare({ id: 'dddddddd-0000-4000-8000-000000000061', from: null, item: 'counter-storm', stake: 200, double: false, counter: null, capped: false, crowd: [A] }, Date.now())
    // the gathering (3 s), then the first bolt's ten seconds at 260 W against FTP 250
    await ride(d, 3_000 + 15_500)
    d.endDare(Date.now())
    // said once the database's clock has the ridden bolt over too (a moment after ours), not at once
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(h.results.at(-1)).toEqual(['dddddddd-0000-4000-8000-000000000061', 'pff'])
  })

  it('calls a storm off when a ridden bolt had no readings: missing is not zero', async () => {
    const d = host()
    d.heardDare({ id: 'dddddddd-0000-4000-8000-000000000062', from: null, item: 'counter-storm', stake: 200, double: false, counter: null, capped: false, crowd: [A] }, Date.now())
    await ride(d, 3_000 + 4_500)
    // the first bolt: power gone (a meter asleep) but the legs still turning, so it's no stop
    for (let t = 0; t < 11_000; t += 250) {
      liveStore.setState({ power: null, power3s: null, cadence: 90, hr: 140 } as never)
      await vi.advanceTimersByTimeAsync(250)
      d.tick(Date.now())
    }
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)?.[1]).toBe('void')
    // and the rider is told why
    expect(notes.some((n) => n.includes('storm is off'))).toBe(true)
    expect(view.shield?.reason ?? null).not.toBe('safety')
  })
})

describe('what the database is told', () => {
  it('opens After I wave with a wave of the rider’s own (never Auto-wave), and says shields', async () => {
    ;(settingsStore as unknown as { setState: (p: unknown) => void }).setState((s: { community: { watchers: object } }) => ({ community: { ...s.community, watchers: { ...s.community.watchers, dares: 'wave' } } }))
    const d = host()
    d.tick(Date.now())
    expect(h.gates.at(-1)?.[0]).toBe(false)
    d.onWave('auto', Date.now())
    d.tick(Date.now())
    expect(h.gates.at(-1)?.[0]).toBe(false)
    // a spin-up that greeted nobody (a cadence drill) is no say-so
    d.onWave('hands-free', Date.now(), false)
    d.tick(Date.now())
    expect(h.gates.at(-1)?.[0]).toBe(false)
    d.onWave('hands-free', Date.now(), true)
    d.tick(Date.now())
    expect(h.gates.at(-1)?.[0]).toBe(true)
    d.toggleShield(Date.now())
    d.tick(Date.now())
    expect(h.gates.at(-1)?.[1]).toBe(true)
    expect(view.shield?.reason).toBe('manual')
    // in ERG the paparazzi isn't offered; in an FTP test nothing is
    expect(h.gates.at(-1)?.[3]).not.toContain('dare-paparazzi')
    h.kind = 'ftp-test'
    d.tick(Date.now())
    expect(h.gates.at(-1)?.[3]).toEqual([])
    ;(settingsStore as unknown as { setState: (p: unknown) => void }).setState((s: { community: { watchers: object } }) => ({ community: { ...s.community, watchers: { ...s.community.watchers, dares: 'anytime' } } }))
  })

  it('keeps a waiting dare waiting while shields are up', async () => {
    const d = host()
    d.toggleShield(Date.now())
    d.heardDare(bolt('dddddddd-0000-4000-8000-000000000041'), Date.now())
    await ride(d, 6_000)
    expect(h.starts).toHaveLength(0)
    expect(view.line).toHaveLength(1)
    d.toggleShield(Date.now())
    await ride(d, 500)
    expect(h.starts).toEqual(['dddddddd-0000-4000-8000-000000000041'])
  })
})

describe('the ride-safety verification', () => {
  const id = (n: number) => `dddddddd-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`

  it('never starts a dare while a soft start is asked for or ramping, calls one off that would start into one, and judges by the ramp', async () => {
    const d = host()
    // asked for (the guard not up yet, a tick away): nothing starts
    h.soft = true
    d.heardDare(bolt(id(1)), Date.now())
    await ride(d, 5_000)
    expect(h.starts).toHaveLength(0)
    h.soft = false
    await ride(d, 500)
    expect(h.starts).toEqual([id(1)])
    // a soft start up in the warning: the effort can't be ridden fairly, so it's off before any load goes on
    h.guard = 'soft-start'
    await ride(d, 3_000)
    expect(h.results.at(-1)).toEqual([id(1), 'void'])
    expect(notes.some((n) => n.includes('still settling'))).toBe(true)
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
    // under way when a soft start comes up: judged by what the trainer is really commanded (180 on the ramp, not 250)
    h.guard = 'none'
    d.heardDare(bolt(id(2)), Date.now())
    await ride(d, 4_000 + 3_500)
    expect(view.live?.phase).toBe('effort')
    h.guard = 'soft-start'
    h.effective = { kind: 'erg', watts: 180 }
    liveStore.setState({ trainer: { ...liveStore.getState().trainer, targetW: 250 } } as never)
    await ride(d, 11_000, 185)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(h.results.at(-1)).toEqual([id(2), 'pass'])
  })

  it('counts a double’s ten seconds against the step, checks the step again as it’s taken or started over, and calls it off once the step would end first', async () => {
    const d = host()
    // 20 s left: a 13-second bolt fits, but not with ten seconds to answer a double first
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 1, segmentRemainingS: 20 } as never })
    d.heardDare(bolt(id(11), { double: true }), Date.now())
    await ride(d, 5_000)
    expect(moments.some((m) => m.kind === 'double')).toBe(false)
    // more time: offered; the step shortens while it waits for the wave, so taking it finds no room and it goes back
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 1, segmentRemainingS: 60 } as never })
    await ride(d, 500)
    expect(moments.some((m) => m.kind === 'double')).toBe(true)
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 1, segmentRemainingS: 12 } as never })
    d.onWave('button', Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)).toEqual([id(11), 'declined'])
    expect(h.starts).toHaveLength(0)
    // a warning held by a cue starts over only with room left
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 2, segmentRemainingS: 120 } as never })
    d.heardDare(bolt(id(12)), Date.now())
    await ride(d, 4_500)
    expect(view.live?.phase).toBe('warn')
    h.banner = true
    await ride(d, 1_000)
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 2, segmentRemainingS: 10 } as never })
    h.banner = false
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual([id(12), 'void'])
    expect(h.overlays.filter((o) => o !== null)).toHaveLength(0)
    // under way, the step's time left falls under what's left of the dare (the workout skipped ahead): off at once
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 3, segmentRemainingS: 120 } as never })
    d.heardDare(bolt(id(13)), Date.now())
    await ride(d, 4_000 + 4_000)
    expect(view.live?.phase).toBe('effort')
    rideStore.setState({ plan: { targetW: 200, segmentIndex: 3, segmentRemainingS: 4 } as never })
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual([id(13), 'void'])
    expect(h.overlays.at(-1)).toBeNull()
    expect(notes.some((n) => n.includes('step ends before the dare'))).toBe(true)
  })

  it('makes a stop or a pause under a dare’s load a safety call, but a stop in the warning only calls it off', async () => {
    for (const how of ['stop', 'pause'] as const) {
      const d = host()
      d.heardDare(bolt(id(how === 'stop' ? 21 : 22)), Date.now())
      d.heardDare(bolt(id(how === 'stop' ? 23 : 24), { item: 'dare-wall' }), Date.now())
      await ride(d, 4_000)
      if (how === 'stop') await ride(d, 3_500, 0, 0)
      else {
        h.state = 'paused'
        d.tick(Date.now())
        h.state = 'riding'
      }
      await vi.advanceTimersByTimeAsync(10)
      // the queue off too, and shields up a while
      expect(h.results.slice(-2).map((r) => r[1])).toEqual(['void', 'void'])
      expect(view.shield?.reason).toBe('safety')
    }
    // in the warning, before any load: off, no safety shield
    const d = host()
    d.heardDare(bolt(id(25)), Date.now())
    await ride(d, 1_000)
    h.state = 'paused'
    d.tick(Date.now())
    h.state = 'riding'
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results.at(-1)).toEqual([id(25), 'void'])
    expect(view.shield?.reason ?? null).not.toBe('safety')
  })

  it('raises shields when the trainer lets go with only a queue (or a double’s offer) waiting', async () => {
    const d = host()
    h.banner = true
    d.heardDare(bolt(id(31)), Date.now())
    await ride(d, 500)
    h.guard = 'spiral'
    await ride(d, 250)
    expect(h.results.at(-1)).toEqual([id(31), 'void'])
    expect(view.shield?.reason).toBe('safety')
    expect(d.busy()).toBe(false)
    // a double waiting for its wave is called off the same way
    const e = host()
    h.guard = 'none'
    h.banner = false
    e.heardDare(bolt(id(32), { double: true }), Date.now())
    await ride(e, 500)
    expect(moments.some((m) => m.kind === 'double')).toBe(true)
    h.guard = 'spiral'
    await ride(e, 250)
    expect(h.results.at(-1)).toEqual([id(32), 'declined'])
    expect(view.shield?.reason).toBe('safety')
  })

  it('calls off only the waiting dares of a watcher gone quiet; the one under way plays on', async () => {
    const d = host()
    d.heardDare(bolt(id(41)), Date.now())
    d.heardDare(bolt(id(42), { item: 'dare-wall' }), Date.now())
    await ride(d, 4_000)
    d.callOffFrom(A, Date.now(), true)
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results).toEqual([[id(42), 'void']])
    expect(view.live?.entry.id).toBe(id(41))
    expect(view.line).toHaveLength(0)
  })

  it('says the 3-2-1 again when a cue makes the warning start over', async () => {
    const d = host()
    d.heardDare(bolt(id(51)), Date.now())
    await ride(d, 1_000)
    h.banner = true
    await ride(d, 1_000)
    h.banner = false
    await ride(d, 250)
    expect(said.filter((t) => t === 'Bolt from Dana in 3… 2… 1.')).toHaveLength(2)
  })

  it('holds staked dares, after a switch to After I wave, until the rider waves', async () => {
    const d = host()
    h.banner = true
    d.heardDare(bolt(id(61)), Date.now())
    await ride(d, 500)
    setDares('wave')
    h.banner = false
    await ride(d, 5_000)
    expect(h.starts).toHaveLength(0)
    expect(view.line).toHaveLength(1)
    d.onWave('key', Date.now())
    await ride(d, 500)
    expect(h.starts).toEqual([id(61)])
    setDares('anytime')
  })

  it('merges a shield pressed under a safety shield into it, and keeps a safety shield over a new ride', async () => {
    const d = host()
    d.safety(Date.now())
    d.toggleShield(Date.now())
    expect(notes.at(-1)).toContain('already up')
    d.reset()
    d.tick(Date.now())
    expect(view.shield?.reason).toBe('safety')
    // once its time is up, nothing pressed under it is left behind
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000)
    d.tick(Date.now())
    expect(view.shield).toBeNull()
  })
})

describe('a dare’s row held elsewhere (busy)', () => {
  const id = (n: number) => `dddddddd-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`

  it('says a result once more when the database finds the row busy, and leaves it to the database if it still is', async () => {
    const d = host()
    d.heardDare(bolt(id(1)), Date.now())
    await ride(d, 4_000)
    h.busy = 1
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(h.results).toEqual([[id(1), 'fail']])
    expect(ended).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1_600)
    expect(h.results).toEqual([
      [id(1), 'fail'],
      [id(1), 'fail'],
    ])
    expect(ended.at(-1)?.outcome).toBe('failed')
    // busy twice: asked no more (the database gives the stakes back once it's been left too long)
    h.results.length = 0
    d.heardDare(bolt(id(2)), Date.now())
    await ride(d, 4_500 + 4_000)
    h.busy = 2
    const told = ended.length
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(5_000)
    expect(h.results.map((r) => r[0])).toEqual([id(2), id(2)])
    expect(ended).toHaveLength(told)
  })

  it('asks once more to start a dare whose row was busy, and calls it off if it still is', async () => {
    const d = host()
    h.startBusy = 1
    d.heardDare(bolt(id(11)), Date.now())
    await ride(d, 2_000)
    expect(h.starts).toEqual([id(11), id(11)])
    await ride(d, 2_000)
    expect(view.live?.phase).toBe('effort')
    d.endDare(Date.now())
    await vi.advanceTimersByTimeAsync(10)
    // busy both times: it can't count, so it stops (nothing to tell the database)
    h.startBusy = 2
    h.results.length = 0
    d.heardDare(bolt(id(12)), Date.now())
    await ride(d, 4_500 + 2_000)
    expect(h.starts.filter((x) => x === id(12))).toHaveLength(2)
    expect(view.live).toBeNull()
    expect(h.results).toEqual([])
    expect(h.overlays.at(-1)).toBeNull()
  })

  it('calls a waiting dare off once more when its row was busy', async () => {
    const d = host()
    h.banner = true
    d.heardDare(bolt(id(21)), Date.now())
    await ride(d, 500)
    h.busy = 1
    d.callOffFrom(A, Date.now())
    await vi.advanceTimersByTimeAsync(10)
    expect(ended).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1_600)
    expect(h.results).toEqual([
      [id(21), 'void'],
      [id(21), 'void'],
    ])
    expect(ended.at(-1)?.outcome).toBe('void')
  })
})
