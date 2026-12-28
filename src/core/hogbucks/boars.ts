// Boar chases (Ray's picks, December 2026): another kind of dare. A friend
// watching a ride live sends a boar from the tray; it crashes out of the hedge
// behind the rider and chases them. It starts GAP_START_M back and runs at the
// speed its target watts would give on the flat; the rider's real power, on
// the same flat, decides whether the gap grows or shrinks. Escape (the time
// runs out with the boar still behind) and the rider keeps the sender's stake;
// get caught and the stake goes to the sender, as for any dare (stakes even,
// held by the database as it lands: supabase/migrations/*_hogbucks_boars.sql
// beside *_hogbucks_dares.sql). Four boars (a piglet, the wild boar, a
// razorback, the Hogfather) and the pooled stampede, three or four boars of
// mixed sizes at once.
//
// Every boar has a name, which the database picks as it lands (and keeps on
// the dare's row, for the highlights): escape the same boar three times and
// the next time it brings its bigger brother or sister ("Gary's brother,
// Gareth"), a little faster. The bacon decoy (the shop's Dares shelf) sends
// the next boar off the road after a rasher instead: both stakes back.
//
// In ERG a chase raises the target to the boar's watts, so the trainer brings
// the load up by itself and a rider who keeps pedalling keeps ahead: one
// overlay in the one controller (core/control/trainer-controller.ts), each
// leg's ending by itself, so a chase can never hold the trainer past its time.
// It handed ERG to Slope at first, where the watts were left to the rider's
// gear and cadence: riders in an easy ERG gear were caught however they rode.
// Elsewhere nothing on the trainer changes: the rider's own effort is the chase.
//
// Pure: the boars, their paces, the gap (ChaseJudge on the rider's app,
// ChaseTrack for what's drawn), names and words. Boars are brown or grey,
// never pink: a boar is not Sir Loin.

import type { OverlayShape } from '../control/trainer-controller'
import { DEFAULT_BIKE, steadySpeedForPower } from '../physics/bike'
import { WARN_MS } from './moments'

export type BoarSize = 'piglet' | 'wild' | 'razorback' | 'hogfather'
export const BOAR_SIZES: readonly BoarSize[] = ['piglet', 'wild', 'razorback', 'hogfather']

/** The boars on the tray: persisted keys (the database's price, dare and ledger rows), never renamed. */
export type BoarId = 'boar-piglet' | 'boar-wild' | 'boar-razor' | 'boar-father'
/** The pooled stampede: watchers chip in, and at STAMPEDE_POOL three or four boars come at once. */
export const STAMPEDE_ID = 'boar-stampede' as const
export type ChaseItem = BoarId | typeof STAMPEDE_ID
/** The bacon decoy, a shop counter (core/hogbucks/shop.ts, the Dares shelf) the database uses up on the next boar. */
export const DECOY = 'counter-decoy'

/** The moment a chase plays as (core/hogbucks/moments.ts): one per size, and the stampede. */
export type ChaseMoment = 'piglet' | 'wildboar' | 'razorback' | 'hogfather' | 'stampede'
export const CHASE_MOMENTS: readonly ChaseMoment[] = ['piglet', 'wildboar', 'razorback', 'hogfather', 'stampede']

/** A boar as it's drawn and named: its size, its name, and (a bigger sibling) whose brother or sister it is. */
export interface BoarTag {
  size: BoarSize
  name: string
  /** The boar escaped three times whose sibling this is ("Gary"), and how they're related. */
  of?: string
  rel?: 'brother' | 'sister'
}

/** One leg of a chase: this long, at this share of FTP. */
export interface ChaseLeg {
  s: number
  share: number
}

export interface BoarDef {
  id: BoarId
  size: BoarSize
  moment: ChaseMoment
  name: string
  blurb: string
  /** Each side's stake, Hogbucks (twice for a double dare). The database's list has the same (a test checks). */
  price: number
  legs: readonly ChaseLeg[]
  /** Drawn and working in this build (the database's `active`, which a test keeps the same). */
  ready: boolean
}

