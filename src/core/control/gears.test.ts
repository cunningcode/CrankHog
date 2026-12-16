import { describe, expect, it } from 'vitest'
import { DEFAULT_CONTROLLER_SETTINGS, decide, initialControllerState, setDesired, setOverlay, TrainerController, type ControllerSettings, type Desired } from './trainer-controller'
import { clampGear, GEAR_COUNT, GEAR_STEP, gearedGrade, gearRatio, NEUTRAL_GEAR } from './gears'

const sim = { crr: 0.0033, cwKgPerM: 0.51 }

describe('gear ratios', () => {
  it('is the bike’s own gear in the middle, a step each way', () => {
    expect(gearRatio(NEUTRAL_GEAR)).toBe(1)
    expect(gearRatio(NEUTRAL_GEAR + 1)).toBeCloseTo(GEAR_STEP)
    expect(gearRatio(NEUTRAL_GEAR - 1)).toBeCloseTo(1 / GEAR_STEP)
    expect(gearRatio(1)).toBeLessThan(0.4)
    expect(gearRatio(GEAR_COUNT)).toBeGreaterThan(2.5)
  })

  it('stays on the cassette', () => {
    expect(clampGear(0)).toBe(1)
    expect(clampGear(99)).toBe(GEAR_COUNT)
    expect(gearRatio(-5)).toBe(gearRatio(1))
  })
})

describe('gearedGrade', () => {
  it('leaves the grade alone in the bike’s own gear', () => {
    expect(gearedGrade(7.5, 1, sim, 8, 83.5)).toBe(7.5)
  })

  it('asks the power the road would in the virtual gear', () => {
    const m = 83.5
    const v = 6
    for (const k of [0.5, 1.6]) {
      const g = gearedGrade(5, k, sim, v, m) / 100
      // what the trainer asks at its speed v with the grade we send
      const trainerW = v * (m * 9.80665 * (sim.crr + g) + sim.cwKgPerM * v * v)
      // what the road asks at k·v on 5 %
      const roadW = k * v * (m * 9.80665 * (sim.crr + 0.05) + sim.cwKgPerM * (k * v) ** 2)
      expect(trainerW).toBeCloseTo(roadW, 6)
    }
  })

  it('is easier down the gears and harder up them, standing still too', () => {
    expect(gearedGrade(5, 0.5, sim, null, 83.5)).toBeLessThan(5)
    expect(gearedGrade(5, 2, sim, 0, 83.5)).toBeGreaterThan(5)
  })
})

describe('the controller in a virtual gear', () => {
  const run = (desired: Desired, gear: number, speedMps = 0) => {
    const settings: ControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS, gear }
    const s = setDesired(initialControllerState(), desired)
    return decide(s, { now: 10_000, cadence: 90, power: 200, hr: null, paused: false, speedMps }, { settings }).state.effective
  }

  it('sends the geared grade on Slope', () => {
    expect(run({ mode: 'sim', gradePct: 5 }, NEUTRAL_GEAR)).toMatchObject({ kind: 'sim', gradePct: 5 })
    const easy = run({ mode: 'sim', gradePct: 5 }, NEUTRAL_GEAR - 4)
    const hard = run({ mode: 'sim', gradePct: 5 }, NEUTRAL_GEAR + 4)
    expect(easy.kind === 'sim' && easy.gradePct).toBeLessThan(5)
    expect(hard.kind === 'sim' && hard.gradePct).toBeGreaterThan(5)
  })

  it('never asks past the rider’s Grade limit (20 % by default)', () => {
    const top = run({ mode: 'sim', gradePct: 18 }, GEAR_COUNT, 10)
    expect(top.kind === 'sim' && top.gradePct).toBe(20)
  })

  it('holds a lower Grade limit in any gear', () => {
    const settings: ControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS, gear: NEUTRAL_GEAR + 6, slope: { ...DEFAULT_CONTROLLER_SETTINGS.slope, limitPct: 8 } }
    const s = setDesired(initialControllerState(), { mode: 'sim', gradePct: 0 })
    const e = decide(s, { now: 10_000, cadence: 90, power: 200, hr: null, paused: false, speedMps: 8 }, { settings }).state.effective
    expect(e.kind === 'sim' && e.gradePct).toBe(8)
  })

  it('scales the brake on Level', () => {
    expect(run({ mode: 'resistance', pct: 30 }, NEUTRAL_GEAR)).toEqual({ kind: 'resistance', pct: 30 })
    expect(run({ mode: 'resistance', pct: 30 }, NEUTRAL_GEAR + 1)).toEqual({ kind: 'resistance', pct: 33 })
    expect(run({ mode: 'resistance', pct: 60 }, GEAR_COUNT)).toEqual({ kind: 'resistance', pct: 100 })
  })

  it('leaves ERG alone', () => {
    expect(run({ mode: 'erg', watts: 200 }, GEAR_COUNT)).toMatchObject({ kind: 'erg' })
  })
})

