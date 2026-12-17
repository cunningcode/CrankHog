import { describe, expect, it } from 'vitest'
import { isSticker } from '../crew-race/stickers'
import { resolveLook } from '../wardrobe'
import { AvatarClock } from '../avatar/animate'
import {
  RiderSignalSchema,
  carriedM,
  CARRY_S,
  cheerProblem,
  cloudSpots,
  DEFAULT_WATCH,
  EMOTES,
  GONE_MS,
  isShippedCourse,
  MAX_CLOUDS,
  easeCoachGap,
  readSignal,
  sharedHello,
  sharedTick,
  shownCheer,
  signalWire,
  WatchRoster,
  watchShare,
  type WatchHello,
  type WatchTick,
} from './watch'
import { CATALOG } from '../wardrobe/catalog'
import { CLOUD_H, CLOUD_W, cloudHead, drawWatcherCloud, LOUNGE, watcherCloud, watcherCloudScene } from './watch-cloud'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

const tick: WatchTick = {
  m: 1200,
  v: 9.5,
  s: 300,
  e: 310,
  state: 'riding',
  p: 250,
  c: 92,
  h: 150,
  g: 2.5,
  step: { i: 3, n: 9, label: 'Sweet spot 2', left: 420, w: 255 },
  prog: 0.4,
  rest: 1500,
  pos: { m: 5400, rev: false },
}

const hello: WatchHello = {
  v: 1,
  seed: 42,
  name: 'Sweet spot 3×12',
  startedAt: 1_700_000_000_000,
  cheers: true,
  share: { power: true, heartRate: true, workout: true, place: true, ftp: true },
  plan: [
    [600, 0.55],
    [720, 0.9],
  ],
  course: { id: 'big-sur', lengthM: 140_000 },
  ftpW: 280,
  watchers: [A],
}

