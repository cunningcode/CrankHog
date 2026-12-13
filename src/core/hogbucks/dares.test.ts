import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decide, DEFAULT_CONTROLLER_SETTINGS, initialControllerState, OVERLAY_RAMP_MS, overlaid, overlaidWatts, setDesired, setOverlay, TrainerController } from '../control/trainer-controller'
import {
  boltThirds,
  deliberateWave,
  fitsStep,
  modeAllows,
  controlOf,
  DareJudge,
  DARES,
  dareFits,
  fitsBudget,
  offerNow,
  overlayOf,
  ReactWatch,
  shieldNow,
  splitByShare,
  STORM,
  stopsRunning,
  TAILWIND,
  targetOf,
  warnWords,
  wireLine,
  type FitContext,
} from './dares'

const migration = readFileSync(new URL('../../../supabase/migrations/20261223030000_hogbucks_dares.sql', import.meta.url), 'utf8')

describe('the dare list', () => {
  it('matches the database’s prices, kinds and active flags', () => {
    const rows = new Map<string, { price: number; kind: string; active: boolean }>()
    for (const m of migration.matchAll(/\('([a-z0-9-]+)', (\d+|null), '([a-z]+)', null, (true|false), false\)/g)) rows.set(m[1]!, { price: Number(m[2]), kind: m[3]!, active: m[4] === 'true' })
    for (const d of DARES) expect(rows.get(d.id)).toEqual({ price: d.price, kind: 'dare', active: d.ready })
    expect(rows.get(TAILWIND.id)).toEqual({ price: TAILWIND.price, kind: 'tailwind', active: TAILWIND.ready })
    expect(rows.get(STORM.id)).toEqual({ price: STORM.price, kind: 'pool', active: STORM.ready })
  })
})

describe('what fits how the rider rides', () => {
  const base: FitContext = { control: 'erg', power: true, cadence: true, rickshaw: false, ftpTest: false }
  it('keeps the paparazzi out of ERG and the hitch away from the rickshaw', () => {
    expect(offerNow(base)).not.toContain('dare-paparazzi')
    expect(offerNow({ ...base, control: 'slope' })).toContain('dare-paparazzi')
    expect(offerNow({ ...base, rickshaw: true })).not.toContain('dare-hitch')
    expect(offerNow(base)).toContain('dare-mosquito')
  })
  it('offers nothing in an FTP test, and only cadence dares without power', () => {
    expect(offerNow({ ...base, ftpTest: true })).toEqual([])
    expect(offerNow({ ...base, control: 'basic', power: false })).toEqual(['dare-mosquito', 'gift-tailwind'])
    expect(offerNow({ ...base, control: null })).toEqual([])
  })
  it('reads the control from the trainer and the road', () => {
    expect(controlOf({ trainer: true, mode: 'erg', road: false, power: true, cadence: true })).toBe('erg')
    expect(controlOf({ trainer: true, mode: 'hr', road: false, power: true, cadence: true })).toBe('erg')
    expect(controlOf({ trainer: true, mode: 'sim', road: true, power: true, cadence: true })).toBe('road')
    expect(controlOf({ trainer: true, mode: 'resistance', road: false, power: true, cadence: true })).toBe('slope')
    expect(controlOf({ trainer: false, mode: 'idle', road: false, power: true, cadence: false })).toBe('basic')
    expect(controlOf({ trainer: false, mode: 'idle', road: false, power: false, cadence: false })).toBeNull()
  })
  it('maps every dare to every way of riding it fits', () => {
    for (const d of DARES) for (const c of d.fits) expect(dareFits(d, { ...base, control: c })).toBe(true)
  })
})

