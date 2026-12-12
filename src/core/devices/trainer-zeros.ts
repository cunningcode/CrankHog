// Zero readings a trainer sends by mistake.
//
// A KICKR CORE (December 2026) now and then reports 0 W, or 0 rpm, for a
// moment while the rider is pedalling, far more often above 100 rpm: one
// notification of 0 W in the middle of 80 W ones, or 0 rpm for up to 7 s while
// it still reports the power. Passed on, a lone 0 W pulls that second down to
// three quarters of what the rider made, and seconds of 0 rpm under load look
// like the rider's cadence collapsing, so the spiral guard lets go of the ERG
// load. Neither is real: the flywheel can't stop and start again within a
// quarter of a second, and nobody makes power at 0 rpm.
//
// So a zero counts only once it has lasted ZERO_HOLD_MS, and 0 rpm only once
// 0 W has. Until then the zero isn't passed on at all: the reading is missing,
// not 0, and the hub holds the last value for its TTL. Anything above zero goes
// straight through, so a rider starting to pedal shows at once; a real stop
// shows a second later.

/** How long a trainer must keep saying 0 before it's believed. */
export const ZERO_HOLD_MS = 1000

export interface TrainerReading {
  powerW?: number
  cadenceRpm?: number
}

export class TrainerZeroFilter {
  /** When the trainer's current run of 0 W readings began (null: its power is above zero). */
  private powerZeroSince: number | null = null
  private cadenceZeroSince: number | null = null
  /** Whether this trainer reports power at all; one that doesn't has only time to go by. */
  private reportsPower = false

  /** The reading with every zero that isn't believable yet left out. */
  filter(reading: TrainerReading, now: number): TrainerReading {
    const out: TrainerReading = {}
    if (reading.powerW !== undefined) {
      this.reportsPower = true
      if (reading.powerW > 0) this.powerZeroSince = null
      else this.powerZeroSince ??= now
      if (reading.powerW > 0 || this.lasted(this.powerZeroSince, now)) out.powerW = reading.powerW
    }
    if (reading.cadenceRpm !== undefined) {
      if (reading.cadenceRpm > 0) this.cadenceZeroSince = null
      else this.cadenceZeroSince ??= now
      const believed = this.lasted(this.cadenceZeroSince, now) && (!this.reportsPower || this.lasted(this.powerZeroSince, now))
      if (reading.cadenceRpm > 0 || believed) out.cadenceRpm = reading.cadenceRpm
    }
    return out
  }

  /** Forgets every run of zeros (a new connection starts afresh). */
  reset(): void {
    this.powerZeroSince = null
    this.cadenceZeroSince = null
    this.reportsPower = false
  }

  private lasted(since: number | null, now: number): boolean {
    return since !== null && now - since >= ZERO_HOLD_MS
  }
}
