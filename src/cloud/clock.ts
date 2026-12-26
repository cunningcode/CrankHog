// How far this device's clock is from the server's. Which of two changes is
// the later one goes by the server's clock (supabase/migrations/*_sync_server_clock.sql),
// so a device whose own clock is wrong still syncs in the right order.

/** Closer than this, a device's clock is left alone: everyone's is a little out, and a second never settles a conflict. */
export const CLOCK_GIVE_MS = 60_000
/** Asked again after this long. */
const KEEP_MS = 10 * 60_000
/** The clock moving this much against the time gone by means someone set it (or the device slept): asked again. */
const JUMP_MS = 1000

export class ServerClock {
  private last: { offset: number | null; at: number; steady: number } | null = null
  private asking: Promise<number | null> | null = null

  constructor(
    /** The server's time, epoch ms; null from a server without the clock. */
    private readonly ask: () => Promise<number | null>,
    private readonly now: () => number = Date.now,
    /** Time gone by, which setting the clock doesn't move. */
    private readonly steady: () => number = () => performance.now(),
  ) {}

  /** What to add to this device's time for the server's: 0 when they're close, null when the server has no clock to ask. */
  async offset(): Promise<number | null> {
    const { last } = this
    if (last) {
      const gone = this.steady() - last.steady
      if (gone < KEEP_MS && Math.abs(this.now() - last.at - gone) < JUMP_MS) return last.offset
    }
    this.asking ??= this.measure().finally(() => (this.asking = null))
    return this.asking
  }

  private async measure(): Promise<number | null> {
    const from = this.now()
    const server = await this.ask()
    const at = this.now()
    let offset: number | null = null
    if (server !== null) {
      // the answer was given somewhere between asking and hearing: out by half of that at most
      const half = (at - from) / 2
      const off = Math.round(server - from - half)
      offset = Math.abs(off) > CLOCK_GIVE_MS + Math.abs(half) ? off : 0
    }
    this.last = { offset, at, steady: this.steady() }
    return offset
  }
}