describe('a gear and a dare', () => {
  it('gears only the ride’s own grade, the dare’s extra on top as it is', () => {
    const gear = NEUTRAL_GEAR + 2
    const settings: ControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS, gear }
    const plain = setDesired(initialControllerState(), { mode: 'sim', gradePct: 2 })
    const dared = setOverlay(plain, { until: 60_000, ergScale: 1, ergFloorW: 0, gradeAdd: 10, gradeFloor: -100, levelScale: 1, levelAdd: 0 })
    const input = { now: 10_000, cadence: 90, power: 200, hr: null, paused: false, speedMps: 5 }
    const a = decide(plain, input, { settings }).state.effective
    const b = decide(dared, input, { settings }).state.effective
    // well under the limit both ways, so the extra is all that differs
    expect(a.kind === 'sim' && a.gradePct).toBeGreaterThan(2)
    expect(a.kind === 'sim' && b.kind === 'sim' && b.gradePct - a.gradePct).toBeCloseTo(10, 1)
  })
})

describe('a gear, a dare and the limit', () => {
  it('a wall dare on a climb in the top gear stays within the limit', () => {
    const settings: ControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS, gear: GEAR_COUNT }
    const plain = setDesired(initialControllerState(), { mode: 'sim', gradePct: 10 })
    const dared = setOverlay(plain, { until: 60_000, ergScale: 1, ergFloorW: 0, gradeAdd: 10, gradeFloor: -100, levelScale: 1, levelAdd: 0 })
    const e = decide(dared, { now: 10_000, cadence: 90, power: 200, hr: null, paused: false, speedMps: 6 }, { settings }).state.effective
    expect(e.kind === 'sim' && e.gradePct).toBe(20)
  })
})

describe('a shift', () => {
  it('eases in over about a second', () => {
    const c = new TrainerController()
    c.setDesired({ mode: 'sim', gradePct: 0 })
    const tick = (now: number) => {
      c.tick({ now, cadence: 90, power: 200, hr: null, paused: false, speedMps: 0 })
      const e = c.snapshot.effective
      return e.kind === 'sim' ? e.gradePct : NaN
    }
    expect(tick(0)).toBe(0)
    c.updateSettings({ gear: NEUTRAL_GEAR + 1 })
    const target = gearedGrade(0, gearRatio(NEUTRAL_GEAR + 1), sim, 0, 83.5)
    const half = tick(500)
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(target)
    expect(tick(1000)).toBeCloseTo(target, 2)
  })
})

describe('several clicks', () => {
  it('ease in together over about a second', () => {
    const c = new TrainerController()
    c.setDesired({ mode: 'resistance', pct: 30 })
    const tick = (now: number) => {
      c.tick({ now, cadence: 90, power: 200, hr: null, paused: false, speedMps: 0 })
      const e = c.snapshot.effective
      return e.kind === 'resistance' ? e.pct : NaN
    }
    tick(0)
    c.updateSettings({ gear: NEUTRAL_GEAR + 4 })
    const target = Math.min(100, Math.round(30 * gearRatio(NEUTRAL_GEAR + 4) * 10) / 10)
    expect(tick(500)).toBeLessThan(target)
    expect(tick(1000)).toBeCloseTo(target, 1)
  })

  it('reach the trainer as a ramp, several commands a second', async () => {
    const sent: number[] = []
    const c = new TrainerController()
    c.bind({ send: async (cmd) => (cmd.kind === 'sim' && sent.push(cmd.gradePct), 'ok') })
    c.setDesired({ mode: 'sim', gradePct: 2 })
    let now = 0
    const step = async () => {
      c.tick({ now, cadence: 90, power: 200, hr: null, paused: false, speedMps: 6 })
      await Promise.resolve()
      await Promise.resolve()
      now += 250
    }
    for (let i = 0; i < 8; i++) await step()
    const before = sent.length
    c.updateSettings({ gear: NEUTRAL_GEAR + 1 })
    for (let i = 0; i < 4; i++) await step()
    expect(sent.length - before).toBeGreaterThanOrEqual(3)
  })
})
