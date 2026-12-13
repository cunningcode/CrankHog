import { describe, expect, it } from 'vitest'
import type { TrainerCommand } from '../devices/types'
import {
  DEFAULT_CONTROLLER_SETTINGS,
  type ControllerInputs,
  type ControllerSettings,
  type ControllerState,
  type Desired,
  TrainerController,
  acknowledge,
  clampToRange,
  decide,
  gradeForWatts,
  initialControllerState,
  markSent,
  markUnknown,
  OVERLAY_RAMP_MS,
  scaleGrade,
  setDesired,
  SIM_MASS_KG,
} from './trainer-controller'

const settings: ControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS, ergSoftStartS: 0 }

/** Drives decide() at 4 Hz for `seconds`, acknowledging every command as OK. */
function run(
  state: ControllerState,
  seconds: number,
  inputs: (t: number) => Partial<ControllerInputs>,
  cfg: ControllerSettings = settings,
  t0 = 0,
): { state: ControllerState; sent: { t: number; cmd: TrainerCommand }[]; end: number } {
  const sent: { t: number; cmd: TrainerCommand }[] = []
  let s = state
  let t = t0
  for (; t < t0 + seconds * 1000; t += 250) {
    const res = decide(s, { now: t, cadence: 90, power: null, hr: null, paused: false, ...inputs(t) }, { settings: cfg })
    s = res.state
    if (res.command) {
      s = acknowledge(markSent(s, t), res.command, 'ok')
      sent.push({ t, cmd: res.command })
    }
  }
  return { state: s, sent, end: t }
}

const withDesired = (d: Desired) => setDesired(initialControllerState(), d)

describe('ERG basics', () => {
  it('sends the target once, then stays quiet', () => {
    const { sent } = run(withDesired({ mode: 'erg', watts: 200 }), 10, () => ({}))
    expect(sent).toEqual([{ t: 0, cmd: { kind: 'erg', watts: 200 } }])
  })

  it('applies intensity and offset', () => {
    const cfg = { ...settings, intensityPct: 105, ergOffsetW: 5 }
    const { sent } = run(withDesired({ mode: 'erg', watts: 200 }), 1, () => ({}), cfg)
    expect(sent[0]?.cmd).toEqual({ kind: 'erg', watts: 215 })
  })

  it('honours the deadband and the minimum command interval on a ramp', () => {
    let s = withDesired({ mode: 'erg', watts: 100 })
    const sent: number[] = []
    for (let t = 0; t < 10_000; t += 250) {
      s = setDesired(s, { mode: 'erg', watts: 100 + t / 100 }) // +10 W/s
      const r = decide(s, { now: t, cadence: 90, power: null, hr: null, paused: false }, { settings })
      s = r.state
      if (r.command) {
        s = acknowledge(markSent(s, t), r.command, 'ok')
        sent.push(t)
      }
    }
    // at most one per second
    for (let i = 1; i < sent.length; i++) expect(sent[i]! - sent[i - 1]!).toBeGreaterThanOrEqual(1000)
    expect(sent.length).toBeGreaterThanOrEqual(9)
  })

  it('clamps to the trainer power range and step', () => {
    expect(clampToRange(1234, { min: 0, max: 1000, step: 1 })).toBe(1000)
    expect(clampToRange(203, { min: 0, max: 2000, step: 5 })).toBe(205)
  })
})