export const BOARS: readonly BoarDef[] = [
  { id: 'boar-piglet', size: 'piglet', moment: 'piglet', name: 'Piglet', price: 40, legs: [{ s: 45, share: 0.75 }], blurb: 'A starter boar: 45 seconds at 75 % of FTP. Small, round, and it squeals.', ready: true },
  { id: 'boar-wild', size: 'wild', moment: 'wildboar', name: 'Wild boar', price: 100, legs: [{ s: 60, share: 0.9 }], blurb: 'Out of the hedge for a minute: hold 90 % of FTP to pull away.', ready: true },
  { id: 'boar-razor', size: 'razorback', moment: 'razorback', name: 'Razorback', price: 200, legs: [{ s: 75, share: 1.05 }], blurb: '75 seconds at 105 % of FTP, with a mohawk and a scar.', ready: true },
  {
    id: 'boar-father',
    size: 'hogfather',
    moment: 'hogfather',
    name: 'The Hogfather',
    price: 500,
    legs: [
      { s: 30, share: 1.2 },
      { s: 60, share: 0.9 },
    ],
    blurb: 'The boss: 30 seconds at 120 % of FTP, then a minute at 90 %.',
    ready: true,
  },
]

/** The stampede: a pool the watchers fill, then a minute at 95 % of FTP with three or four boars at once. */
export const STAMPEDE = { id: STAMPEDE_ID as typeof STAMPEDE_ID, name: 'Stampede', moment: 'stampede' as const, price: 300, legs: [{ s: 60, share: 0.95 }] as readonly ChaseLeg[], blurb: 'Chip in with the others. At 300, three or four boars come at once.', ready: true }
export const STAMPEDE_POOL = 300
export const STAMPEDE_CHIP_MIN = 10

export const isBoarId = (id: string): id is BoarId => BOARS.some((b) => b.id === id)
export const isChaseItem = (id: string): id is ChaseItem => isBoarId(id) || id === STAMPEDE_ID
export const boarDef = (id: string): BoarDef | undefined => BOARS.find((b) => b.id === id)
export const isChaseMoment = (k: string): k is ChaseMoment => (CHASE_MOMENTS as readonly string[]).includes(k)

/** A chase's legs. */
export const chaseLegs = (item: ChaseItem): readonly ChaseLeg[] => (item === STAMPEDE_ID ? STAMPEDE.legs : boarDef(item)!.legs)
/** How long a chase is ridden, s (after WARN_MS of warning): what it counts toward the dare budget. */
export const chaseEffortS = (item: ChaseItem): number => chaseLegs(item).reduce((a, l) => a + l.s, 0)
/** The moment a chase plays as. */
export const chaseMomentOf = (item: ChaseItem): ChaseMoment => (item === STAMPEDE_ID ? 'stampede' : boarDef(item)!.moment)
/** A chase's name on the tray and in the banner. */
export const chaseName = (item: ChaseItem): string => (item === STAMPEDE_ID ? STAMPEDE.name : boarDef(item)!.name)
/** The size a chase's boar is drawn at (a stampede's lead is a wild boar). */
export const chaseSize = (item: ChaseItem): BoarSize => (item === STAMPEDE_ID ? 'wild' : boarDef(item)!.size)

// The chase -------------------------------------------------------------------------------------------------------------

/** The boar starts this far behind the rider's back wheel, m. */
export const GAP_START_M = 30
/** Under this share of the start's gap its eyes go red and the rider's heartbeat starts. */
export const RED_SHARE = 0.3
/** Under this share it lunges and snaps. */
export const LUNGE_SHARE = 0.15
/**
 * In ERG the trainer holds the boar's watts, and power within 5 % of them counts as holding them (dares.ts PASS_SHARE,
 * the same give every dare has in ERG): pedals that read a little under the trainer never lose a chase by themselves.
 */
