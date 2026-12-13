import { describe, expect, it } from 'vitest'
import { isSticker } from '../crew-race/stickers'
import { resolveLook } from '../wardrobe'
import { AvatarClock } from '../avatar/animate'
import {
  carriedM,
  CARRY_S,
  cheerProblem,
  cloudSpots,
  DEFAULT_WATCH,
  EMOTES,
  GONE_MS,
  isShippedCourse,
  MAX_CLOUDS,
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
import { CLOUD_H, CLOUD_W, drawWatcherCloud, figureTop } from './watch-cloud'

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
      { kind: 'hello' as const, hello },
      { kind: 'high-five' as const, to: A },
      { kind: 'boot' as const, to: B },
      { kind: 'door' as const, open: false },
      { kind: 'moved' as const },
      { kind: 'end' as const },
    ]) {
      const { event, payload } = signalWire(s)
      expect(readSignal(event, JSON.parse(JSON.stringify(payload)))).toEqual(s)
    }
  })

  it('reads what the database sends for watchers', () => {
    expect(readSignal('here', { from: A, on: true })).toEqual({ kind: 'here', from: A, on: true, first: false })
    expect(readSignal('here', { from: A, on: true, first: true })).toEqual({ kind: 'here', from: A, on: true, first: true })
    expect(readSignal('cheer', { id: B, from: A, body: 'Dig in' })).toEqual({ kind: 'cheer', id: B, from: A, body: 'Dig in', emote: null })
    expect(readSignal('cheer', { id: B, from: A, emote: 'fire' })).toEqual({ kind: 'cheer', id: B, from: A, body: null, emote: 'fire' })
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
    const top = figureTop(look, pose)
    const lounging = drawWatcherCloud(look, { ...pose, armL: 'hip', armR: 'chin' }, top, 0)
    const cheering = drawWatcherCloud(look, { ...pose, armL: 'up', armR: 'up' }, top, 0)
    expect([lounging.w, lounging.h]).toEqual([CLOUD_W, CLOUD_H])
    const solid = (a: typeof lounging, y: number) => [...a.px.slice(y * CLOUD_W, (y + 1) * CLOUD_W)].filter((p) => p >>> 24 > 0).length
    // the helmet at the top, the cloud across the bottom
    expect(solid(lounging, 3)).toBe(0)
    expect(solid(lounging, 9)).toBeGreaterThan(0)
    expect(solid(lounging, 46)).toBeGreaterThan(30)
    // in their own colours, solid: no ghostly wash
    expect([...lounging.px.slice(0, 36 * CLOUD_W)].filter((p) => p >>> 24 > 0).every((p) => p >>> 24 === 255)).toBe(true)
    // the face rows are the same with arms up or down
    expect(lounging.px.slice(6 * CLOUD_W, 14 * CLOUD_W).filter((_, i) => i % CLOUD_W > 20 && i % CLOUD_W < 32)).toEqual(
      cheering.px.slice(6 * CLOUD_W, 14 * CLOUD_W).filter((_, i) => i % CLOUD_W > 20 && i % CLOUD_W < 32),
    )
  })
})
