// Friends arriving to watch a ride (Ray's design, December 2026): each new
// cloud gets a banner beside the road, "Dana is watching · spin up to wave",
// and the coach says so. Arrivals within ten seconds of each other share one
// banner ("Mia, Sam and Priya are watching"); once three are watching, anyone
// else only adds to the count on the door, with no banner. One wave greets
// everyone not greeted yet. Pure: the rider's host tells it who came, who left
// and when the rider waved; it says what the banner and the coach say.

/** Arrivals within this long of the one before share a banner, ms. */
export const BUNCH_MS = 10_000
/** A banner stays this long after its last arrival, unless the rider waves first, ms. */
export const BANNER_MS = 15_000
/** With this many already watching, a newcomer gets no banner (and no announcement): only the door's count goes up. */
export const BANNER_CAP = 3
/** The coach says a bunch's names once it has settled: this long after its last arrival, ms (the first arrival at once). */
export const ANNOUNCE_SETTLE_MS = 2_500

export interface Arrival {
  id: string
  name: string
  at: number
}

export interface Banner {
  /** The bunch's watchers, in the order they came, still here and not greeted. */
  who: Arrival[]
  /** When its last arrival came, ms. */
  last: number
}

/** "Dana", "Mia and Sam", "Mia, Sam and Priya". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** What the banner says: "Dana is watching", "Mia and Sam are watching". */
export const watchingWords = (names: readonly string[]): string => `${joinNames(names)} ${names.length === 1 ? 'is' : 'are'} watching`

/** What the coach says: "Dana's watching", "Mia and Sam are watching". */
export const announceWords = (names: readonly string[]): string => (names.length === 1 ? `${names[0]}’s watching` : watchingWords(names))

/**
 * Who's arrived, who's been greeted, and the banner. `arrive` says whether the newcomer gets a banner (false past the
 * cap), `due` hands over names the coach should say now, `wave` greets everyone waiting and says who.
 */
export class ArrivalBoard {
  private present = new Map<string, Arrival>()
  private greeted = new Set<string>()
  private banner: Banner | null = null
  /** Names waiting for the coach: the first of a bunch is said at once, the rest once the bunch settles. */
  private toSay: Arrival[] = []
  private saidFirst = false

  /** Someone new on the sky. True when they're in a banner (false: only the door's count goes up). */
  arrive(id: string, name: string, now: number): boolean {
    if (this.present.has(id)) return false
    const others = this.present.size
    const a = { id, name, at: now }
    this.present.set(id, a)
    if (others >= BANNER_CAP) return false
    const b = this.banner
    if (b && now - b.last <= BUNCH_MS && now - b.last <= BANNER_MS) {
      b.who.push(a)
      b.last = now
    } else {
      this.banner = { who: [a], last: now }
      this.saidFirst = false
    }
    this.toSay.push(a)
    return true
  }

  /** Someone left the sky (gone, booted, blocked): off the banner, and greeted again if they come back. */
  leave(id: string): void {
    this.present.delete(id)
    this.greeted.delete(id)
    this.toSay = this.toSay.filter((a) => a.id !== id)
    if (this.banner) {
      this.banner.who = this.banner.who.filter((a) => a.id !== id)
      if (this.banner.who.length === 0) this.banner = null
    }
  }

  /** Everyone on the sky not greeted yet, oldest first. */
  waiting(): string[] {
    return [...this.present.keys()].filter((id) => !this.greeted.has(id))
  }

  isGreeted(id: string): boolean {
    return this.greeted.has(id)
  }

  /** The rider waved: everyone waiting is greeted, the banner goes. Returns who was greeted. */
  wave(): string[] {
    const who = this.waiting()
    for (const id of who) this.greeted.add(id)
    this.banner = null
    this.toSay = []
    return who
  }

  /** The banner showing now, or null (none, or it's had its time). */
  bannerAt(now: number): Banner | null {
    const b = this.banner
    if (!b) return null
    if (now - b.last > BANNER_MS) {
      this.banner = null
      return null
    }
    return b
  }

  /**
   * Names the coach should say now: the first arrival of a bunch at once, then the rest together once nobody else has
   * come for ANNOUNCE_SETTLE_MS. Each name is handed over once.
   */
  due(now: number): string[] {
    if (this.toSay.length === 0) return []
    if (!this.saidFirst) {
      this.saidFirst = true
      return [this.toSay.shift()!.name]
    }
    const last = this.toSay.at(-1)!.at
    if (now - last < ANNOUNCE_SETTLE_MS) return []
    const names = this.toSay.map((a) => a.name)
    this.toSay = []
    return names
  }

  clear(): void {
    this.present.clear()
    this.greeted.clear()
    this.banner = null
    this.toSay = []
    this.saidFirst = false
  }
}