describe('what a dare does to the trainer', () => {
  const ctrl = (desired: Parameters<typeof setDesired>[1], o: ReturnType<typeof overlayOf>) => {
    const s = setOverlay(setDesired(initialControllerState(), desired), o && { ...o, until: 1e12 })
    return decide({ ...s, wantsSoftStart: false }, { now: 0, cadence: 90, power: 200, hr: 140, paused: false }, { settings: DEFAULT_CONTROLLER_SETTINGS }).state.effective
  }
  it('raises ERG to FTP or the target + 25 % for a bolt, and back when it ends', () => {
    expect(ctrl({ mode: 'erg', watts: 200 }, overlayOf('dare-bolt', 'erg', 250))).toEqual({ kind: 'erg', watts: 250 })
    expect(ctrl({ mode: 'erg', watts: 280 }, overlayOf('dare-bolt', 'erg', 250))).toEqual({ kind: 'erg', watts: 350 })
    expect(ctrl({ mode: 'erg', watts: 280 }, null)).toEqual({ kind: 'erg', watts: 280 })
  })
  it('steepens a slope, sets a wall’s ramp, and lifts a Level', () => {
    expect(ctrl({ mode: 'sim', gradePct: 1 }, overlayOf('dare-bolt', 'slope', 250))).toMatchObject({ kind: 'sim', gradePct: 7 })
    expect(ctrl({ mode: 'sim', gradePct: 2 }, overlayOf('dare-wall', 'road', 250))).toMatchObject({ kind: 'sim', gradePct: 8 })
    expect(ctrl({ mode: 'resistance', pct: 20 }, overlayOf('dare-hitch', 'slope', 250))).toEqual({ kind: 'resistance', pct: 35 })
    expect(ctrl({ mode: 'erg', watts: 200 }, overlayOf('gift-tailwind', 'erg', 250))).toEqual({ kind: 'erg', watts: 100 })
  })
  it('changes nothing on a basic trainer, or for the mosquitoes and paparazzi', () => {
    expect(overlayOf('dare-bolt', 'basic', 250)).toBeNull()
    expect(overlayOf('dare-mosquito', 'erg', 250)).toBeNull()
    expect(overlayOf('dare-paparazzi', 'slope', 250)).toBeNull()
  })
  it('can hand ERG to slope and back (a chase), with a soft start back into ERG', () => {
    const o = { ...overlayOf('dare-headwind', 'erg', 250)!, ergAs: { mode: 'sim' as const, gradePct: 2 }, until: 1e12 }
    // with no start stamped it asks level, never the chase's grade at once; stamped as the controller lays it (from
    // level, first sent at 0), it reaches the chase's grade over OVERLAY_RAMP_MS
    expect(overlaid({ mode: 'erg', watts: 200 }, o, 0)).toEqual({ mode: 'sim', gradePct: 0 })
    expect(overlaid({ mode: 'erg', watts: 200 }, { ...o, fromGradePct: 0, handedAt: 0 }, OVERLAY_RAMP_MS / 2)).toEqual({ mode: 'sim', gradePct: 1 })
    expect(overlaid({ mode: 'erg', watts: 200 }, { ...o, fromGradePct: 0, handedAt: 0 }, OVERLAY_RAMP_MS)).toEqual({ mode: 'sim', gradePct: 2 })
    const on = setOverlay(setDesired(initialControllerState(), { mode: 'erg', watts: 200 }), o)
    expect(setOverlay({ ...on, wantsSoftStart: false }, null).wantsSoftStart).toBe(true)
  })
  it('ends an overlay by itself once its time is up, even if nobody takes it off', () => {
    const tick = (s: ReturnType<typeof initialControllerState>, now: number) => decide(s, { now, cadence: 90, power: 200, hr: 140, paused: false }, { settings: DEFAULT_CONTROLLER_SETTINGS }).state
    let s = setOverlay(setDesired(initialControllerState(), { mode: 'erg', watts: 280 }), { ...overlayOf('dare-bolt', 'erg', 250)!, until: 10_000 })
    s = { ...s, wantsSoftStart: false }
    s = tick(s, 9_000)
    expect(s.effective).toEqual({ kind: 'erg', watts: 350 })
    expect(overlaid(s.desired, s.overlay, 9_000)).toEqual({ mode: 'erg', watts: 280 })
    expect(overlaidWatts(280, s.overlay, 9_000)).toBe(350)
    // past it, everything that reads it ignores it, and the next tick takes it off
    expect(overlaidWatts(280, s.overlay, 10_000)).toBe(280)
    s = tick(s, 10_000)
    expect(s.overlay).toBeNull()
    expect(s.effective).toEqual({ kind: 'erg', watts: 280 })
    // a chase's hand-over of ERG ending by itself soft-starts back into ERG
    let c = setOverlay(setDesired(initialControllerState(), { mode: 'erg', watts: 280 }), { ...overlayOf('dare-headwind', 'erg', 250)!, ergAs: { mode: 'sim', gradePct: 3 }, until: 5_000 })
    c = tick({ ...c, wantsSoftStart: false }, 4_000)
    expect(c.effective).toMatchObject({ kind: 'sim' })
    c = tick(c, 5_000)
    expect(c.overlay).toBeNull()
    expect(c.guard).toBe('soft-start')
  })
  it('stamps the end from the controller’s own clock, and drops the overlay when the ride goes idle', () => {
    const t = new TrainerController()
    t.setDesired({ mode: 'erg', watts: 200 })
    t.tick({ now: 50_000, cadence: 90, power: 200, hr: null, paused: false })
    t.setOverlay(overlayOf('dare-bolt', 'erg', 250), 11_500)
    expect(t.snapshot.overlay?.until).toBe(61_500)
    t.setDesired({ mode: 'idle' })
    expect(t.snapshot.overlay).toBeNull()
    // nothing laid for no time at all
    t.setOverlay(overlayOf('dare-bolt', 'erg', 250), 0)
    expect(t.snapshot.overlay).toBeNull()
  })
  it('asks for the right watts', () => {
    expect(targetOf('dare-bolt', { ftpW: 250, targetW: 180, beforeW: null })).toBe(250)
    expect(targetOf('dare-bolt', { ftpW: 250, targetW: 240, beforeW: null })).toBe(300)
    expect(targetOf('dare-headwind', { ftpW: 250, targetW: null, beforeW: 200 })).toBe(230)
    expect(targetOf('dare-wall', { ftpW: 250, targetW: 300, beforeW: null })).toBe(300)
    expect(targetOf('dare-mosquito', { ftpW: 250, targetW: 200, beforeW: null })).toBeNull()
  })
})