describe('the wire', () => {
  it('reads every signal the rider sends back as it went out', () => {
    for (const s of [
      { kind: 'tick' as const, tick },
      { kind: 'tick' as const, tick: { ...tick, coach: { id: 'drill-sergeant', gap: -12.5 } } },
      { kind: 'tick' as const, tick: { ...tick, coach: { id: null, gap: 3, off3d: true } } },
      { kind: 'hello' as const, hello },
      { kind: 'high-five' as const, to: A },
      { kind: 'boot' as const, to: B },
      { kind: 'door' as const, open: false },
      { kind: 'moved' as const },
      { kind: 'end' as const },
      { kind: 'wave' as const, to: [A, B] },
      { kind: 'wave' as const, to: [] },
    ]) {
      const { event, payload } = signalWire(s)
      expect(readSignal(event, JSON.parse(JSON.stringify(payload)))).toEqual(s)
    }
  })

  it('reads what the database sends for watchers', () => {
    const none = { ride: null, entrance: null, sky: [] }
    expect(readSignal('here', { from: A, on: true })).toEqual({ kind: 'here', from: A, on: true, first: false, ...none })
    expect(readSignal('here', { from: A, on: true, first: true })).toEqual({ kind: 'here', from: A, on: true, first: true, ...none })
    // Hogbucks' Your cloud: what they ride and arrive by, and on a first "here" what everyone else rides
    expect(readSignal('here', { from: A, on: true, ride: 'cloud-blimp', entrance: 'entrance-rocket', sky: [{ from: B, ride: 'cloud-ufo' }] })).toEqual({
      kind: 'here',
      from: A,
      on: true,
      first: false,
      ride: 'cloud-blimp',
      entrance: 'entrance-rocket',
      sky: [{ from: B, ride: 'cloud-ufo' }],
    })
    // a newer build's ride still reads; anything odd in it is left out, never the "here" (which would take them off the sky)
    expect(readSignal('here', { from: A, on: true, ride: 'cloud-unicorn' })).toMatchObject({ ride: 'cloud-unicorn' })
    expect(readSignal('here', { from: A, on: true, ride: 'kit-googly', entrance: 42, sky: 'everyone' })).toEqual({ kind: 'here', from: A, on: true, first: false, ...none })
    expect(readSignal('cheer', { id: B, from: A, body: 'Dig in' })).toEqual({ kind: 'cheer', id: B, from: A, body: 'Dig in', emote: null })
    expect(readSignal('cheer', { id: B, from: A, emote: 'fire' })).toEqual({ kind: 'cheer', id: B, from: A, body: null, emote: 'fire' })
    // a gift or prank from the Hogbucks tray, as hogbucks_send passes it on
    expect(readSignal('gift', { id: B, from: A, item: 'prank-cowbell', amount: 5 })).toEqual({ kind: 'gift', id: B, from: A, item: 'prank-cowbell', amount: 5 })
    // an item from a newer version is still read (and left unplayed by the app)
    expect(readSignal('gift', { id: B, from: A, item: 'prank-unicorn', amount: 99 })).toEqual({ kind: 'gift', id: B, from: A, item: 'prank-unicorn', amount: 99 })
  })

  it('reads a treat tossed to the rider’s pet, and refuses one for a pet it doesn’t know or a count past full', () => {
    expect(readSignal('treat', { id: B, from: A, pet: 'goose', fed: 33 })).toEqual({ kind: 'treat', id: B, from: A, pet: 'goose', fed: 33 })
    expect(readSignal('treat', { id: B, from: A, pet: 'unicorn', fed: 3 })).toBeNull()
    expect(readSignal('treat', { id: B, from: A, pet: 'goose', fed: 0 })).toBeNull()
    expect(readSignal('treat', { id: B, from: A, pet: 'goose', fed: 51 })).toBeNull()
    expect(readSignal('treat', { id: B, pet: 'goose', fed: 3 })).toBeNull()
  })

  it('refuses a gift that isn’t one: no sender, a made-up item, or a nonsense amount', () => {
    expect(readSignal('gift', { id: B, item: 'gift-tip', amount: 5 })).toBeNull()
    expect(readSignal('gift', { id: B, from: 'me', item: 'gift-tip', amount: 5 })).toBeNull()
    expect(readSignal('gift', { id: B, from: A, item: 'DROP TABLE', amount: 5 })).toBeNull()
    expect(readSignal('gift', { id: B, from: A, item: 'gift-tip', amount: -1 })).toBeNull()
    expect(readSignal('gift', { id: B, from: A, item: 'gift-tip', amount: 2.5 })).toBeNull()
    expect(readSignal('wave', { to: ['nope'] })).toBeNull()
    expect(readSignal('wave', { to: Array.from({ length: 51 }, () => A) })).toBeNull()
  })

  it('throws away anything malformed, unknown or empty', () => {
    expect(readSignal('tick', { ...tick, p: -5 })).toBeNull()
    expect(readSignal('tick', { ...tick, m: Infinity })).toBeNull()
    expect(readSignal('boot', { to: 'not-a-uuid' })).toBeNull()
    expect(readSignal('confetti', {})).toBeNull()
    expect(readSignal('cheer', { id: B, from: A, body: 'x'.repeat(121) })).toBeNull()
    // an emote from a newer version, with no words: nothing to show
    expect(readSignal('cheer', { id: B, from: A, emote: 'unicorn' })).toBeNull()
    expect(readSignal('hello', { ...hello, v: 2 })).toBeNull()
    expect(readSignal('hello', { ...hello, seed: -1 })).toBeNull()
    expect(readSignal('hello', { ...hello, seed: 2 ** 32 })).toBeNull()
  })
})

