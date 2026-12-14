// The send loop for usage stats (core/usage/usage-events.ts): events wait in memory and go in batches while the rider is
// signed in and counted. Until the database has said whether they are (the switch, usage_on), events wait and the
// next flush asks again. Kept apart from the stores (track.ts wires it) so it can be tested.
import { BATCH_MAX, cleanProps, UsageQueue, type UsageName } from '@core/usage/usage-events'

/** A database from before *_usage_stats.sql (a project of the rider's own, say): stop asking for a while. */
const NO_USAGE = /PGRST202|could not find the function|usage_track/i
const SIGNED_OUT = /signed out|not signed in|JWT/i
/** Offline, or the cloud asking for a pause: what waits is sent later. Anything else refused it for good. */
const LATER = /couldn.t reach|too many tries|network|fetch|timed? ?out/i
export const BACK_OFF_MS = 30 * 60_000

export interface TrackerDeps {
  /** Whether events may wait to go: a release build, signed in, and not switched off. */
  enabled: () => boolean
  /** Whether the rider counts, as the database last said; null until it has. */
  counted: () => boolean | null
  /** Asks the database again whether the rider counts. */
  ask: () => Promise<void>
  /** Sends one batch; resolves to how many the database kept, or -1 when the rider doesn't count. */
  send: (events: ReturnType<UsageQueue['peek']>) => Promise<number>
  /** The database said the rider doesn't count (switched off on another device, say). */
  off: () => void
  now?: () => number
}

export class UsageTracker {
  private readonly queue = new UsageQueue()
  private busy = false
  private quietUntil = 0

  constructor(private readonly deps: TrackerDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  get waiting(): number {
    return this.queue.size
  }

  /** Keeps an event to send, unless events can't be kept now. */
  track(name: UsageName, props: Record<string, unknown> = {}): void {
    if (!this.deps.enabled()) return
    this.queue.add({ name, at: this.now(), props: cleanProps(name, props) })
  }

  /** Forgets everything waiting (signed out, another account, the switch turned off). */
  clear(): void {
    this.queue.clear()
  }

  /** Sends what's waiting, a batch at a time; anything that can't go yet waits for the next flush. */
  async flush(): Promise<void> {
    if (this.busy || this.now() < this.quietUntil) return
    if (!this.deps.enabled()) {
      this.queue.clear()
      return
    }
    if (this.queue.size === 0) return
    this.busy = true
    try {
      const counted = this.deps.counted()
      if (counted === null) {
        // not known yet (the first ask failed): ask again, and send next time
        await this.deps.ask().catch(() => undefined)
        return
      }
      if (!counted) {
        this.queue.clear()
        return
      }
      while (this.queue.size > 0) {
        const batch = this.queue.peek(BATCH_MAX)
        let kept: number
        try {
          kept = await this.deps.send(batch)
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          if (NO_USAGE.test(msg)) {
            this.queue.clear()
            this.quietUntil = this.now() + BACK_OFF_MS
          } else if (SIGNED_OUT.test(msg)) {
            this.queue.clear()
          } else if (!LATER.test(msg)) {
            // refused for good (the contract or the database said no): sending it again would only be refused again
            this.queue.done(batch.length)
          }
          return
        }
        if (kept < 0) {
          this.queue.clear()
          this.deps.off()
          return
        }
        // kept or skipped by the database, it went
        this.queue.done(batch.length)
      }
    } finally {
      this.busy = false
    }
  }
}