describe('judging', () => {
  const run = (j: DareJudge, f: (t: number) => { power: number | null; cadence: number | null }) => {
    for (let t = 0; t <= j.effortS; t += 0.25) j.push({ t, ...f(t) })
    return j.verdict()
  }
  it('passes a bolt at 95 % of the target on average', () => {
    expect(run(new DareJudge('dare-bolt', 'slope', 300, 10), () => ({ power: 290, cadence: 90 }))).toBe('pass')
    expect(run(new DareJudge('dare-bolt', 'slope', 300, 10), () => ({ power: 280, cadence: 90 }))).toBe('fail')
  })
  it('in ERG, skips the first seconds and needs the cadence over 60', () => {
    expect(run(new DareJudge('dare-bolt', 'erg', 300, 10), (t) => ({ power: t < 3 ? 150 : 299, cadence: 85 }))).toBe('pass')
    expect(run(new DareJudge('dare-bolt', 'erg', 300, 10), () => ({ power: 299, cadence: 50 }))).toBe('fail')
  })
  it('judges the mosquitoes by cadence and the paparazzi by steadiness', () => {
    expect(run(new DareJudge('dare-mosquito', 'erg', null, 20), () => ({ power: 200, cadence: 104 }))).toBe('pass')
    expect(run(new DareJudge('dare-mosquito', 'erg', null, 20), (t) => ({ power: 200, cadence: t < 10 ? 104 : 90 }))).toBe('fail')
    expect(run(new DareJudge('dare-paparazzi', 'slope', null, 15), (t) => ({ power: 200 + (t % 1 < 0.5 ? 5 : -5), cadence: 90 }))).toBe('pass')
    expect(run(new DareJudge('dare-paparazzi', 'slope', null, 15), (t) => ({ power: t % 2 < 1 ? 150 : 250, cadence: 90 }))).toBe('fail')
  })
  it('calls a dare off with nothing to judge it by (missing is not zero)', () => {
    expect(run(new DareJudge('dare-bolt', 'basic', 300, 10), () => ({ power: null, cadence: null }))).toBeNull()
  })
})