describe('what each setting leaves out', () => {
  const all = watchShare(DEFAULT_WATCH, { heartRate: true, ftpWeight: true })
  const share = (watch: Partial<typeof DEFAULT_WATCH>, rides: { heartRate?: boolean; ftpWeight?: boolean } = {}) =>
    watchShare({ ...DEFAULT_WATCH, ...watch }, { heartRate: true, ftpWeight: true, ...rides })

  it('sends everything by default', () => {
    expect(sharedTick(tick, all)).toEqual(tick)
    expect(sharedHello(hello, all)).toEqual(hello)
  })

  it('leaves out power and cadence, heart rate, the workout and the place', () => {
    const t = sharedTick(tick, share({ power: false, heartRate: false, workout: false, place: false }))
    expect(t).toMatchObject({ p: null, c: null, h: null, prog: null, pos: null, m: 1200, v: 9.5 })
    // the step's timing stays (how long until they ease off), not what it's called or its watts
    expect(t.step).toEqual({ i: 3, n: 9, label: '', left: 420, w: null })
  })

  it('puts the coach beside them unless their FTP goes too: a gap to a coach on the target, beside their power, gives it away', () => {
    const coached = { ...tick, coach: { id: 'drill-sergeant', gap: -20, off3d: true } }
    expect(sharedTick(coached, share({})).coach).toEqual({ id: 'drill-sergeant', gap: -20, off3d: true })
    expect(sharedTick(coached, share({ power: false })).coach).toEqual({ id: 'drill-sergeant', gap: 0, off3d: true })
    // power shared, FTP and weight not
    const noFtp = share({}, { ftpWeight: false })
    expect(noFtp.power && !noFtp.ftp).toBe(true)
    expect(sharedTick(coached, noFtp).coach).toEqual({ id: 'drill-sergeant', gap: 0, off3d: true })
  })

  it('keeps heart rate back when the rider’s rides do', () => {
    expect(sharedTick(tick, share({}, { heartRate: false })).h).toBeNull()
    expect(sharedHello(hello, share({}, { heartRate: false })).share.heartRate).toBe(false)
  })

  it('never gives the FTP away: no watts, no FTP, and the workout only as its shape', () => {
    for (const s of [share({}, { ftpWeight: false }), share({ power: false })]) {
      const h = sharedHello(hello, s)
      expect(h.ftpW).toBeNull()
      expect(h.share.ftp).toBe(false)
      // the hardest step is 1: a share of FTP beside a power in ERG would give it away
      expect(h.plan).toEqual([
        [600, 0.55 / 0.9],
        [720, 1],
      ])
      expect(sharedTick(tick, s).step?.w).toBeNull()
    }
    expect(sharedHello(hello, share({ workout: false }))).toMatchObject({ plan: null, ftpW: null })
  })

  it('shows a shipped journey only, never a route of the rider’s own, and turns cheers off as asked', () => {
    expect(sharedHello(hello, share({ place: false })).course).toBeNull()
    expect(sharedHello({ ...hello, course: { id: 'route:abc123', lengthM: 20_000 } }, all).course).toBeNull()
    expect(isShippedCourse('big-sur')).toBe(true)
    expect(isShippedCourse('route:abc123')).toBe(false)
    expect(isShippedCourse(null)).toBe(false)
    expect(sharedHello(hello, share({ cheers: false })).cheers).toBe(false)
  })

  it('runs step names through the word filter', () => {
    const t = sharedTick({ ...tick, step: { ...tick.step!, label: 'shit hill repeats' } }, all)
    expect(t.step?.label).not.toContain('shit')
  })
})

describe('who is watching', () => {
  it('keeps them in the order they came and lets the silent go', () => {
    const r = new WatchRoster()
    expect(r.here(A, true, 0)).toBe('joined')
    expect(r.here(B, true, 10)).toBe('joined')
    expect(r.here(A, true, 20_000)).toBeNull()
    expect(r.present(30_000)).toEqual([A, B])
    expect(r.present(GONE_MS + 11)).toEqual([A])
    expect(r.here(A, false, GONE_MS + 20)).toBe('left')
    expect(r.present(GONE_MS + 30)).toEqual([])
  })

  it('keeps a booted watcher off the sky until they leave and come back', () => {
    const r = new WatchRoster()
    r.here(A, true, 0)
    r.boot(A)
    expect(r.present(1)).toEqual([])
    // an app that ignores the boot keeps saying it's here: still not drawn
    expect(r.here(A, true, 30_000)).toBeNull()
    expect(r.present(30_001)).toEqual([])
    // gone, then back: on the sky again
    expect(r.here(A, false, 31_000)).toBeNull()
    expect(r.here(A, true, 32_000)).toBe('joined')
    expect(r.present(32_001)).toEqual([A])
  })
})