export const ERG_GIVE = 0.95
/** A bigger sibling runs this much faster than the boar it came for. */
export const SIBLING_PACE = 1.05
/** How far the Hogfather shakes the ground with each stride, art px (never under Reduce Motion). */
export const SHAKE_PX = 1
/** A chase with readings for less than this share of its seconds can't be judged: called off, stakes back. */
export const COVER_SHARE = 0.6
/** Red eyes, the heartbeat and the gap bar's colour hold at least this long either way, ms: never a flicker. */
export const RED_HOLD_MS = 1_000
/** They go off again only once the boar is this far back (a little more than RED_SHARE, so a gap on the line can't flip them). */
export const RED_OFF_SHARE = 0.34

/**
 * Red eyes as they're shown: on under RED_SHARE, off again over RED_OFF_SHARE, and never changing within RED_HOLD_MS of
 * the last change, whichever way the gap twitches. Fed the gap's share in time order (the same time again changes
 * nothing), so every drawer reading it at the same clock agrees.
 */
export class RedLatch {
  private on = false
  private since = -Infinity
  private last = -Infinity

  read(now: number, gap: number): boolean {
    if (now < this.last) return this.on
    this.last = now
    if (now - this.since < RED_HOLD_MS) return this.on
    const next = this.on ? gap < RED_OFF_SHARE : gap < RED_SHARE
    if (next !== this.on) {
      this.on = next
      this.since = now
    }
    return this.on
  }

  reset(): void {
    this.on = false
    this.since = -Infinity
    this.last = -Infinity
  }
}

/** How close the boar is, 0 (at the back wheel) to 1 (the start's gap or more): the gap bar, and where it's drawn. */
export const gapShare = (gapM: number): number => (gapM <= 0 ? 0 : gapM >= GAP_START_M ? 1 : gapM / GAP_START_M)

/** Which leg a chase is on `t` s into its effort (the last one past its end). */
export function legAt(item: ChaseItem, t: number): number {
  const legs = chaseLegs(item)
  let at = 0
  for (let i = 0; i < legs.length; i++) {
    at += legs[i]!.s
    if (t < at) return i
  }
  return legs.length - 1
}

/** When a leg ends, s into the effort. */
export function legEndS(item: ChaseItem, leg: number): number {
  return chaseLegs(item)
    .slice(0, leg + 1)
    .reduce((a, l) => a + l.s, 0)
}

/** The share of FTP the boar runs at `t` s into the effort (a sibling a little faster). */
export function paceShare(item: ChaseItem, t: number, sibling = false): number {
  return chaseLegs(item)[legAt(item, t)]!.share * (sibling ? SIBLING_PACE : 1)
}

/** The watts the boar runs at now, W: what the banner shows to hold. */
export const paceWatts = (item: ChaseItem, t: number, ftpW: number, sibling = false): number => Math.round(paceShare(item, t, sibling) * ftpW)

/** The no-op overlay a chase's starts from. */
const IDENTITY: OverlayShape = { ergScale: 1, ergFloorW: 0, gradeAdd: 0, gradeFloor: -Infinity, levelScale: 1, levelAdd: 0 }
/** An overlay holds this long past its leg's end at most, ms: the dare host takes it off first, the controller after. */
export const OVERLAY_SPARE_MS = 1_500

/**
 * What a chase does to the trainer on a leg (dare-erg): in ERG the target goes up to the boar's watts (never down: a
 * step already over them keeps its own), and back to the ride's own as the leg ends; nothing anywhere else (Slope, a journey's Road, Level and a trainer CrankHog can't
 * control are the rider's own effort already). The dare host lays it for the leg alone (`legEndS`, plus
 * OVERLAY_SPARE_MS), so the controller ends it by itself at the leg's end whatever happens: the Hogfather's two legs
 * are two overlays.
 */
export function chaseOverlay(item: ChaseItem, control: 'erg' | 'slope' | 'road' | 'basic', ftpW: number, leg: number, sibling = false): OverlayShape | null {
  if (control !== 'erg') return null
  // the same watts the boar runs at and the banner says to hold
  return { ...IDENTITY, ergFloorW: Math.round(chaseLegs(item)[leg]!.share * (sibling ? SIBLING_PACE : 1) * ftpW) }
}