describe('soft start', () => {
  it('ramps from the rider’s current power to target over the configured time', () => {
    const cfg = { ...settings, ergSoftStartS: 10 }
    const { sent } = run(withDesired({ mode: 'erg', watts: 250 }), 12, () => ({ power: 50 }), cfg)
    const watts = sent.map((x) => (x.cmd as { watts: number }).watts)
    expect(watts[0]).toBeGreaterThanOrEqual(50)
    expect(watts[0]).toBeLessThan(70)
    expect(watts.at(-1)).toBe(250)
    // monotonic increase
    for (let i = 1; i < watts.length; i++) expect(watts[i]!).toBeGreaterThanOrEqual(watts[i - 1]!)
  })

  it('re-arms after a pause', () => {
    const cfg = { ...settings, ergSoftStartS: 10 }
    let r = run(withDesired({ mode: 'erg', watts: 200 }), 15, () => ({ power: 200 }), cfg)
    r = run(r.state, 5, () => ({ paused: true }), cfg, r.end)
    expect(r.sent[0]?.cmd).toEqual({ kind: 'resistance', pct: cfg.pausedResistancePct })
    r = run(r.state, 3, () => ({ power: 20 }), cfg, r.end)
    const first = r.sent[0]?.cmd as { kind: string; watts: number }
    expect(first.kind).toBe('erg')
    expect(first.watts).toBeLessThan(60)
  })

  it('ends on the exact target when the last ramp step rounds to just under it', () => {
    // From 189 W the ramp climbs 1.1 W/s. Sent at most once a second and only 2 W apart, its last
    // step was 199 W: inside the 2 W deadband of 200 W, so the target itself never went out.
    const cfg = { ...settings, ergSoftStartS: 10 }
    const { state, sent } = run(withDesired({ mode: 'erg', watts: 200 }), 15, () => ({ power: 189 }), cfg)
    expect(sent.at(-1)?.cmd).toEqual({ kind: 'erg', watts: 200 })
    expect(state.applied).toEqual({ kind: 'erg', watts: 200 })
    expect(state.guard).toBe('none')
  })

  it('ends on the exact target from any starting power', () => {
    const cfg = { ...settings, ergSoftStartS: 10 }
    for (let power = 0; power < 190; power++) {
      const { state } = run(withDesired({ mode: 'erg', watts: 200 }), 15, () => ({ power }), cfg)
      expect(state.applied, `from ${power} W`).toEqual({ kind: 'erg', watts: 200 })
    }
  })

  it('still ignores 1 W jitter in the target once the soft start is over', () => {
    const cfg = { ...settings, ergSoftStartS: 10 }
    const start = run(withDesired({ mode: 'erg', watts: 200 }), 15, () => ({ power: 189 }), cfg)
    const up = run(setDesired(start.state, { mode: 'erg', watts: 201 }), 3, () => ({ power: 200 }), cfg, start.end)
    const down = run(setDesired(up.state, { mode: 'erg', watts: 199 }), 3, () => ({ power: 200 }), cfg, up.end)
    expect([...up.sent, ...down.sent]).toEqual([])
    expect(down.state.applied).toEqual({ kind: 'erg', watts: 200 })
  })
})

describe('spiral-of-death guard', () => {
  it('releases to light resistance when cadence collapses and recovers with a soft start', () => {
    const cfg = { ...settings, ergSoftStartS: 10 }
    const g = cfg.spiralGuard
    let r = run(withDesired({ mode: 'erg', watts: 300 }), 12, () => ({ power: 300, cadence: 85 }), cfg)
    // cadence sags below 45 for >4 s
    r = run(r.state, 5, () => ({ power: 280, cadence: 38 }), cfg, r.end)
    expect(r.state.guard).toBe('spiral')
    expect(r.sent.at(-1)?.cmd).toEqual({ kind: 'resistance', pct: g.releasePct })
    // rider spins back up to 55+ for >3 s
    r = run(r.state, 4, () => ({ power: 120, cadence: 60 }), cfg, r.end)
    expect(r.state.guard).toBe('soft-start')
    const last = r.sent.at(-1)?.cmd as { kind: string; watts: number }
    expect(last.kind).toBe('erg')
    expect(last.watts).toBeLessThan(300)
  })

  it('never trips on a standing start or a slow spin-up: it arms once the rider is pedalling', () => {
    // the ride starts with the cranks still, then the rider pedals at 50: the trainer holds the target throughout
    let r = run(withDesired({ mode: 'erg', watts: 150 }), 10, () => ({ power: 0, cadence: 0 }))
    r = run(r.state, 20, () => ({ power: 150, cadence: 50 }), settings, r.end)
    expect(r.state.guard).not.toBe('spiral')
    expect(r.state.effective).toMatchObject({ kind: 'erg', watts: 150 })
  })

  it('holds ERG at a steady 60 rpm, and only releases on a real collapse after pedalling', () => {
    let r = run(withDesired({ mode: 'erg', watts: 200 }), 15, () => ({ power: 200, cadence: 60 }))
    expect(r.state.guard).toBe('none')
    r = run(r.state, 6, () => ({ power: 150, cadence: 30 }), settings, r.end)
    expect(r.state.guard).toBe('spiral')
  })

  it('re-arms after a pause, so restarting from a stop does not release ERG', () => {
    let r = run(withDesired({ mode: 'erg', watts: 200 }), 15, () => ({ power: 200, cadence: 85 }))
    r = run(r.state, 3, () => ({ power: 0, cadence: 0, paused: true }), settings, r.end)
    r = run(r.state, 10, () => ({ power: 30, cadence: 20 }), settings, r.end)
    expect(r.state.guard).not.toBe('spiral')
  })

  it('does not trigger on a brief dip', () => {
    let r = run(withDesired({ mode: 'erg', watts: 300 }), 2, () => ({ cadence: 85 }))
    r = run(r.state, 2, () => ({ cadence: 40 }), settings, r.end)
    r = run(r.state, 2, () => ({ cadence: 85 }), settings, r.end)
    expect(r.state.guard).toBe('none')
  })

  it('ignores missing cadence (never guesses)', () => {
    const r = run(withDesired({ mode: 'erg', watts: 300 }), 10, () => ({ cadence: null }))
    expect(r.state.guard).toBe('none')
  })
})