describe('who a block has to leave behind', () => {
  it('counts anyone the key let in, gone quiet or gone, until the room gets a new key', () => {
    const r = new WatchRoster()
    r.here(A, true, 0)
    r.here(B, true, 0)
    // A goes quiet past GONE_MS (an app that stopped saying so can still be listening): off the sky, still let in
    expect(r.present(GONE_MS + 1_000)).toEqual([])
    expect(r.admits(A)).toBe(true)
    // B says it's gone: off the sky, but the key may still let it read
    r.here(B, false, GONE_MS + 1_000)
    expect(r.admits(B)).toBe(true)
    expect(r.admittedIds().sort()).toEqual([A, B].sort())
    // a new key: nobody is let in until they join again
    r.rekeyed()
    expect(r.admits(A)).toBe(false)
    expect(r.admittedIds()).toEqual([])
    r.here(A, true, GONE_MS + 2_000)
    expect(r.admits(A)).toBe(true)
  })
})

describe('a block, wherever it comes from', () => {
  it('re-keys for someone heard then gone quiet past GONE_MS, once, and not for the same block again', () => {
    const r = new WatchRoster()
    r.here(A, true, 0)
    r.present(GONE_MS + 5_000)
    expect(r.leaveBehind([A], GONE_MS + 5_000)).toBe(true)
    expect(r.leaveBehind([A], GONE_MS + 6_000)).toBe(false)
  })

  it('needs no new key for someone the key never let in', () => {
    const r = new WatchRoster()
    r.here(A, true, 0)
    expect(r.leaveBehind([B], 1)).toBe(false)
    // and one new key for several at once
    r.here(B, true, 2)
    expect(r.leaveBehind([A, B], 3)).toBe(true)
    expect(r.present(4)).toEqual([])
  })
})

describe("the watcher's screen", () => {
  it('carries the rider on between ticks, then holds', () => {
    expect(carriedM(tick, 1)).toBeCloseTo(1209.5)
    expect(carriedM(tick, 60)).toBeCloseTo(1200 + 9.5 * CARRY_S)
    expect(carriedM({ ...tick, state: 'paused' }, 1)).toBe(1200)
    expect(carriedM({ ...tick, v: null }, 1)).toBe(1200)
  })

  it('checks a cheer before it goes, and masks one coming down', () => {
    expect(cheerProblem('  ')).toMatch(/Say something/)
    expect(cheerProblem('x'.repeat(121))).toMatch(/120/)
    expect(cheerProblem('Dig in, two minutes')).toBeNull()
    expect(shownCheer('  Dig in  ')).toBe('Dig in')
  })

  it('spreads the clouds and never draws too many', () => {
    const spots = cloudSpots(20)
    expect(spots).toHaveLength(MAX_CLOUDS)
    expect(new Set(spots.map((s) => s.x)).size).toBe(MAX_CLOUDS)
    expect(spots[0]).toEqual({ x: 0.5, y: 0.08 })
  })
})

