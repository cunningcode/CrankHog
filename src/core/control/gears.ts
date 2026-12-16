// Virtual gears for Slope (SIM) riding: a shifter's + and − change how hard
// the same hill feels, as a real gear would, with any trainer and any cassette.
//
// Gear 1 is the easiest and GEAR_COUNT the hardest; NEUTRAL_GEAR feels exactly
// like the gear the rider is in on the bike (ratio 1). Each gear is GEAR_STEP
// more than the one below, about what Zwift's virtual gears step.

export const GEAR_COUNT = 24
export const NEUTRAL_GEAR = 12
export const GEAR_STEP = 1.1

export const clampGear = (gear: number): number => Math.max(1, Math.min(GEAR_COUNT, Math.round(gear)))

/** How much bigger than the bike's real gear this virtual one is (1 at NEUTRAL_GEAR); a gear mid-shift is fractional. */
export function gearRatio(gear: number): number {
  const g = Number.isFinite(gear) ? Math.max(1, Math.min(GEAR_COUNT, gear)) : NEUTRAL_GEAR
  return GEAR_STEP ** (g - NEUTRAL_GEAR)
}

const G = 9.80665

/**
 * The grade to send the trainer so it feels like `gradePct` ridden in a gear `ratio` times the bike's own, %.
 *
 * In a gear k times bigger, the same flywheel speed v is k·v on the road, so the power the road asks is
 * k·v·(m·g·(crr + grade) + cw·k²·v²). The trainer works out its own resistance from the grade, crr and cw
 * we send at its speed v; keeping crr and cw as they are, the grade that asks that power is
 *   k·(crr + grade) − crr + cw·(k³ − 1)·v² / (m·g).
 * With no speed known the air term is left out (it is small at a standstill anyway).
 */
export function gearedGrade(gradePct: number, ratio: number, sim: { crr: number; cwKgPerM: number; massKg?: number }, speedMps: number | null | undefined, massKg: number): number {
  if (ratio === 1) return gradePct
  const g = gradePct / 100
  const v = speedMps !== null && speedMps !== undefined && Number.isFinite(speedMps) && speedMps > 0 ? speedMps : 0
  const m = sim.massKg ?? massKg
  const eff = ratio * (sim.crr + g) - sim.crr + (sim.cwKgPerM * (ratio ** 3 - 1) * v * v) / (m * G)
  return eff * 100
}

/** The most a geared grade may ask, either way, % (FTMS trainers top out around 20 to 25 %). */
export const GEARED_GRADE_LIMIT = 25