export interface ChaseState {
  /** How far through, 0 to 1. */
  u: number
  /** Still ahead of it. */
  ok: boolean
  gapM: number
  /** gapShare(gapM). */
  gap: number
  /** Close: red eyes, the heartbeat, the bar in its warning colour (latched, never a flicker). */
  red: boolean
  /** Watts the boar runs at now. */
  paceW: number
}

/**
 * The chase on the rider's app, from readings about four times a second: each moves the boar at the speed its target
 * watts give on the flat and the rider at the speed their power gives on the same flat (the rider's weight, the
 * default bike), so the gap is what the rider's power decides. A missing reading leaves the gap where it was, and so
 * does a rider who has stopped (no power and no cadence: in trouble, or coasting): the boar never closes on them while
 * the dare host's stop rule decides, which calls the chase off with stakes back. Too few readings and it can't be judged
 * (null: called off, stakes back). Caught the moment the gap closes.
 */
export class ChaseJudge {
  private gap = GAP_START_M
  private lastT: number | null = null
  /** The whole seconds of the effort a reading came in, for COVER_SHARE. */
  private readonly covered = new Set<number>()
  private caughtAt: number | null = null
  private readonly red = new RedLatch()
  private readonly bike: typeof DEFAULT_BIKE

  constructor(
    readonly item: ChaseItem,
    readonly ftpW: number,
    riderKg: number | null,
    readonly sibling = false,
    /** ERG holds the watts for the rider (ERG_GIVE). */
    readonly erg = false,
  ) {
    this.bike = { ...DEFAULT_BIKE, riderKg: riderKg && riderKg > 30 && riderKg < 250 ? riderKg : DEFAULT_BIKE.riderKg }
  }

  get effortS(): number {
    return chaseEffortS(this.item)
  }

  /** A reading `t` s into the effort (out of order or past the end, ignored), with the cadence to tell a stop by. */
  push(t: number, power: number | null, cadence: number | null = null): void {
    if (t < 0 || t > this.effortS + 0.5 || this.caughtAt !== null) return
    if (this.lastT !== null && t <= this.lastT) return
    const dt = this.lastT === null ? 0 : Math.min(2, t - this.lastT)
    this.lastT = t
    // missing is never a loss: the gap holds where it was until the next reading
    if (power === null || !Number.isFinite(power)) return
    // nor is stopping: no power and no cadence holds the gap too (a stop in trouble, a coast), so it's never a catch
    // while the stop rule decides
    if (power <= 0 && (cadence === null || cadence <= 0)) return
    this.covered.add(Math.floor(t))
    const vRider = steadySpeedForPower(Math.max(0, power) / (this.erg ? ERG_GIVE : 1), 0, this.bike)
    const vBoar = steadySpeedForPower(paceShare(this.item, t, this.sibling) * this.ftpW, 0, this.bike)
    this.gap = Math.min(GAP_START_M * 3, this.gap + (vRider - vBoar) * dt)
    if (this.gap <= 0) {
      this.gap = 0
      this.caughtAt = t
    }
  }

  /** The gap now, m. */
  get gapM(): number {
    return this.gap
  }

  /** Caught: when, s into the effort; null while it's still behind. */
  get caught(): number | null {
    return this.caughtAt
  }

  state(t: number): ChaseState {
    const gap = gapShare(this.gap)
    return { u: Math.max(0, Math.min(1, t / this.effortS)), ok: this.caughtAt === null, gapM: Math.round(this.gap * 10) / 10, gap, red: this.red.read(t * 1000, gap), paceW: paceWatts(this.item, Math.min(t, this.effortS - 0.01), this.ftpW, this.sibling) }
  }

  /** Whether enough of the seconds ridden so far (to the catch, or the end) had a reading to judge it by. */
  judgeable(): boolean {
    const span = Math.max(1, Math.ceil(this.caughtAt ?? Math.min(this.effortS, this.lastT ?? 0)))
    return this.covered.size >= COVER_SHARE * span
  }