describe('emotes and clouds', () => {
  it('uses only stickers this version draws', () => {
    for (const id of EMOTES) expect(isSticker(id)).toBe(true)
  })

  it("draws a watcher's head over a cloud, the head staying put when their arms go up", () => {
    const look = resolveLook({}, '#2456c9')
    const pose = new AvatarClock(1, 0.5).pose(0, true)
    const head = cloudHead(look, pose)
    const lounging = drawWatcherCloud(look, { ...pose, ...LOUNGE }, head, 0)
    const cheering = drawWatcherCloud(look, { ...pose, armL: 'up', armR: 'up' }, head, 0)
    // the cloud's box, and the helmet's top over it
    expect(head.over).toBeGreaterThan(0)
    expect([lounging.w, lounging.h]).toEqual([CLOUD_W, CLOUD_H + head.over])
    const solid = (a: typeof lounging, y: number) => [...a.px.slice(y * CLOUD_W, (y + 1) * CLOUD_W)].filter((p) => p >>> 24 > 0).length
    // the helmet at the top, a clear row over it, the cloud across the bottom
    expect(solid(lounging, 0)).toBe(0)
    expect(solid(lounging, 4)).toBeGreaterThan(0)
    expect(solid(lounging, head.over + 46)).toBeGreaterThan(30)
    // in their own colours, solid: no ghostly wash
    expect([...lounging.px.slice(0, (head.over + 36) * CLOUD_W)].filter((p) => p >>> 24 > 0).every((p) => p >>> 24 === 255)).toBe(true)
    // the face rows are the same with arms up or down
    const face = (a: typeof lounging) => a.px.slice((head.over + 4) * CLOUD_W, (head.over + 16) * CLOUD_W).filter((_, i) => i % CLOUD_W > 20 && i % CLOUD_W < 32)
    expect(face(lounging)).toEqual(face(cheering))
  })

  it('keeps every watcher’s whole head over the cloud, whatever they wear (Ray: "some heads are being obscured by their clouds")', () => {
    const pose = new AvatarClock(1, 0.5).pose(0, true)
    const cloud = new Set([...watcherCloud(0).px].filter((p) => p >>> 24 > 0))
    for (const item of CATALOG) {
      if (item.slot !== 'hat' && item.slot !== 'helmet' && item.slot !== 'jersey' && item.slot !== 'face') continue
      const look = resolveLook({ [item.slot]: item.id }, '#2456c9')
      const head = cloudHead(look, pose)
      for (const bob of [0, 1] as const) {
        const art = drawWatcherCloud(look, { ...pose, ...LOUNGE }, head, bob)
        // nothing cut off over the top
        expect([...art.px.slice(0, art.w)].some((p) => p >>> 24 > 0), item.id).toBe(false)
        // the chin is out of the cloud: down the middle, from the top of the head to the chin, never the cloud
        for (let y = 0; y <= head.over + 21 + bob; y++) expect(cloud.has(art.px[y * art.w + (art.w >> 1)]!), `${item.id} row ${y}`).toBe(false)
        // and the cloud is where it always was, at the bottom
        expect(cloud.has(art.px[(head.over + 40 + bob) * art.w + (art.w >> 1)]!), item.id).toBe(true)
      }
    }
  })

  it('keeps their hands off their face while they lounge: the face is as it is with arms down', () => {
    const pose = new AvatarClock(1, 0.5).pose(0, true)
    for (const look of [resolveLook({}, '#2456c9'), resolveLook({ hat: 'hat.party' }, '#2456c9')]) {
      const head = cloudHead(look, pose)
      const lounging = drawWatcherCloud(look, { ...pose, ...LOUNGE }, head, 0)
      const down = drawWatcherCloud(look, { ...pose, armL: 'down', armR: 'down' }, head, 0)
      // every row down to the chin
      expect(lounging.px.slice(0, (head.over + 22) * CLOUD_W)).toEqual(down.px.slice(0, (head.over + 22) * CLOUD_W))
    }
  })

  it('puts the secret rider’s photo head over the cloud, whole across it, for the page to lay the cloud back over', () => {
    const look = resolveLook({ jersey: 'jersey.clav' }, '#2456c9')
    const pose = new AvatarClock(1, 0.5).pose(0, true)
    const head = cloudHead(look, pose)
    for (const bob of [0, 1] as const) {
      const { photo, art, front } = watcherCloudScene(look, pose, head, bob, true)
      expect(photo).not.toBeNull()
      expect(photo!.y).toBeGreaterThanOrEqual(1)
      // its chin on the cloud's chin row
      expect(photo!.y + photo!.h).toBeLessThanOrEqual(head.over + 22 + bob + 1)
      expect(photo!.x).toBeGreaterThanOrEqual(0)
      expect(photo!.x + photo!.w).toBeLessThanOrEqual(CLOUD_W)
      // the cloud laid back over it is the scene's cloud, the scene's size
      expect([front.w, front.h]).toEqual([art.w, art.h])
      expect(front.px.slice((head.over + 46) * CLOUD_W, (head.over + 47) * CLOUD_W).filter((p) => p >>> 24 > 0).length).toBeGreaterThan(30)
    }
    // nobody else, and not without the photo
    expect(watcherCloudScene(resolveLook({}, '#2456c9'), pose, head, 0, true).photo).toBeNull()
    expect(watcherCloudScene(look, pose, head, 0).photo).toBeNull()
  })
})