describe('the ride-safety review', () => {
  const tick = (st: ReturnType<typeof initialControllerState>, now: number, paused = false) => decide(st, { now, cadence: 90, power: 200, hr: 140, paused }, { settings: DEFAULT_CONTROLLER_SETTINGS }).state
  it('eases a grade or Level in over two seconds, and never steepens the road by more than 10 %', () => {
    let st = setOverlay(setDesired(initialControllerState(), { mode: 'sim', gradePct: -10 }), { ...overlayOf('dare-wall', 'road', 250)!, since: 0, until: 30_000 })
    st = tick(st, 0)
    expect(st.effective).toMatchObject({ kind: 'sim', gradePct: -5 }) // half the 50 % downhill scaling of −10
    st = tick({ ...st, lastSentAt: null }, 1_000)
    // halfway in: −10 toward 0 (the wall's 8 % capped at 10 % steeper than −10)
    expect(overlaid(st.desired, st.overlay, 1_000)).toEqual({ mode: 'sim', gradePct: -5 })
    expect(overlaid(st.desired, st.overlay, 2_500)).toEqual({ mode: 'sim', gradePct: 0 })
    const lv = setOverlay(setDesired(initialControllerState(), { mode: 'resistance', pct: 20 }), { ...overlayOf('dare-wall', 'slope', 250)!, since: 0, until: 30_000 })
    expect(overlaid(lv.desired, lv.overlay, 1_000)).toEqual({ mode: 'resistance', pct: 32 })
    expect(overlaid(lv.desired, lv.overlay, 2_000)).toEqual({ mode: 'resistance', pct: 44 })
  })
  it('eases a tailwind back out (taken off, or at its own end), but takes a dare’s load off at once', () => {
    // a Level halved: 40 → 20 eased in, then back up to 40 over two seconds, never a step
    const t = new TrainerController()
    t.setDesired({ mode: 'resistance', pct: 40 })
    t.tick({ now: 10_000, cadence: 90, power: 200, hr: null, paused: false })
    t.setOverlay(overlayOf('gift-tailwind', 'slope', 250), 31_500)
    const lv = (now: number) => overlaid(t.snapshot.desired, t.snapshot.overlay, now)
    expect(lv(20_000)).toEqual({ mode: 'resistance', pct: 20 })
    t.tick({ now: 20_000, cadence: 90, power: 200, hr: null, paused: false })
    t.setOverlay(null)
    expect(t.snapshot.overlay?.until).toBe(22_000)
    expect(lv(20_000)).toEqual({ mode: 'resistance', pct: 20 })
    expect(lv(21_000)).toEqual({ mode: 'resistance', pct: 30 })
    expect(lv(22_000)).toEqual({ mode: 'resistance', pct: 40 })
    // ERG at half back up the same way; a grade 3 % less steep too
    const erg = { ...overlayOf('gift-tailwind', 'erg', 250)!, since: 0, until: 30_000 }
    expect(overlaidWatts(200, erg, 10_000)).toBe(100)
    expect(overlaidWatts(200, erg, 29_000)).toBe(150)
    expect(overlaid({ mode: 'sim', gradePct: 4 }, erg, 29_000)).toEqual({ mode: 'sim', gradePct: 2.5 })
    // a bolt comes off at once, the rider never left under its load
    const d = new TrainerController()
    d.setDesired({ mode: 'erg', watts: 200 })
    d.tick({ now: 5_000, cadence: 90, power: 200, hr: null, paused: false })
    d.setOverlay(overlayOf('dare-bolt', 'erg', 250), 11_500)
    d.setOverlay(null)
    expect(d.snapshot.overlay).toBeNull()
  })
  it('lets go for a pause before any overlay, and keeps HR-ERG under its own most', () => {
    const chase = setOverlay(setDesired(initialControllerState(), { mode: 'erg', watts: 200 }), { ...overlayOf('dare-headwind', 'erg', 250)!, ergAs: { mode: 'sim', gradePct: 4 }, until: 60_000 })
    expect(tick(chase, 1_000, true).effective).toEqual({ kind: 'resistance', pct: DEFAULT_CONTROLLER_SETTINGS.pausedResistancePct })
    let hr = setOverlay(setDesired(initialControllerState(), { mode: 'hr', targetBpm: 150 }), { ...overlayOf('dare-bolt', 'erg', 600)!, until: 60_000 })
    hr = tick({ ...hr, wantsSoftStart: false }, 1_000)
    expect((hr.effective as { watts: number }).watts).toBeLessThanOrEqual(DEFAULT_CONTROLLER_SETTINGS.hrErg.maxW)
  })
  it('asks the rider’s say-so: Dares mode, a deliberate wave, and room in the step', () => {
    expect(modeAllows('off', 'gift-tailwind')).toBe('no')
    expect(modeAllows('pranks', 'dare-bolt')).toBe('no')
    expect(modeAllows('pranks', 'gift-tailwind')).toBe('show')
    expect(modeAllows('wave', 'dare-bolt')).toBe('run')
    expect(deliberateWave('hands-free', false)).toBe(false)
    expect(deliberateWave('hands-free', true)).toBe(true)
    expect(deliberateWave('auto', true)).toBe(false)
    expect(deliberateWave('key', false)).toBe(true)
    expect(fitsStep('dare-bolt', 13)).toBe(false)
    expect(fitsStep('dare-bolt', 15)).toBe(true)
    expect(fitsStep('dare-hitch', null)).toBe(true)
  })
  it('needs readings for most of the effort, and counts a 0 W reading as one', () => {
    const j = new DareJudge('dare-bolt', 'slope', 250, 10)
    for (let t = 0; t <= 4; t += 0.25) j.push({ t, power: 300, cadence: 90 })
    expect(j.verdict()).toBeNull()
    for (let t = 4.25; t <= 10; t += 0.25) j.push({ t, power: 300, cadence: 90 })
    expect(j.verdict()).toBe('pass')
    const p = new DareJudge('dare-paparazzi', 'slope', null, 15)
    for (let t = 0; t <= 15; t += 0.25) p.push({ t, power: t > 8 && t < 11 ? 0 : 200, cadence: 90 })
    expect(p.verdict()).toBe('fail')
  })
  it('raises the new shields: a safety call, HR-ERG, a max effort, a manual ERG over 120 %', () => {
    const at = { movingS: 900, ftpTest: false, hr: 150, maxHr: 190, targetW: null, ftpW: 250, manualUntil: 0, now: 1_000 }
    expect(shieldNow({ ...at, safetyUntil: 2_000 })).toBe('safety')
    expect(shieldNow({ ...at, hrErg: true })).toBe('hard')
    expect(shieldNow({ ...at, maxEffort: true })).toBe('hard')
    expect(shieldNow({ ...at, ergW: 310 })).toBe('hard')
    expect(shieldNow({ ...at, ergW: 290 })).toBeNull()
    expect(stopsRunning('safety')).toBe(true)
  })
})