describe('SIM', () => {
  it('scales uphill and downhill separately and caps', () => {
    const slope = { uphillPct: 100, downhillPct: 50, limitPct: 20 }
    expect(scaleGrade(8, slope)).toBe(8)
    expect(scaleGrade(-8, slope)).toBe(-4)
    expect(scaleGrade(30, slope)).toBe(20)
    expect(scaleGrade(-60, slope)).toBe(-20)
    expect(scaleGrade(8, { uphillPct: 50, downhillPct: 25, limitPct: 20 })).toBe(4)
  })

  it('sends grade changes beyond the deadband only', () => {
    let s = withDesired({ mode: 'sim', gradePct: 2 })
    let r = run(s, 2, () => ({}))
    expect(r.sent).toHaveLength(1)
    s = setDesired(r.state, { mode: 'sim', gradePct: 2.05 })
    r = run(s, 2, () => ({}), settings, r.end)
    expect(r.sent).toHaveLength(0)
    s = setDesired(r.state, { mode: 'sim', gradePct: 3 })
    r = run(s, 2, () => ({}), settings, r.end)
    expect(r.sent[0]?.cmd).toMatchObject({ kind: 'sim', gradePct: 3 })
  })
})

describe('HR-ERG', () => {
  it('raises watts when HR is below target and lowers when above', () => {
    let r = run(withDesired({ mode: 'hr', targetBpm: 140 }), 30, () => ({ hr: 120, power: 150 }))
    const up = (r.sent.at(-1)?.cmd as { watts: number }).watts
    expect(up).toBeGreaterThan(150)
    r = run(r.state, 60, () => ({ hr: 160, power: up }), settings, r.end)
    const down = (r.sent.at(-1)?.cmd as { watts: number }).watts
    expect(down).toBeLessThan(up)
  })

  it('holds the target while the rider is stopped instead of winding it up', () => {
    let r = run(withDesired({ mode: 'hr', targetBpm: 140 }), 10, () => ({ hr: 135, power: 150 }))
    const before = r.state.hrErg.watts!
    r = run(r.state, 60, () => ({ hr: 100, power: 0, cadence: 0 }), settings, r.end)
    expect(r.state.hrErg.watts).toBe(before)
  })
})

describe('releasing the trainer', () => {
  it('lets go once when control ends, so the last ERG target is not left on', () => {
    let r = run(withDesired({ mode: 'erg', watts: 300 }), 3, () => ({ power: 300 }))
    r = run(setDesired(r.state, { mode: 'idle' }), 10, () => ({ power: 300 }), settings, r.end)
    expect(r.sent.map((x) => x.cmd)).toEqual([{ kind: 'resistance', pct: settings.pausedResistancePct }])
  })

  it('sends nothing on idle when it never had control', () => {
    expect(run(withDesired({ mode: 'idle' }), 5, () => ({})).sent).toEqual([])
    expect(run(markUnknown(withDesired({ mode: 'idle' })), 5, () => ({})).sent).toEqual([])
  })
})