describe('dares on the wire', () => {
  const U = '00000000-0000-4000-8000-000000000001'
  const W = '00000000-0000-4000-8000-000000000002'
  it('reads the database’s dare only off the stands, and the rider’s only off the room', () => {
    const stands = { id: U, from: W, item: 'dare-bolt', stake: 50, double: false, counter: null, capped: false }
    expect(readSignal('dare', stands, 'stands')).toMatchObject({ kind: 'dare', stake: 50, counter: null, crowd: [] })
    expect(readSignal('dare', stands, 'room')).toBeNull()
    const room = { id: U, item: 'dare-bolt', from: W, double: false, phase: 'pass', won: 50 }
    expect(readSignal('dare', room, 'room')).toMatchObject({ kind: 'dare', phase: 'pass', won: 50 })
    expect(readSignal('dare', room, 'stands')).toBeNull()
    // the storm comes from nobody
    expect(readSignal('dare', { ...stands, from: null, item: 'counter-storm', stake: 200, crowd: [W] }, 'stands')).toMatchObject({ from: null, crowd: [W] })
  })
  it('round-trips the rider’s dare signals', () => {
    const sigs = [
      { kind: 'dares' as const, dares: { open: true, shield: null, offer: ['dare-bolt'], line: [{ id: U, item: 'dare-bolt', from: W, double: false }], pool: 40 } },
      { kind: 'dare' as const, id: U, item: 'dare-wall', from: W, double: true, phase: 'start' as const },
      { kind: 'react' as const, what: 'flex' as const },
    ]
    for (const s of sigs) {
      expect(RiderSignalSchema.safeParse(s).success).toBe(true)
      const w = signalWire(s)
      expect(readSignal(w.event, w.payload, 'room')).toEqual(s)
    }
    expect(readSignal('storm', { id: U, from: W, amount: 50, pooled: 120 }, 'stands')).toEqual({ kind: 'storm', id: U, from: W, amount: 50, pooled: 120 })
    expect(readSignal('react', { what: 'dab' }, 'room')).toBeNull()
  })
})