describe('shields, the budget and the storm’s split', () => {
  const at = { movingS: 900, ftpTest: false, hr: 150, maxHr: 190, targetW: 200, ftpW: 250, manualUntil: 0, now: 1_000 }
  it('raises shields for a test, a high heart rate, a hard step and the first five minutes', () => {
    expect(shieldNow(at)).toBeNull()
    expect(shieldNow({ ...at, ftpTest: true })).toBe('test')
    expect(shieldNow({ ...at, hr: 182 })).toBe('hr')
    expect(shieldNow({ ...at, targetW: 310 })).toBe('hard')
    expect(shieldNow({ ...at, movingS: 120 })).toBe('start')
    expect(shieldNow({ ...at, manualUntil: 5_000 })).toBe('manual')
    expect(stopsRunning('hr')).toBe(true)
    expect(stopsRunning('manual')).toBe(false)
  })
  it('keeps to the budget in any ten minutes', () => {
    const started = [{ at: 0, s: 30 }, { at: 60_000, s: 20 }]
    expect(fitsBudget(started, 10, 60, 120_000)).toBe(true)
    expect(fitsBudget(started, 20, 60, 120_000)).toBe(false)
    expect(fitsBudget(started, 20, 60, 601_000)).toBe(true)
    expect(fitsBudget(started, 10, 0, 0)).toBe(false)
  })
  it('splits payouts by what each put in, always adding up', () => {
    const s = splitByShare(67, [{ id: 'a', amount: 120 }, { id: 'b', amount: 50 }, { id: 'c', amount: 30 }])
    expect([...s.values()].reduce((a, b) => a + b, 0)).toBe(67)
    expect(s.get('a')).toBe(40)
    expect(boltThirds(200)).toEqual([67, 67, 66])
  })
})

describe('reactions and words', () => {
  it('flexes after three seconds over 150 % of FTP', () => {
    const r = new ReactWatch()
    let got: string | null = null
    for (let t = 0; t <= 3_500 && !got; t += 250) got = r.push({ t, power3s: 400, cadence: 100, ftpW: 250 })
    expect(got).toBe('flex')
  })
  it('gives a thumbs up for two quick spin-ups', () => {
    const r = new ReactWatch()
    const got: string[] = []
    for (let t = 0; t <= 20_000; t += 250) {
      const spin = (t > 13_000 && t < 14_500) || (t > 16_000 && t < 17_500)
      const x = r.push({ t, power3s: 200, cadence: spin ? 108 : 88, ftpW: 250 })
      if (x) got.push(x)
    }
    expect(got).toEqual(['thumbs'])
  })
  it('says the countdown and the wire’s highlights', () => {
    expect(warnWords('dare-bolt', 'Dana', false)).toBe('Bolt from Dana in 3… 2… 1.')
    expect(warnWords('dare-bolt', 'Dana', true)).toBe('A double bolt from Dana in 3… 2… 1.')
    expect(wireLine('Dana', { boltsPassed: 3, passed: 3, failed: 0 })).toBe('Dana grounded three bolts.')
    expect(wireLine('Dana', { boltsPassed: 0, passed: 1, failed: 0 })).toBeNull()
  })
})
