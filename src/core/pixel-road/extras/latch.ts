// Whether the rider is over FTP, for what switches on there (laser eyes, a
// dragon's fire, the drake's smoke), with some give: on at FTP, off only below
// 95 % and not within 2 s of coming on. In ERG at FTP the 3 s power crosses it
// several times a second, and the beams would flicker. The Big Wheel's blur
// over 100 rpm is latched the same way.
import { BLUR_RPM } from '../../wardrobe'

/** On at this share of FTP… */
export const OVER_ON = 1
/** …off below this one… */
export const OVER_OFF = 0.95
/** …and not until it's been on this long, s. */
export const OVER_HOLD_S = 2

/** On at `onAt`, off only below `offBelow` and not within `holdS` of coming on: a reading that hovers never flickers it. */
class Latch {
  private on = false
  private since = -Infinity

  constructor(
    private readonly onAt: number,
    private readonly offBelow: number,
    private readonly holdS: number,
  ) {}

  /** Whether it's on now, given the reading (null when unknown, as nothing) at `nowS` seconds. */
  update(value: number | null, nowS: number): boolean {
    const v = value ?? 0
    if (!this.on && v >= this.onAt) {
      this.on = true
      this.since = nowS
    } else if (this.on && v < this.offBelow && nowS - this.since >= this.holdS) this.on = false
    return this.on
  }
}

export class OverFtp extends Latch {
  constructor() {
    super(OVER_ON, OVER_OFF, OVER_HOLD_S)
  }
}

/**
 * Whether the cadence is over BLUR_RPM, for the Big Wheel's front wheel blurring (wardrobe/bike-kinds.ts), with the
 * same give: on at 100 rpm, off only below 95 and not within 2 s of coming on, so a cadence hovering at 100 never
 * flickers it.
 */
export const SPIN_OFF = BLUR_RPM * 0.95
export class FastCadence extends Latch {
  constructor() {
    super(BLUR_RPM, SPIN_OFF, OVER_HOLD_S)
  }
}
