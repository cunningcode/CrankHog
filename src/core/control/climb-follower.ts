// A KICKR CLIMB on a ride with a road, where the trainer isn't riding that
// road's grade (ERG, HR or Level): the tilt it should be at. In Road and Slope
// the KICKR tilts it by itself, so nothing goes out then. Scaled by the
// rider's Trainer feel, as Road's grade is, so a hill tilts the bike the same
// in either. Pure but for what it last sent.
import { trainerGrade, type SlopeScaling } from '../physics/grade'

/** The road is eased in over about this long: a front wheel going up is slower than a number. */
const EASE_MS = 2_000
/** Less than this isn't worth moving the bike for, %. */
const STEP_PCT = 0.5
const EVERY_MS = 1_500

export interface ClimbInputs {
  now: number
  /** A ride is recording. */
  riding: boolean
  /** The rider wants the CLIMB on the hills for this ride. */
  follow: boolean
  /** What the trainer is asked for. */
  mode: 'idle' | 'erg' | 'resistance' | 'sim' | 'hr'
  /** The road's grade where the rider is, or null with no road. */
  gradePct: number | null
  slope: SlopeScaling
}

export class ClimbFollower {
  private eased: number | null = null
  private easedAt = 0
  private sent: number | null = null
  private sentAt = -Infinity
  /** The bike may be on a hill of this ride's: it's brought level when the ride (or following) ends. */
  private raised = false

  /** The tilt to send now, %, or null for none. */
  update(i: ClimbInputs): number | null {
    if (!i.riding || !i.follow) return this.level(i.now)
    if (i.mode === 'sim') {
      // the KICKR has it: where it leaves the bike isn't known here
      this.raised = true
      this.eased = this.sent = null
      return null
    }
    if (i.mode === 'idle') return null
    if (i.gradePct === null) return this.level(i.now)
    const want = trainerGrade(i.gradePct, i.slope)
    const dt = Math.max(0, i.now - this.easedAt)
    this.eased = this.eased === null ? want : (this.eased as number) + (want - (this.eased as number)) * (1 - Math.exp(-dt / EASE_MS))
    this.easedAt = i.now
    if (i.now - this.sentAt < EVERY_MS) return null
    // the last bit, once the ease is all but there
    const next = Math.abs(want - this.eased) < 0.1 ? want : this.eased
    if (this.sent !== null && Math.abs(next - this.sent) < STEP_PCT) return null
    return this.send(next, i.now)
  }

  /** The last tilt didn't go out, or the trainer is a new one: the next goes whatever it is. */
  forget(): void {
    this.sent = null
  }

  private level(now: number): number | null {
    this.eased = null
    if (!this.raised) return null
    this.raised = false
    return this.send(0, now)
  }

  private send(pct: number, now: number): number {
    this.sent = Math.round(pct * 10) / 10
    this.sentAt = now
    if (this.sent !== 0) this.raised = true
    return this.sent
  }
}