  /**
   * The verdict: caught (fail), escaped at the end (pass), or null: too few readings to judge it by (under COVER_SHARE of
   * its seconds), called off with stakes back. Missing readings are never a loss.
   */
  verdict(): 'pass' | 'fail' | null {
    if (!this.judgeable()) return null
    return this.caughtAt !== null ? 'fail' : 'pass'
  }
}

/**
 * How far behind the rider a boar is as it's drawn: samples of the gap as the rider's app (or the room) says it, eased
 * between, `lag` ms behind the clock so there's always a sample either side. A ring of fixed size: pushing and reading
 * make nothing, so the drawers can read it every frame. Kept on the chase's moment (`track`), the same object for its
 * life: a new sample never makes a new moment list.
 */
export class ChaseTrack {
  private readonly at = new Float64Array(16)
  private readonly m = new Float64Array(16)
  private n = 0
  private head = 0
  private readonly latch = new RedLatch()

  constructor(readonly lag = 300) {}

  /** Red eyes now, latched (RedLatch): every drawer reading at the same clock agrees, and it never flickers. */
  redAt(now: number): boolean {
    return this.latch.read(now, this.shareAt(now))
  }

  push(at: number, gapM: number): void {
    if (!Number.isFinite(gapM)) return
    const last = this.n > 0 ? this.at[(this.head + 15) % 16]! : -Infinity
    if (at <= last) return
    this.at[this.head] = at
    this.m[this.head] = Math.max(0, gapM)
    this.head = (this.head + 1) % 16
    if (this.n < 16) this.n++
  }

  /** The last gap heard, m: GAP_START_M before any. */
  last(): number {
    return this.n === 0 ? GAP_START_M : this.m[(this.head + 15) % 16]!
  }

  /** The gap drawn at `now`, m: GAP_START_M before any sample. */
  gapAt(now: number): number {
    if (this.n === 0) return GAP_START_M
    const t = now - this.lag
    let prevAt = -Infinity
    let prevM = GAP_START_M
    for (let k = 0; k < this.n; k++) {
      const i = (this.head - this.n + k + 16) % 16
      const a = this.at[i]!
      const g = this.m[i]!
      if (a >= t) {
        if (prevAt === -Infinity) return g
        const u = (t - prevAt) / Math.max(1, a - prevAt)
        return prevM + (g - prevM) * u
      }
      prevAt = a
      prevM = g
    }
    return prevM
  }

  /** Where it is drawn, 0 to 1 (gapShare). */
  shareAt(now: number): number {
    return gapShare(this.gapAt(now))
  }
}

// Names -------------------------------------------------------------------------------------------------------------

/**
 * The boars' names by size, each with the bigger sibling it brings once it's been escaped three times. The database
 * picks from the same lists (a test keeps them the same); the app only ever shows what it picked.
 */
export const BOAR_NAMES: Readonly<Record<BoarSize, readonly (readonly [name: string, sibling: string, rel: 'brother' | 'sister'])[]>> = {
  piglet: [
    ['Kevin', 'Keith', 'brother'],
    ['Pippa', 'Penelope', 'sister'],
    ['Wiggles', 'Waggles', 'brother'],
    ['Tiny Tim', 'Big Tim', 'brother'],
  ],
  wild: [
    ['Gary', 'Gareth', 'brother'],
    ['Linda', 'Belinda', 'sister'],
    ['Doug', 'Douglas', 'brother'],
    ['Brenda', 'Glenda', 'sister'],
  ],
  razorback: [
    ['Big Tusk Tony', 'Bigger Tusk Terry', 'brother'],
    ['Spike', 'Butch', 'brother'],
    ['Scarface Steve', 'Scarface Stella', 'sister'],
    ['Mad Margaret', 'Madder Maud', 'sister'],
  ],
  hogfather: [
    ['Sir Oinksalot', 'Lord Oinksalot', 'brother'],
    ['Don Snortleone', 'Donna Snortleone', 'sister'],
    ['Big Daddy Tusk', 'Grandpa Tusk', 'brother'],
  ],
}