describe('reconnect / rebind', () => {
  it('reapplies the current target after markUnknown', () => {
    let r = run(withDesired({ mode: 'erg', watts: 220 }), 3, () => ({ power: 220 }))
    expect(r.sent).toHaveLength(1)
    r = run(markUnknown(r.state), 1, () => ({ power: 220 }), settings, r.end)
    expect(r.sent[0]?.cmd).toEqual({ kind: 'erg', watts: 220 })
  })

  it('reapplies the exact target after a reconnect, without a soft start', () => {
    let r = run(withDesired({ mode: 'erg', watts: 280 }), 15, () => ({ power: 280 }))
    r = run(markUnknown(r.state), 1, () => ({ power: 160 }), settings, r.end)
    expect(r.sent[0]?.cmd).toEqual({ kind: 'erg', watts: 280 })
    expect(r.state.guard).toBe('none')
  })

  it('backs off after the trainer refuses control, instead of retrying every tick', () => {
    let s = withDesired({ mode: 'erg', watts: 200 })
    let d = decide(s, { now: 0, cadence: 90, power: 200, hr: null, paused: false }, { settings })
    s = acknowledge(markSent(d.state, 0), d.command!, 'not-permitted')
    for (const now of [250, 1000, 4750]) {
      d = decide(s, { now, cadence: 90, power: 200, hr: null, paused: false }, { settings })
      expect(d.command).toBeNull()
      s = d.state
    }
    d = decide(s, { now: 5000, cadence: 90, power: 200, hr: null, paused: false }, { settings })
    expect(d.command).toEqual({ kind: 'erg', watts: 200 })
  })

  it('a failed send is retried', () => {
    let s = withDesired({ mode: 'erg', watts: 200 })
    let d = decide(s, { now: 0, cadence: 90, power: null, hr: null, paused: false }, { settings })
    s = acknowledge(markSent(d.state, 0), d.command!, 'timeout')
    d = decide(s, { now: 1000, cadence: 90, power: null, hr: null, paused: false }, { settings })
    expect(d.command).toEqual({ kind: 'erg', watts: 200 })
  })
})

describe('TrainerController (stateful wrapper)', () => {
  it('sends through the bound sink and reapplies on rebind', async () => {
    const got: TrainerCommand[] = []
    const sink = { send: async (c: TrainerCommand) => (got.push(c), 'ok' as const) }
    const c = new TrainerController({ ...settings })
    c.bind(sink)
    c.setDesired({ mode: 'erg', watts: 180 })
    c.tick({ now: 0, cadence: 90, power: 180, hr: null, paused: false })
    await Promise.resolve()
    await Promise.resolve()
    c.tick({ now: 1000, cadence: 90, power: 180, hr: null, paused: false })
    await Promise.resolve()
    expect(got).toEqual([{ kind: 'erg', watts: 180 }])
    c.bind(sink)
    c.tick({ now: 1250, cadence: 90, power: 180, hr: null, paused: false })
    await Promise.resolve()
    expect(got).toHaveLength(2)
  })

  it('reports control loss', async () => {
    const events: string[] = []
    const c = new TrainerController({ ...settings })
    c.on((e) => events.push(e.type))
    c.bind({ send: async () => 'not-permitted' as const })
    c.setDesired({ mode: 'erg', watts: 150 })
    c.tick({ now: 0, cadence: 90, power: null, hr: null, paused: false })
    await new Promise((r) => setTimeout(r, 0))
    expect(events).toContain('control-lost')
  })

  it('adjusts intensity within 50-200 %', () => {
    const c = new TrainerController({ ...settings })
    expect(c.adjustIntensity(+5)).toBe(105)
    expect(c.adjustIntensity(-200)).toBe(50)
    expect(c.adjustIntensity(+500)).toBe(200)
  })
})