describe('boar chases on the wire', () => {
  const U = '00000000-0000-4000-8000-000000000001'
  const W = '00000000-0000-4000-8000-000000000002'
  it('reads the boar the database picked, a decoy that met it and a stampede’s herd, and leaves anything odd out', () => {
    const stands = { id: U, from: W, item: 'boar-wild', stake: 100, double: false, counter: null, capped: false, boar: { size: 'wild', name: 'Gary' } }
    expect(readSignal('dare', stands, 'stands')).toMatchObject({ kind: 'dare', item: 'boar-wild', boar: { size: 'wild', name: 'Gary' }, herd: [] })
    expect(readSignal('dare', { ...stands, counter: 'decoy' }, 'stands')).toMatchObject({ counter: 'decoy' })
    const herd = [
      { size: 'wild', name: 'Gary' },
      { size: 'piglet', name: 'Kevin' },
    ]
    expect(readSignal('dare', { ...stands, from: null, item: 'boar-stampede', stake: 300, crowd: [W], boar: undefined, herd }, 'stands')).toMatchObject({ from: null, herd })
    // a boar this version can't read is drawn nameless, never the whole dare lost
    expect(readSignal('dare', { ...stands, boar: { size: 'pink', name: 'Gary' } }, 'stands')).toMatchObject({ kind: 'dare', boar: null })
    expect(readSignal('dare', { ...stands, boar: { size: 'wild', name: '<script>' } }, 'stands')).toMatchObject({ kind: 'dare', boar: null })
    expect(readSignal('stampede', { id: U, from: W, amount: 50, pooled: 120 }, 'stands')).toEqual({ kind: 'stampede', id: U, from: W, amount: 50, pooled: 120 })
  })
  it('round-trips the rider’s chase signals: the boar with its start, and the gap', () => {
    const sigs = [
      { kind: 'dare' as const, id: U, item: 'boar-razor', from: W, double: false, phase: 'start' as const, boar: { size: 'razorback' as const, name: 'Big Tusk Tony' } },
      { kind: 'chase' as const, id: U, gap: 12.5 },
      { kind: 'dares' as const, dares: { open: true, shield: null, offer: ['boar-wild', 'boar-stampede'], line: [], pool: 0, herd: 120 } },
    ]
    for (const s of sigs) {
      expect(RiderSignalSchema.safeParse(s).success).toBe(true)
      const w = signalWire(s)
      expect(readSignal(w.event, w.payload, 'room')).toEqual(s)
    }
    expect(readSignal('chase', { id: U, gap: -3 }, 'room')).toBeNull()
  })
  it('carries only how a chase is going when the rider keeps their power to themselves, and the tray’s two reasons', () => {
    const sigs = [
      { kind: 'chase' as const, id: U, trend: 'closing' as const },
      { kind: 'dares' as const, dares: { open: true, shield: null, offer: ['dare-headwind'], line: [], pool: 0, herd: 0, ftp: false, sim: false } },
    ]
    for (const s of sigs) {
      expect(RiderSignalSchema.safeParse(s).success).toBe(true)
      const w = signalWire(s)
      expect(readSignal(w.event, w.payload, 'room')).toEqual(s)
    }
    // the wire never carries both, and never neither
    expect(signalWire({ kind: 'chase', id: U, trend: 'away' }).payload).toEqual({ id: U, trend: 'away' })
    expect(readSignal('chase', { id: U, gap: 4, trend: 'away' }, 'room')).toEqual({ kind: 'chase', id: U, gap: 4 })
    expect(readSignal('chase', { id: U }, 'room')).toBeNull()
    expect(readSignal('chase', { id: U, trend: 'sideways' }, 'room')).toBeNull()
  })
})

describe('their coach on a watcher’s screen', () => {
  it('leaves out a coach it can’t read, never the tick', () => {
    for (const coach of [{ id: 'Not A Coach!', gap: 0 }, { id: 'drill-sergeant', gap: 9_999 }, { id: 'drill-sergeant' }, 'drill-sergeant']) {
      const read = readSignal('tick', JSON.parse(JSON.stringify({ ...tick, coach })))
      expect(read).toMatchObject({ kind: 'tick', tick: { m: 1200, p: 250 } })
      expect((read as { tick: WatchTick }).tick.coach).toBeUndefined()
    }
    // an app from before sends none
    expect((readSignal('tick', JSON.parse(JSON.stringify(tick))) as { tick: WatchTick }).tick.coach).toBeUndefined()
  })

  it('eases the coach to where the ticks put them, a frame at a time, never past it', () => {
    let gap = 0
    const seen: number[] = []
    for (let i = 0; i < 120; i++) seen.push((gap = easeCoachGap(gap, 20, 1 / 60)))
    expect(seen[0]).toBeGreaterThan(0)
    expect(seen[0]).toBeLessThan(1)
    expect(seen.every((g, i) => g <= 20 && (i === 0 || g >= seen[i - 1]!))).toBe(true)
    // two seconds on, most of the way there
    expect(gap).toBeGreaterThan(17)
    // the same however the frames come
    let coarse = 0
    for (let i = 0; i < 4; i++) coarse = easeCoachGap(coarse, 20, 0.5)
    expect(coarse).toBeCloseTo(gap, 5)
  })
})