/** Escape the same boar this many times and the next time it brings its sibling. */
export const MEMORY_ESCAPES = 3

/** What a size is called in words. */
export const SIZE_WORDS: Readonly<Record<BoarSize, string>> = { piglet: 'piglet', wild: 'wild boar', razorback: 'razorback', hogfather: 'Hogfather' }

/** A boar's name as the highlights and the coach say it: "Gary the razorback", "Gareth, Gary's brother". */
export function boarLabel(t: BoarTag): string {
  if (t.of) return `${t.name}, ${t.of}’s ${t.rel ?? 'brother'}`
  if (t.size === 'hogfather') return `${t.name} the Hogfather`
  return `${t.name} the ${SIZE_WORDS[t.size]}`
}

/** The name tag over a boar: its name in capitals, the road's pixel font has no lower case. */
export const tagText = (t: BoarTag): string => t.name.toUpperCase()

/** A boar this build can draw when nothing better is known (an older database, the moments lab). */
export function fallbackTag(size: BoarSize, k = 0): BoarTag {
  const list = BOAR_NAMES[size]
  const [name] = list[((k % list.length) + list.length) % list.length]!
  return { size, name }
}

const SIZE_SET = new Set<string>(BOAR_SIZES)
/** A boar's name as the database picks them: letters, spaces and apostrophes. */
const NAME = /^[A-Za-z' -]{1,24}$/
/** A boar as the database or the room sent it, checked: null for anything odd (it's drawn as a nameless boar then). */
export function readBoarTag(raw: unknown): BoarTag | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.size !== 'string' || !SIZE_SET.has(r.size) || typeof r.name !== 'string' || !NAME.test(r.name)) return null
  const tag: BoarTag = { size: r.size as BoarSize, name: r.name.trim() }
  if (typeof r.of === 'string' && NAME.test(r.of)) {
    tag.of = r.of.trim()
    tag.rel = r.rel === 'sister' ? 'sister' : 'brother'
  }
  return tag
}

/** A stampede's boars as sent, checked (four at most). */
export function readHerd(raw: unknown): BoarTag[] {
  if (!Array.isArray(raw)) return []
  const out: BoarTag[] = []
  for (const x of raw.slice(0, 4)) {
    const t = readBoarTag(x)
    if (t) out.push(t)
  }
  return out
}

// Words -------------------------------------------------------------------------------------------------------------

/** The coach's countdown as a chase lands: "Gary the wild boar, from Dana, in 3… 2… 1." */
export function chaseWarnWords(item: ChaseItem, tag: BoarTag | null, from: string, double: boolean): string {
  if (item === STAMPEDE_ID) return 'A stampede, from the crowd, in 3… 2… 1.'
  const who = tag ? (tag.of ? `${tag.of}’s ${tag.rel ?? 'brother'} ${tag.name}` : boarLabel(tag)) : `A ${SIZE_WORDS[chaseSize(item)]}`
  return `${double ? 'Double dare: ' : ''}${who}, from ${from}, in 3… 2… 1.`
}

/**
 * How a chase is going, for watchers when the rider doesn't share their power (the gap against the boar's pace would
 * give their effort away): closing, holding or pulling away over the last second.
 */
export type ChaseTrend = 'closing' | 'holding' | 'away'
export const chaseTrend = (before: number, now: number): ChaseTrend => (now - before < -0.3 ? 'closing' : now - before > 0.3 ? 'away' : 'holding')

/** What a watcher's track is fed from a trend alone: the gap it draws, moved a little each second the way the trend says. */
export const trendGap = (last: number, trend: ChaseTrend): number => Math.max(2, Math.min(GAP_START_M, last + (trend === 'closing' ? -1.5 : trend === 'away' ? 1.5 : 0)))