describe('handing ERG to Slope (a boar chase)', () => {
  /** What the trainer's sim physics asks at a grade (after slope scaling) and speed, W. */
  const watts = (gradePct: number, v: number, s: ControllerSettings) => {
    const th = Math.atan(gradePct / 100)
    return v * ((s.sim.massKg ?? SIM_MASS_KG) * 9.80665 * (s.sim.crr + Math.sin(th)) + s.sim.cwKgPerM * v * v)
  }
  /** A controller in ERG at `w`, the rider at `v` m/s, ticking at 4 Hz; what it sends from `from` ms for `ms`. */
  function chase(w: number, v: number, cfg: ControllerSettings, gradePct: number, hold = 3_000) {
    const sent: { t: number; cmd: TrainerCommand }[] = []
    const c = new TrainerController(cfg)
    c.bind({ send: async (cmd: TrainerCommand) => void sent.push({ t: Date.now(), cmd }), powerRange: undefined } as never)
    c.setDesired({ mode: 'erg', watts: w })
    let t = 0
    const tick = () => c.tick({ now: (t += 250), cadence: 90, power: w, hr: null, paused: false, speedMps: v })
    for (let k = 0; k < 8; k++) tick()
    c.setOverlay({ ergScale: 1, ergFloorW: 0, gradeAdd: 0, gradeFloor: -Infinity, levelScale: 1, levelAdd: 0, ergAs: { mode: 'sim', gradePct } }, 60_000)
    const grades: { t: number; g: number; from: number }[] = []
    const from = t
    for (let k = 0; k < hold / 250; k++) {
      tick()
      const e = c.snapshot.effective
      if (e.kind === 'sim') grades.push({ t: t - from, g: e.gradePct, from: c.snapshot.overlay?.fromGradePct ?? NaN })
    }
    return grades
  }

  it('starts from the grade that asks what ERG was asking at the rider’s speed, then eases to the chase’s', () => {
    const cfg: ControllerSettings = { ...settings, slope: { uphillPct: 100, downhillPct: 50, limitPct: 20 } }
    // 150 W of recovery at a virtual 40 km/h (11.1 m/s): level would ask far more
    const g = chase(150, 11.1, cfg, 5)
    expect(watts(g[0]!.g, 11.1, cfg) / 150).toBeGreaterThan(0.95)
    expect(watts(g[0]!.g, 11.1, cfg) / 150).toBeLessThan(1.05)
    expect(watts(0, 11.1, cfg)).toBeGreaterThan(250)
    // it climbs over about two seconds, never jumping
    for (let i = 1; i < g.length; i++) expect(g[i]!.g - g[i - 1]!.g).toBeLessThan(2.5)
    // up to the chase's grade, never more than OVERLAY_GRADE_JUMP over where it started (the ride's grade, before scaling)
    expect(g.at(-1)!.g).toBeCloseTo(scaleGrade(Math.min(5, g[0]!.from + 10), cfg.slope), 1)
  })

  it('carries on from the grade it’s on into the next leg, and starts at the easier of level and its own grade with no speed', () => {
    const c = new TrainerController(settings)
    c.setDesired({ mode: 'erg', watts: 200 })
    c.tick({ now: 0, cadence: 90, power: 200, hr: null, paused: false, speedMps: null })
    const shape = { ergScale: 1, ergFloorW: 0, gradeAdd: 0, gradeFloor: -Infinity, levelScale: 1, levelAdd: 0 }
    c.setOverlay({ ...shape, ergAs: { mode: 'sim', gradePct: 4 } }, 30_000)
    expect(c.snapshot.overlay?.fromGradePct).toBe(0)
    c.tick({ now: 1_000, cadence: 90, power: 200, hr: null, paused: false, speedMps: null })
    c.tick({ now: 2_000, cadence: 90, power: 200, hr: null, paused: false, speedMps: null })
    c.setOverlay({ ...shape, ergAs: { mode: 'sim', gradePct: 1.5 } }, 60_000)
    // half way up to 4 % (a second after its first command) as the second leg is laid: it starts there
    expect(c.snapshot.overlay?.fromGradePct).toBeCloseTo(2, 1)
  })

  describe('never a step to the chase’s grade, with a speed to start from or without', () => {
    const shape = { ergScale: 1, ergFloorW: 0, gradeAdd: 0, gradeFloor: -Infinity, levelScale: 1, levelAdd: 0, ergAs: { mode: 'sim' as const, gradePct: 4 } }
    /** The grades a controller sends for 4 s after the hand-off, at 4 Hz, with `speedMps`, laid as `lay` says. */
    function handOff(speedMps: number | null, lay: 'in ERG' | 'before ERG') {
      const c = new TrainerController(settings)
      const sent: TrainerCommand[] = []
      c.bind({ send: async (cmd: TrainerCommand) => void sent.push(cmd), powerRange: undefined } as never)
      let t = 0
      const tick = () => c.tick({ now: (t += 250), cadence: 90, power: 200, hr: null, paused: false, speedMps })
      if (lay === 'in ERG') {
        c.setDesired({ mode: 'erg', watts: 200 })
        for (let k = 0; k < 8; k++) tick()
        c.setOverlay(shape, 60_000)
      } else {
        // laid while the ride wasn't in ERG yet (nothing to stamp a start from), then ERG
        c.setDesired({ mode: 'sim', gradePct: 0 })
        for (let k = 0; k < 8; k++) tick()
        c.setOverlay(shape, 60_000)
        c.setDesired({ mode: 'erg', watts: 200 })
      }
      const at = t
      const g: { t: number; g: number }[] = []
      for (let k = 0; k < 16; k++) {
        tick()
        const e = c.snapshot.effective
        if (e.kind === 'sim') g.push({ t: t - at, g: e.gradePct })
      }
      return { g, from: c.snapshot.overlay?.fromGradePct }
    }
    const top = scaleGrade(4, settings.slope)
    /**
     * The most a 250 ms tick may move on a ramp from the ride grade `from` to 4 %: the climb spread over OVERLAY_RAMP_MS,
     * through the steeper of the rider's slope scalings (and the 0.01 % sent).
     */
    const step = (from: number) => (((4 - from) * 250) / OVERLAY_RAMP_MS) * (Math.max(settings.slope.uphillPct, settings.slope.downhillPct) / 100) + 0.011

    for (const lay of ['in ERG', 'before ERG'] as const)
      it(`eases from level with no speed (laid ${lay}): 0 % first, the chase’s grade only after OVERLAY_RAMP_MS, never a step`, () => {
        const { g, from } = handOff(null, lay)
        expect(from).toBe(0)
        expect(g[0]!.g).toBe(0)
        for (const x of g) if (x.t - g[0]!.t < OVERLAY_RAMP_MS) expect(x.g).toBeLessThan(top)
        expect(g.find((x) => x.t - g[0]!.t >= OVERLAY_RAMP_MS)!.g).toBeCloseTo(top, 5)
        for (let i = 1; i < g.length; i++) expect(Math.abs(g[i]!.g - g[i - 1]!.g)).toBeLessThanOrEqual(step(0))
      })

    it('with a speed, starts from the grade that asks what ERG was asking, and still never steps', () => {
      const { g, from } = handOff(8, 'in ERG')
      expect(from).toBeCloseTo(gradeForWatts(200, 8, settings)!, 5)
      expect(g[0]!.g).toBeCloseTo(scaleGrade(Math.min(4, from!), settings.slope), 1)
      expect(g.find((x) => x.t - g[0]!.t >= OVERLAY_RAMP_MS)!.g).toBeCloseTo(top, 5)
      for (let i = 1; i < g.length; i++) expect(Math.abs(g[i]!.g - g[i - 1]!.g)).toBeLessThanOrEqual(step(from!))
    })
  })

  it('works the starting grade from the trainer’s own physics, through the rider’s slope scaling', () => {
    const half: ControllerSettings = { ...settings, slope: { uphillPct: 50, downhillPct: 50, limitPct: 20 } }
    const full: ControllerSettings = { ...settings, slope: { uphillPct: 100, downhillPct: 100, limitPct: 20 } }
    const a = gradeForWatts(400, 8, full)!
    expect(gradeForWatts(400, 8, half)).toBeCloseTo(a * 2, 5)
    expect(gradeForWatts(400, null, full)).toBeNull()
    expect(gradeForWatts(400, 0.5, full)).toBeNull()
  })
})
