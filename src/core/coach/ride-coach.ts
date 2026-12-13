// RideCoach: the whole offline coach for one ride. The detector finds the
// moments, the engine picks the lines, and the content gate has the last word
// on everything that comes out, canned or AI-written. Pure: the renderer wraps
// it with speech and display, the simulator tests drive it directly.
import { CoachEngine, clampSpice, type CoachEngineOptions } from '../persona/engine'
import { toProfanity, type CoachContext, type CoachLine, type CoachLineTemplate, type PersonaPack, type Profanity, type ProfanitySetting } from '../persona/types'
import type { SessionEvent } from '../ride/session'
import { gateLine, sanitizeFacts } from './content'
import { TriggerDetector, type DetectorOptions, type DetectorTick, type FuelingPlan } from './detector'

export interface RideCoachOptions extends DetectorOptions {
  persona: PersonaPack
  spice: number
  profanity: ProfanitySetting
  /** Uniform [0, 1); pass mulberry32(seed) for reproducible rides. */
  rng?: () => number
  /** Engine pacing overrides (cooldowns, memory). */
  engine?: Omit<Partial<CoachEngineOptions>, 'persona' | 'spice' | 'profanity' | 'rng'>
}

export class RideCoach {
  readonly detector: TriggerDetector
  readonly engine: CoachEngine
  private base: PersonaPack
  private extra: { personaId: string; lines: readonly CoachLineTemplate[] } | null = null
  private profanity: Profanity
  /** What the detector found on the last tick or event, said or not (the engine's cooldowns drop a repeat distress line). */
  private found: readonly CoachContext[] = []

  constructor(opts: RideCoachOptions) {
    this.detector = new TriggerDetector(opts)
    this.base = opts.persona
    this.profanity = toProfanity(opts.profanity)
    this.engine = new CoachEngine({
      ...opts.engine,
      persona: opts.persona,
      spice: clampSpice(opts.spice),
      profanity: opts.profanity,
      ...(opts.rng ? { rng: opts.rng } : {}),
    })
  }

  /** The moments the detector found on the last tick or event, whatever the engine made of them. */
  get moments(): readonly CoachContext[] {
    return this.found
  }

  /** The chosen persona (without any AI lines). */
  get persona(): PersonaPack {
    return this.base
  }

  /** How many AI-written lines are in play this ride. */
  get extraLineCount(): number {
    return this.extra?.lines.length ?? 0
  }

  tick(t: DetectorTick): CoachLine[] {
    return this.say(this.detector.tick(t))
  }

  event(e: SessionEvent, now: number): CoachLine[] {
    return this.say(this.detector.event(e, now))
  }

  ftpResult(r: { ftpNew: number; ftpOld: number | null }, now: number): CoachLine[] {
    return this.say(this.detector.ftpResult(r, now))
  }

  /** Switch persona mid-ride. AI lines written for another persona are dropped. */
  setPersona(pack: PersonaPack): void {
    if (pack === this.base) return
    this.base = pack
    if (this.extra && this.extra.personaId !== pack.meta.id) this.extra = null
    this.applyPack()
  }

  setSpice(spice: number): void {
    this.engine.setSpice(clampSpice(spice))
  }

  /** How much of the usual gaps between lines the coach waits (the hype man's 0.5: about twice the lines). */
  setPace(pace: number): void {
    this.engine.setPace(pace)
  }

  setProfanity(level: ProfanitySetting): void {
    this.profanity = toProfanity(level)
    this.engine.setProfanity(this.profanity)
  }

  setFueling(f: FuelingPlan | null): void {
    this.detector.setFueling(f)
  }

  /**
   * Validated AI lines (see quipLinesFromPack) join the persona's canned lines
   * for the rest of the ride. Ignored when written for another persona.
   */
  setExtraLines(personaId: string, lines: readonly CoachLineTemplate[]): boolean {
    if (personaId !== this.base.meta.id) return false
    this.extra = lines.length > 0 ? { personaId, lines } : null
    this.applyPack()
    return true
  }

  /** Silence everything but safety lines. */
  mute(now: number): void {
    this.engine.mute(24 * 3_600_000, now)
  }

  unmute(): void {
    this.engine.unmute()
  }

  isMuted(now: number): boolean {
    return this.engine.isMuted(now)
  }

  isSupportive(now: number): boolean {
    return this.engine.isSupportive(now)
  }

  /** Whether a line of the app's own (a roast) may go now (CoachEngine.roomForLine). */
  roomForLine(now: number): boolean {
    return this.engine.roomForLine(now)
  }

  /** A line of the app's own went out: the coach's own wait their turn after it. */
  noteLine(now: number): void {
    this.engine.noteLine(now)
  }

  private applyPack(): void {
    const extra = this.extra
    this.engine.setPersona(extra ? { meta: this.base.meta, lines: [...this.base.lines, ...extra.lines] } : this.base)
  }

  private say(moments: readonly CoachContext[]): CoachLine[] {
    this.found = moments
    const out: CoachLine[] = []
    for (const m of moments) {
      const line = this.engine.consider({ ...m, data: sanitizeFacts(m.data) })
      if (!line) continue
      const gated = gateLine(line, { profanity: this.profanity })
      if (!gated) continue
      this.detector.spoken(line.trigger)
      out.push(gated)
    }
    return out
  }
}