/** What the banner says to hold during a chase: the boar's watts, and how far back it is. */
export function chaseWords(paceW: number, gapM: number, tag: BoarTag | null): string {
  const who = tag?.name ?? 'The boar'
  return `Hold ${paceW} W · ${who} is ${Math.max(0, Math.round(gapM))} m back`
}

const N = (k: number): string => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][k] ?? String(k)

/**
 * The crew wire's highlight for a ride's chases, or null when there were none: "Jack escaped Gary the razorback.",
 * "Jack escaped Gary the razorback and two more boars.", "Big Tusk Tony caught Jack."
 */
export function chaseWireLine(name: string, d: { escaped: readonly BoarTag[]; caught: readonly BoarTag[] }): string | null {
  const best = [...d.escaped].sort((a, b) => BOAR_SIZES.indexOf(b.size) - BOAR_SIZES.indexOf(a.size))[0]
  if (best) {
    const more = d.escaped.length - 1
    return `${name} escaped ${boarLabel(best)}${more > 0 ? ` and ${N(more)} more ${more === 1 ? 'boar' : 'boars'}` : ''}.`
  }
  const got = d.caught[0]
  if (got) return `${boarLabel(got).replace(/^./, (c) => c.toUpperCase())} caught ${name}.`
  return null
}

/**
 * The coach's roast after a catch (Ray: the coaches may be as mean as they like; never about hurting yourself, and the
 * persona guardrail checks what's spoken anyway). `who` is the boar's label, `seed` picks the line.
 */
export function chaseRoast(who: string, seed: number): string {
  const W = who.charAt(0).toUpperCase() + who.slice(1)
  const lines = [
    `${W} caught you. It doesn’t even have a bike.`,
    `${W} caught you. Four short legs and no training plan, and it still won.`,
    `Caught by ${who}. Your power file will never recover.`,
    `${W} caught you and took a coin. And your dignity.`,
  ]
  return lines[((seed % lines.length) + lines.length) % lines.length]!
}

/** The coach's cheer after an escape. */
export function chaseCheer(who: string, seed: number): string {
  const W = who.charAt(0).toUpperCase() + who.slice(1)
  const lines = [`${W} is lying on its back in the road. You did that.`, `${W} needs a sit down.`, `Out of steam. ${W}, not you.`]
  return lines[((seed % lines.length) + lines.length) % lines.length]!
}

/** The trophy wall's line: "Boars escaped 12 · caught 3". */
export const trophyWords = (escaped: number, caught: number): string => `Boars escaped ${escaped.toLocaleString('en-US')} · caught ${caught.toLocaleString('en-US')}`

/** How many tusks the trophy wall shows before it says "+N" (the 25th is Boar Whisperer's, in gold). */
export const WALL_TUSKS = 25

const TUSK_PAL: Readonly<Record<string, string>> = { o: '#1b1d22', i: '#f2ecd8', s: '#c9b8a8', g: '#f2c230', d: '#b8862b' }
const paintRows = (rows: readonly string[], swap: Readonly<Record<string, string>> = {}): (string | null)[][] => rows.map((r) => [...r].map((k) => TUSK_PAL[swap[k] ?? k] ?? null))
const TUSK_ROWS = ['.....oo', '....oio', '...oiso', '..oiso.', '.oiso..', 'oiso...', 'oiso...', 'oiio...', '.ooo...']
/** A tusk for the trophy wall (pixel art, the Pixel Road's own colours: ivory, never pink), and the gold one. */
export const TUSK_ART = paintRows(TUSK_ROWS)
export const GOLD_TUSK_ART = paintRows(TUSK_ROWS, { i: 'g', s: 'd' })

/** The earned-only titles the counts unlock (the coach and profile shelves list them). */
export const BOAR_WHISPERER = 25
export const LIGHTNING_ROD = 10

/** How a chase's moment is warned of before the boar is out: the hedge rustles, then it bursts out in its last BURST_MS. */
export const BURST_MS = 800
export const RUSTLE_MS = WARN_MS - BURST_MS
