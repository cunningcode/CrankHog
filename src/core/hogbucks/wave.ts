// Waving at friends who came to watch, hands-free (Ray's design, December
// 2026): spin up 15 rpm over the last ten seconds' average and hold it for two
// seconds, and the rider's figure waves at everyone who hasn't been greeted
// yet. Coasting for a second and a half waves too, but only when the rider
// turns it on: ERG sags the cadence and Road mode coasts by itself, so it'd
// wave on its own. Pure: the host feeds it the ride's cadence about once a
// second and asks it whether a wave just happened.

export interface WavePrefs {
  /** Spin up to wave (on by default). */
  handsFree: boolean
  /** Stop pedalling to wave (off by default). */
  coast: boolean
}

/** The cadence over the last ten seconds' average that waves, rpm, and how long it's held, ms. */
export const SPIN_UP_RPM = 15
export const SPIN_HOLD_MS = 2_000
/** The average the rise is measured from: this long before the hold, ms. */
export const BASELINE_MS = 10_000
/** A baseline at least this much, rpm: pedalling, not setting off from a stop (which isn't a wave). */
export const BASELINE_MIN_RPM = 50
/** How much of the baseline window must have readings, so a gap in the sensor isn't taken for a low average. */
const BASELINE_COVER = 0.7
/** Coasting this long waves (with the switch on), ms, after pedalling at least COAST_FROM_RPM. */
export const COAST_HOLD_MS = 1_500
export const COAST_FROM_RPM = 40
/** After a wave, none for this long, ms; and the cadence has to come back down before a spin-up waves again. */
export const WAVE_REST_MS = 6_000

export interface WaveSample {
  /** ms */
  t: number
  /** rpm; null when there's no reading. */
  cadence: number | null
}

/**
 * Watches the cadence for a hands-free wave. `push` a reading (about once a second or more often); it returns true on
 * the reading that makes a wave, then rests.
 */
export class WaveWatch {
  private readonly samples: WaveSample[] = []
  private restUntil = 0
  /** A spin-up waved and the cadence is still up: no second wave until it's come back down. */
  private spunUp = false
  private coastFrom: number | null = null
  private pedalled = false

  constructor(private prefs: WavePrefs) {}

  setPrefs(p: WavePrefs): void {
    this.prefs = p
  }

  /** A pause, or the ride ending: nothing carries over. */
  reset(): void {
    this.samples.length = 0
    this.spunUp = false
    this.coastFrom = null
    this.pedalled = false
  }

  push(s: WaveSample): boolean {
    const last = this.samples.at(-1)
    if (last && s.t <= last.t) return false
    this.samples.push(s)
    while (this.samples.length > 0 && s.t - this.samples[0]!.t > BASELINE_MS + SPIN_HOLD_MS + 2_000) this.samples.shift()
    const rpm = s.cadence ?? 0
    const coasting = s.cadence === null || rpm < 5
    // coasting: from the first reading at a stop, once the rider had been pedalling
    if (coasting) {
      if (this.coastFrom === null && this.pedalled) this.coastFrom = s.t
    } else {
      this.coastFrom = null
      if (rpm >= COAST_FROM_RPM) this.pedalled = true
    }
    if (s.t < this.restUntil) return false
    if (this.prefs.coast && this.coastFrom !== null && s.t - this.coastFrom >= COAST_HOLD_MS) {
      this.coastFrom = null
      this.pedalled = false
      return this.waved(s.t)
    }
    if (!this.prefs.handsFree) return false
    const base = this.baseline(s.t)
    if (base === null) return false
    const held = this.samples.filter((x) => x.t > s.t - SPIN_HOLD_MS && x.t <= s.t)
    // the hold: every reading in the last two seconds up, and readings across them (not one lone reading)
    const up = held.length >= 2 && held[0]!.t <= s.t - SPIN_HOLD_MS + 1_100 && held.every((x) => x.cadence !== null && x.cadence >= base + SPIN_UP_RPM)
    if (!up) {
      // back down near the baseline: the next spin-up may wave
      if (rpm < base + SPIN_UP_RPM / 2) this.spunUp = false
      return false
    }
    if (this.spunUp) return false
    this.spunUp = true
    return this.waved(s.t)
  }

  private waved(t: number): boolean {
    this.restUntil = t + WAVE_REST_MS
    return true
  }

  /** The average cadence over the ten seconds before the hold, or null without enough of it, or below pedalling. */
  private baseline(now: number): number | null {
    const from = now - SPIN_HOLD_MS - BASELINE_MS
    const to = now - SPIN_HOLD_MS
    const win = this.samples.filter((x) => x.t > from && x.t <= to && x.cadence !== null)
    if (win.length < 2) return null
    if (win.at(-1)!.t - win[0]!.t < BASELINE_MS * BASELINE_COVER) return null
    // pedalling all through it: setting off from a stop soon climbs over an average that takes in the stop, and isn't a wave
    if (win.some((x) => (x.cadence ?? 0) < COAST_FROM_RPM)) return null
    const avg = win.reduce((a, x) => a + (x.cadence ?? 0), 0) / win.length
    return avg >= BASELINE_MIN_RPM ? avg : null
  }
}
