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

  it('never asks past the geared limit', () => {
    const top = run({ mode: 'sim', gradePct: 18 }, GEAR_COUNT, 10)
    expect(top.kind === 'sim' && top.gradePct).toBe(25)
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
    const gear = NEUTRAL_GEAR + 6
    const settings: ControllerSettings = { ...DEFAULT_CONTROLLER_SETTINGS, gear }
    const plain = setDesired(initialControllerState(), { mode: 'sim', gradePct: 2 })
    const dared = setOverlay(plain, { until: 60_000, ergScale: 1, ergFloorW: 0, gradeAdd: 10, gradeFloor: -100, levelScale: 1, levelAdd: 0 })
    const input = { now: 10_000, cadence: 90, power: 200, hr: null, paused: false, speedMps: 8 }
    const a = decide(plain, input, { settings }).state.effective
    const b = decide(dared, input, { settings }).state.effective
    expect(a.kind === 'sim' && b.kind === 'sim' && b.gradePct - a.gradePct).toBeCloseTo(10, 1)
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
