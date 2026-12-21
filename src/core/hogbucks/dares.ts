// Dares (Ray's picks, December 2026): a friend watching a ride live dares the
// rider from the Watch page's tray, both putting up the same stake in
// Hogbucks. The rider rides it: pass and they keep the sender's stake (and
// their own); fail and the sender gets theirs back plus the same again from
// the rider. A dare the rider can't cover can't be sent. The database holds
// both stakes as it lands and settles each dare itself
// (supabase/migrations/*_hogbucks_dares.sql); the rider's app runs it and says
// how it went, which the database takes only inside the dare's own time.
//
// What's here is pure: each dare, how it fits the way the rider is riding
// (ERG, Slope or Level, a journey's Road, or a trainer CrankHog can't control),
// what it does to the trainer (one overlay over what the ride wants,
// core/control/trainer-controller.ts), how it's judged, the queue, the dare
// budget, shields and the hands-free reactions.
//
// Nothing here makes a rider faster: a dare only asks for more for a few
// seconds (a tailwind, a gift, for less), and never in an FTP test.

import type { OverlayShape } from '../control/trainer-controller'
import { BOARS, chaseEffortS, chaseMomentOf, chaseName, chaseOverlay, isChaseItem, paceWatts, STAMPEDE, STAMPEDE_ID, type ChaseItem } from './boars'
import { MOSQUITO_RPM, PHASES, WARN_MS, type DareMoment, type MomentKind } from './moments'

/** The dares on the tray: persisted keys (the database's price, dare and ledger rows), never renamed. */
export type DareId = 'dare-bolt' | 'dare-headwind' | 'dare-wall' | 'dare-hitch' | 'dare-mosquito' | 'dare-paparazzi'
/**
 * Everything that runs through the dare line: the dares, the tailwind (a kind gift that changes the trainer), the pooled
 * storm, and the boar chases (core/hogbucks/boars.ts: four boars and the pooled stampede).
 */
export type LineItem = DareId | 'gift-tailwind' | 'counter-storm' | ChaseItem
/** The rider's counters, bought in the shop (core/hogbucks/shop.ts, the Dares shelf) and used up by the database. */
export const ROD = 'counter-rod'
export const UMBRELLA = 'counter-umbrella'

/**
 * How the trainer is being driven now, for which dares fit:
 * - erg: ERG (or HR-ERG) holds the watts, so a dare raises the target and the rider keeps up;
 * - slope: Slope or Level of the rider's own (a free ride, a workout's free-ride step), so a dare steepens it;
 * - road: a journey's Road, its grade under the dot, so a dare steepens that;
 * - basic: a power meter, or a trainer CrankHog can't control: the target shows on screen and power judges it, and
 *   nothing changes the resistance.
 */
export type RideControl = 'erg' | 'slope' | 'road' | 'basic'

export type Judge = 'power' | 'cadence' | 'steady'

export interface DareDef {
  id: DareId
  moment: DareMoment
  name: string
  /** A line for its button. */
  blurb: string
  /** Each side's stake, Hogbucks (twice for a double dare). The database's list has the same (a test checks). */
  price: number
  /** How long it's ridden, s (after WARN_MS of warning). */
  effortS: number
  judge: Judge
  /** The ways of riding it fits (dare-erg): paparazzi isn't offered in ERG, which holds the power steady for you. */
  fits: readonly RideControl[]
  /** Drawn and working in this build (the database's `active`, which a test keeps the same). */
  ready: boolean
}

const D = (id: DareId, moment: DareMoment, name: string, price: number, effortS: number, judge: Judge, fits: readonly RideControl[], blurb: string): DareDef => ({
  id,
  moment,
  name,
  price,
  effortS,
  judge,
  fits,
  blurb,
  ready: true,
})

const ALL: readonly RideControl[] = ['erg', 'slope', 'road', 'basic']

export const DARES: readonly DareDef[] = [
  D('dare-bolt', 'bolt', 'Lightning bolt', 50, 10, 'power', ALL, '10 seconds at FTP, or 25 % over their target if that’s more.'),
  D('dare-headwind', 'headwind', 'Headwind', 75, 30, 'power', ALL, '30 seconds into a headwind: 15 % over target, or 3 % steeper.'),
  D('dare-wall', 'wall', 'Surprise wall', 120, 20, 'power', ALL, '20 seconds up a wall: 110 % of FTP, or an 8 % ramp.'),
  D('dare-hitch', 'hitch', 'Sir Loin hitchhikes', 150, 60, 'power', ALL, 'Sir Loin on the back for a minute: 8 % over target, or 5 % steeper.'),
  D('dare-mosquito', 'mosquito', 'Mosquito swarm', 60, 20, 'cadence', ALL, 'Spin at 100 rpm or more for 20 seconds to outrun them.'),
  D('dare-paparazzi', 'paparazzi', 'Paparazzi', 60, 15, 'steady', ['slope', 'road', 'basic'], 'Hold their power steady, within 5 %, for 15 seconds.'),
]

export const dareDef = (id: string): DareDef | undefined => DARES.find((d) => d.id === id)
export const isDareId = (id: string): id is DareId => DARES.some((d) => d.id === id)

/** The tailwind: a kind gift (spent, never staked), 30 s at half the target or 3 % less steep. */
export const TAILWIND = { id: 'gift-tailwind' as const, name: 'Tailwind', price: 30, effortS: 30, blurb: 'A kind breeze: 30 seconds at half their target to recover.', ready: true }
/** The thunderstorm: watchers chip in, and at STORM_POOL it rains with three bolts in a minute, each judged like a bolt. */
export const STORM = { id: 'counter-storm' as const, name: 'Thunderstorm', price: 200, blurb: 'Chip in with the others. At 200 it rains, with three bolts in a minute.', ready: true }
export const STORM_POOL = 200
/** A chip-in into the storm, at least (and at most what's left of the pool). */
export const STORM_CHIP_MIN = 10
/** The storm's bolts: each one's ten seconds count toward the budget. */
export const STORM_BOLTS = 3

/** The moment a line item plays as. */
export function momentOfItem(item: LineItem): MomentKind {
  if (isChaseItem(item)) return chaseMomentOf(item)
  if (item === 'gift-tailwind') return 'tailwind'
  if (item === 'counter-storm') return 'storm'
  return dareDef(item)!.moment
}

/** The forced effort a line item counts toward the dare budget, s: none for the tailwind. */
export function forcedS(item: LineItem): number {
  if (isChaseItem(item)) return chaseEffortS(item)
  if (item === 'gift-tailwind') return 0
  if (item === 'counter-storm') return STORM_BOLTS * 10
  return dareDef(item)?.effortS ?? 0
}

/** How long it plays from the start of its warning to the end of its effort, ms. */
export function playMs(item: LineItem): number {
  const kind = momentOfItem(item)
  return PHASES[kind].reduce((a, [, ms]) => a + ms, 0)
}

/** When its effort starts, ms after its warning starts (the tailwind has none). */
export const effortFrom = (item: LineItem): number => (item === 'gift-tailwind' ? 0 : WARN_MS)

// The rules the database holds to as well --------------------------------------------------------------------------

/** Nobody can dare in their first 20 seconds on the sky, so their cloud is always there before anything happens. */
export const GRACE_MS = 20_000
/** Two minutes between dares from the same watcher. */
export const COOLDOWN_MS = 2 * 60_000
/** One dare at a time, and up to three waiting in a queue the rider and the watchers see. */
export const QUEUE_MAX = 3
/** Forced effort a rider takes from dares in any ten minutes, by default, s (the rider sets 0 to 3 minutes). */
export const DEFAULT_BUDGET_S = 60
export const BUDGET_MAX_S = 180
export const BUDGET_WINDOW_MS = 10 * 60_000
/** How long a shield lasts once the rider raises it, by default, min (the rider sets it). */
export const DEFAULT_SHIELD_MIN = 5
export const SHIELD_MIN_MIN = 1
export const SHIELD_MAX_MIN = 30
/** A double dare is accepted with a wave within this long, or the sender keeps their Hogbucks. */
export const DOUBLE_ACCEPT_MS = 10_000
/** A dare that has waited this long in the queue (shields up, a long dare ahead) is called off, stakes back. */
export const QUEUE_WAIT_MS = 4 * 60_000
/** The database waits this long past a dare's end for how it went, then gives both stakes back. */
export const RESULT_GRACE_MS = 2 * 60_000
/**
 * A rider takes at most this much from other riders in a UTC day, dares and bets together (one shared cap); past it a
 * dare's stakes go back instead. A transfer guard only: it never touches what riding pays.
 */
export const DARES_WON_A_DAY = 1_500
/**
 * Staked dares (a dare, a chase, a chip into the storm) open on both sides with one CrankHog ride the database has paid
 * for (Ray, 15 December 2026: no 1,000-Hogbucks cliff, "just make it a single ride in crankhog"; it was 1,000 earned and
 * a week-old account before); gifts and pranks never wait for it. What the tray says to a sender without one.
 */
export const DARES_OPEN_WORDS = 'Dares open after your first ride in CrankHog.'

// Shields ------------------------------------------------------------------------------------------------------------

export type ShieldReason = 'manual' | 'test' | 'start' | 'hr' | 'hard' | 'safety'

/** The automatic shields: an FTP test, heart rate over 95 % of max, a step over 120 % of FTP. */
export const HR_SHIELD = 0.95
export const HARD_SHIELD = 1.2

export const SHIELD_WORDS: Readonly<Record<ShieldReason, string>> = {
  manual: 'Your shield’s up',
  test: 'Shields up for the FTP test',
  // only from an app before 2.11: Ray, December 2026, "if the shield is off, then anything is good to go"
  start: 'Shields up for the first five minutes',
  hr: 'Shields up while your heart rate is high',
  hard: 'Shields up for this interval',
  safety: 'Shields up for a while after that',
}

/** After distress or a safety line, shields stay up at least this long. */
export const SAFETY_SHIELD_MS = 5 * 60_000

/**
 * Why dares are paused right now, or null. The automatic shields first: they're the ones that protect. Hard covers a
 * workout step over 120 % of FTP, the ERG the trainer is asked to hold over it (a manual ERG too), HR-ERG altogether
 * (it chases a heart rate, never a dare), and any max effort or test effort.
 */
export function shieldNow(c: {
  ftpTest: boolean
  hr: number | null
  maxHr: number | null
  /** The workout step's target, W. */
  targetW: number | null
  /** The ERG target the controller holds now, before any dare's overlay (intensity applied), W; null outside ERG. */
  ergW?: number | null
  /** The trainer is chasing a heart rate (HR-ERG). */
  hrErg?: boolean
  /** A max-effort step, or a test's effort. */
  maxEffort?: boolean
  ftpW: number
  /** The rider's own shield switch (renderer hogbucks/shield.ts). */
  manual: boolean
  /** Distress or a safety line raised shields until then, ms. */
  safetyUntil?: number
  now: number
}): ShieldReason | null {
  if (c.ftpTest) return 'test'
  if ((c.safetyUntil ?? 0) > c.now) return 'safety'
  if (c.hr !== null && c.maxHr !== null && c.maxHr > 0 && c.hr > c.maxHr * HR_SHIELD) return 'hr'
  if (c.hrErg || c.maxEffort) return 'hard'
  if (c.targetW !== null && c.ftpW > 0 && c.targetW > c.ftpW * HARD_SHIELD) return 'hard'
  if (c.ergW !== null && c.ergW !== undefined && c.ftpW > 0 && c.ergW > c.ftpW * HARD_SHIELD) return 'hard'
  if (c.manual) return 'manual'
  return null
}

/** A shield that should stop a dare already running: the ones that guard the rider's body or a test. */
export const stopsRunning = (r: ShieldReason | null): boolean => r === 'test' || r === 'hr' || r === 'hard' || r === 'safety'

// Consent and the ride's shape (shared with the chases to come) -----------------------------------------------------

/**
 * What the rider's Dares let a line item do right now: run (a staked dare, or the tailwind on the trainer), show only
 * (the tailwind under Pranks and gifts: a picture, never the trainer), or nothing (called off, stakes back). Re-asked as
 * each one starts and every tick, so turning Dares off mid-ride calls off whatever is queued or playing.
 */
export function modeAllows(mode: 'off' | 'pranks' | 'wave' | 'anytime', item: LineItem): 'run' | 'show' | 'no' {
  if (mode === 'off') return 'no'
  if (mode === 'pranks') return item === 'gift-tailwind' ? 'show' : 'no'
  return 'run'
}

/**
 * Whether dares land with no more ado: every mode that takes them. 'wave' (After I wave) is what every rider's settings
 * held before the shield switch took its place (Ray, December 2026), so it reads as Anytime; it's never written now.
 */
export const daresOpen = (mode: 'off' | 'pranks' | 'wave' | 'anytime'): boolean => mode === 'wave' || mode === 'anytime'

/**
 * Whether a wave is the rider's own say-so (taking a double dare): W, the button or the cloud menu, or a
 * hands-free wave that really greeted someone waiting. A spin-up in a cadence drill greets nobody, and Auto-wave is the
 * app's, never the rider's.
 */
export function deliberateWave(how: 'button' | 'key' | 'hands-free' | 'auto', greeted: boolean): boolean {
  if (how === 'button' || how === 'key') return true
  return how === 'hands-free' && greeted
}

/** Room left in the workout step for a line item's warning and effort (with a second to spare), or no step at all. */
export function fitsStep(item: LineItem, stepLeftS: number | null | undefined): boolean {
  return stepLeftS === null || stepLeftS === undefined || stepLeftS * 1000 >= playMs(item) + 1_000
}

/** Readings must cover at least this share of a dare's judged seconds for a verdict; fewer, and it's called off. */
export const COVER_SHARE = 0.6

// What fits ------------------------------------------------------------------------------------------------------------

export interface FitContext {
  control: RideControl | null
  /** Readings the ride has: power for the power dares, cadence for the mosquitoes. */
  power: boolean
  cadence: boolean
  /** The rider wears the rickshaw: there's one Sir Loin on screen, so no hitch (mascot/hog.ts hogOnTheRoad). */
  rickshaw: boolean
  /** An FTP test: no tailwind either (it would change the test). */
  ftpTest: boolean
  /** The rider has a real FTP (false: the app's stand-in), for what's paced by it (ftpPaced). Left out: real. */
  ftp?: boolean
  /** The trainer takes Slope commands (false: ERG only), for a chase in ERG, which hands it to Slope. Left out: it does. */
  sim?: boolean
}

/**
 * Paced by the rider's FTP itself (a bolt's floor, a wall's 110 %, a storm's bolts, every boar's pace): with only the
 * app's stand-in FTP they'd be paced wrong (a razorback at 140 % of a real 150 W), so they need a real one. The headwind
 * and the hitch pace from the rider's own target or recent power, not the FTP.
 */
export const ftpPaced = (item: LineItem): boolean => isChaseItem(item) || item === 'dare-bolt' || item === 'dare-wall' || item === 'counter-storm'

/** Whether a chase fits how the rider rides: any way with power and a real FTP, and in ERG only on a trainer that takes Slope. */
export const chaseFits = (c: FitContext): boolean => c.control !== null && c.power && !c.ftpTest && c.ftp !== false && (c.control !== 'erg' || c.sim !== false)

/** Whether a dare fits how the rider rides now. */
export function dareFits(d: DareDef, c: FitContext): boolean {
  if (c.control === null || !d.fits.includes(c.control) || c.ftpTest) return false
  if (c.ftp === false && ftpPaced(d.id)) return false
  if (d.id === 'dare-hitch' && c.rickshaw) return false
  if (d.judge === 'cadence') return c.cadence
  return c.power
}

/** What the rider's app offers now (told to the database, which refuses the rest): the dares that fit, the tailwind, the storm. */
export function offerNow(c: FitContext): LineItem[] {
  const out: LineItem[] = DARES.filter((d) => d.ready && dareFits(d, c)).map((d) => d.id)
  if (c.control !== null && !c.ftpTest && TAILWIND.ready) out.push('gift-tailwind')
  if (c.control !== null && c.power && !c.ftpTest && c.ftp !== false && STORM.ready) out.push('counter-storm')
  // the boars: a chase is judged by power alone, so any way of riding with a power reading fits (with a real FTP, and in
  // ERG only on a trainer that takes Slope)
  if (chaseFits(c)) {
    for (const b of BOARS) if (b.ready) out.push(b.id)
    if (STAMPEDE.ready) out.push(STAMPEDE_ID)
  }
  return out
}

/**
 * How the trainer is being driven, from what the controller is asked for (before a dare's overlay), whether a trainer
 * is connected that takes commands, and whether the ride follows a journey's road there. Null: nothing to dare with
 * (no trainer, no power, no cadence).
 */
export function controlOf(c: { trainer: boolean; mode: 'idle' | 'erg' | 'hr' | 'sim' | 'resistance'; road: boolean; power: boolean; cadence: boolean }): RideControl | null {
  if (c.trainer && (c.mode === 'erg' || c.mode === 'hr')) return 'erg'
  if (c.trainer && c.mode === 'sim') return c.road ? 'road' : 'slope'
  if (c.trainer && c.mode === 'resistance') return 'slope'
  return c.power || c.cadence ? 'basic' : null
}

// What a dare asks --------------------------------------------------------------------------------------------------

export interface TargetContext {
  ftpW: number
  /** The ERG target the trainer holds now (intensity applied), or a workout step's target with ERG off; null with none. */
  targetW: number | null
  /** The rider's average power over the half minute before the warning, W; null without power. */
  beforeW: number | null
}

/** The no-op overlay a dare starts from. */
const IDENTITY: OverlayShape = { ergScale: 1, ergFloorW: 0, gradeAdd: 0, gradeFloor: -Infinity, levelScale: 1, levelAdd: 0 }

/**
 * What a dare does to the trainer (laid over what the ride wants, in the one controller): null where nothing changes
 * (the mosquitoes, the paparazzi, a trainer CrankHog can't control).
 * - bolt: ERG to FTP or the target + 25 %, whichever is more; 6 % steeper (Level up 18).
 * - headwind: ERG + 15 %; 3 % steeper (Level up 9).
 * - wall: ERG to 110 % of FTP (never under the target); at least an 8 % ramp (Level up 24).
 * - hitch: ERG + 8 %; 5 % steeper (Level up 15).
 * - tailwind: ERG at half; 3 % less steep (Level halved).
 */
export function overlayOf(item: LineItem, control: RideControl, ftpW: number): OverlayShape | null {
  if (control === 'basic') return null
  // a chase hands ERG to Slope for its first leg (the dare host lays each leg's itself)
  if (isChaseItem(item)) return chaseOverlay(item, control, 0)
  switch (item) {
    case 'dare-bolt':
    case 'counter-storm':
      return { ...IDENTITY, ergScale: 1.25, ergFloorW: ftpW, gradeAdd: 6, levelAdd: 18 }
    case 'dare-headwind':
      return { ...IDENTITY, ergScale: 1.15, gradeAdd: 3, levelAdd: 9 }
    case 'dare-wall':
      return { ...IDENTITY, ergFloorW: Math.round(ftpW * 1.1), gradeFloor: 8, levelAdd: 24 }
    case 'dare-hitch':
      return { ...IDENTITY, ergScale: 1.08, gradeAdd: 5, levelAdd: 15 }
    case 'gift-tailwind':
      return { ...IDENTITY, ergScale: 0.5, gradeAdd: -3, levelScale: 0.5 }
    default:
      return null
  }
}

/**
 * The watts a power dare asks for: in ERG what the trainer now holds; elsewhere the same sum over the target if there
 * is one, or the half minute before (a free ride has no target). Null for the cadence and steadiness dares.
 */
export function targetOf(item: LineItem, c: TargetContext): number | null {
  // a chase: the watts the boar runs at as it starts (the banner follows its legs)
  if (isChaseItem(item)) return paceWatts(item, 0, c.ftpW)
  const base = c.targetW ?? c.beforeW
  switch (item) {
    case 'dare-bolt':
    case 'counter-storm':
      return Math.round(Math.max(c.ftpW, (base ?? 0) * 1.25))
    case 'dare-headwind':
      return base === null ? Math.round(c.ftpW * 0.85) : Math.round(base * 1.15)
    case 'dare-wall':
      return Math.round(Math.max(c.ftpW * 1.1, c.targetW ?? 0))
    case 'dare-hitch':
      return base === null ? Math.round(c.ftpW * 0.8) : Math.round(base * 1.08)
    case 'gift-tailwind':
      return base === null ? null : Math.round(base * 0.5)
    default:
      return null
  }
}

/** What the rider sees to hold during a dare: watts, rpm, or "steady". */
export function targetWords(item: LineItem, targetW: number | null): string {
  if (isChaseItem(item)) return targetW === null ? 'Outrun it' : `Hold ${targetW} W`
  if (item === 'dare-mosquito') return `${MOSQUITO_RPM}+ rpm`
  if (item === 'dare-paparazzi') return 'Steady, within 5 %'
  if (item === 'gift-tailwind') return targetW === null ? 'Ease off' : `Ease off to ${targetW} W`
  return targetW === null ? 'Go hard' : `${targetW} W`
}

// Judging -------------------------------------------------------------------------------------------------------------

/** Pass at an average of at least this share of the target (bolt and the other power dares). */
export const PASS_SHARE = 0.95
/** In ERG a target jump does the work: pass by keeping cadence over this, with power within 5 % of the target. */
export const ERG_CADENCE = 60
/** ERG's first seconds of a jump aren't judged: the trainer takes a moment to get there. */
export const ERG_SETTLE_S = 3
/** The share of the effort's readings that must keep to it (a dip of a second or two isn't a fail). */
export const KEEP_SHARE = 0.9
/** The paparazzi: within this much of the dare's own average. */
export const STEADY_BAND = 0.05
const STEADY_SETTLE_S = 2

export interface JudgeSample {
  /** s into the effort */
  t: number
  power: number | null
  cadence: number | null
  /** In ERG, the watts the trainer is commanded to hold now (the overlay as ramped, intensity applied): the target to meet. */
  targetW?: number | null
}

export interface JudgeState {
  /** How far through, 0 to 1. */
  u: number
  /** On track now: the drawers and the banner show it. */
  ok: boolean
  /** The average so far, W (power dares), or the share kept so far (cadence and steadiness). */
  avgW: number | null
  kept: number | null
}

/**
 * Judges one dare's effort from readings about four times a second. Missing is not zero: a power dare with no power
 * reading at all can't be judged (null: called off, stakes back), and a gap is simply left out.
 */
export class DareJudge {
  private readonly samples: JudgeSample[] = []
  constructor(
    readonly item: LineItem,
    readonly control: RideControl,
    readonly targetW: number | null,
    readonly effortS: number,
  ) {}

  push(s: JudgeSample): void {
    if (s.t < 0 || s.t > this.effortS) return
    const last = this.samples.at(-1)
    if (last && s.t <= last.t) return
    this.samples.push(s)
  }

  private get kind(): Judge {
    if (this.item === 'dare-mosquito') return 'cadence'
    if (this.item === 'dare-paparazzi') return 'steady'
    return 'power'
  }

  private judged(): JudgeSample[] {
    const settle = this.kind === 'steady' ? STEADY_SETTLE_S : this.kind === 'power' && this.control === 'erg' ? ERG_SETTLE_S : 0
    return this.samples.filter((s) => s.t >= settle)
  }

  /** How it's going, `t` s into the effort. */
  state(t: number): JudgeState {
    const u = Math.max(0, Math.min(1, t / this.effortS))
    const r = this.score()
    return { u, ok: r === null ? true : r.ok, avgW: r?.avgW ?? null, kept: r?.kept ?? null }
  }

  /** The verdict at the effort's end: pass, fail, or null (too few readings to judge it by, so it's called off). */
  verdict(): 'pass' | 'fail' | null {
    const xs = this.judged()
    const enough = this.kind === 'cadence' ? this.covered(xs, (s) => s.cadence !== null) : this.covered(xs, (s) => s.power !== null)
    if (!enough) return null
    const r = this.score()
    if (r === null) return null
    return r.ok ? 'pass' : 'fail'
  }

  /** Readings cover enough of the judged seconds: at least COVER_SHARE of them have one (missing is not zero). */
  private covered(xs: readonly JudgeSample[], has: (s: JudgeSample) => boolean): boolean {
    const settle = this.kind === 'steady' ? STEADY_SETTLE_S : this.kind === 'power' && this.control === 'erg' ? ERG_SETTLE_S : 0
    const span = Math.max(1, Math.round(this.effortS - settle))
    const seconds = new Set<number>()
    for (const s of xs) if (has(s)) seconds.add(Math.floor(s.t))
    return seconds.size >= Math.ceil(span * COVER_SHARE)
  }

  private score(): { ok: boolean; avgW: number | null; kept: number | null } | null {
    const xs = this.judged()
    switch (this.kind) {
      case 'cadence': {
        const c = xs.filter((s) => s.cadence !== null)
        if (c.length === 0) return null
        const kept = c.filter((s) => s.cadence! >= MOSQUITO_RPM).length / c.length
        return { ok: kept >= KEEP_SHARE, avgW: null, kept }
      }
      case 'steady': {
        // a 0 W reading is a reading (a coast in the middle isn't steady)
        const p = xs.filter((s) => s.power !== null)
        if (p.length === 0) return null
        const avg = p.reduce((a, s) => a + s.power!, 0) / p.length
        const kept = p.filter((s) => Math.abs(s.power! - avg) <= avg * STEADY_BAND).length / p.length
        return { ok: kept >= KEEP_SHARE, avgW: Math.round(avg), kept }
      }
      default: {
        const p = xs.filter((s) => s.power !== null)
        if (p.length === 0 || this.targetW === null) return p.length === 0 ? null : { ok: true, avgW: null, kept: null }
        const avg = p.reduce((a, s) => a + s.power!, 0) / p.length
        // in ERG the target is what the trainer was really commanded (as ramped, as it moved): holding exactly what ERG
        // asks can't fail
        const asked = p.filter((s) => s.targetW !== null && s.targetW !== undefined)
        const target = this.control === 'erg' && asked.length > 0 ? asked.reduce((a, s) => a + s.targetW!, 0) / asked.length : this.targetW
        const strong = avg >= target * PASS_SHARE
        if (this.control !== 'erg') return { ok: strong, avgW: Math.round(avg), kept: null }
        // ERG holds the watts: keep the cadence up and the power within 5 % of the target
        const c = xs.filter((s) => s.cadence !== null)
        const kept = c.length === 0 ? 1 : c.filter((s) => s.cadence! > ERG_CADENCE).length / c.length
        return { ok: strong && kept >= KEEP_SHARE, avgW: Math.round(avg), kept }
      }
    }
  }
}

// The storm's three bolts -------------------------------------------------------------------------------------------

/** How each of a storm's three bolts went, as the database takes it: 'p' or 'f' for each, e.g. "pfp". */
export const stormResult = (bolts: readonly ('pass' | 'fail')[]): string => bolts.map((b) => (b === 'pass' ? 'p' : 'f')).join('')

/**
 * Splits `total` Hogbucks among chip-ins by what each put in (largest remainder, ties to whoever put in more, then the
 * first to chip in), so it always adds up. The database splits a storm's payouts the same way.
 */
export function splitByShare(total: number, shares: readonly { id: string; amount: number }[]): Map<string, number> {
  const sum = shares.reduce((a, s) => a + s.amount, 0)
  const out = new Map<string, number>()
  if (sum <= 0 || total <= 0) {
    for (const s of shares) out.set(s.id, 0)
    return out
  }
  const raw = shares.map((s, i) => ({ id: s.id, i, amount: s.amount, exact: (total * s.amount) / sum }))
  let given = 0
  for (const r of raw) {
    const f = Math.floor(r.exact)
    out.set(r.id, f)
    given += f
  }
  const order = [...raw].sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)) || b.amount - a.amount || a.i - b.i)
  for (let k = 0; given < total && k < order.length; k++, given++) out.set(order[k]!.id, out.get(order[k]!.id)! + 1)
  return out
}

/** A storm's stake split into its three bolts, as the database splits it: 67, 67, 66 for 200. */
export function boltThirds(total: number): number[] {
  const base = Math.floor(total / STORM_BOLTS)
  const extra = total - base * STORM_BOLTS
  return Array.from({ length: STORM_BOLTS }, (_, i) => base + (i < extra ? 1 : 0))
}

// The dare budget --------------------------------------------------------------------------------------------------

/** Forced effort from dares started in the window before `now`, s; and whether one more of `s` fits the budget. */
export function budgetUsed(started: readonly { at: number; s: number }[], now: number): number {
  return started.filter((x) => now - x.at < BUDGET_WINDOW_MS).reduce((a, x) => a + x.s, 0)
}
export const fitsBudget = (started: readonly { at: number; s: number }[], s: number, budgetS: number, now: number): boolean => s === 0 || budgetUsed(started, now) + s <= budgetS

// Hands-free reactions -------------------------------------------------------------------------------------------------

/** A sprint over this share of FTP, held this long, flexes at the clouds. */
export const FLEX_SHARE = 1.5
export const FLEX_HOLD_MS = 3_000
/** Two spin-ups within this long give a thumbs up: each this far over the ten seconds before, rpm, held this long. */
export const THUMBS_WITHIN_MS = 6_000
export const THUMBS_RISE_RPM = 15
export const THUMBS_HOLD_MS = 800
/** After a reaction, none for this long. */
export const REACT_REST_MS = 10_000

/** Watches the ride for the hands-free reactions while friends are watching. Pure: fed readings, it says when one happens. */
export class ReactWatch {
  private readonly cad: { t: number; c: number }[] = []
  private hardSince: number | null = null
  private upSince: number | null = null
  private wasUp = false
  private spins: number[] = []
  private restUntil = 0

  reset(): void {
    this.cad.length = 0
    this.hardSince = null
    this.upSince = null
    this.wasUp = false
    this.spins = []
  }

  push(s: { t: number; power3s: number | null; cadence: number | null; ftpW: number }): 'flex' | 'thumbs' | null {
    // the sprint: the 3-second power over 150 % of FTP for three seconds
    if (s.power3s !== null && s.ftpW > 0 && s.power3s > s.ftpW * FLEX_SHARE) this.hardSince ??= s.t
    else this.hardSince = null
    // the spin-ups, over the average of the ten seconds before each
    const base = this.baseline(s.t)
    if (s.cadence !== null) {
      this.cad.push({ t: s.t, c: s.cadence })
      while (this.cad.length > 0 && s.t - this.cad[0]!.t > 14_000) this.cad.shift()
    }
    const up = base !== null && s.cadence !== null && s.cadence >= base + THUMBS_RISE_RPM
    if (up) this.upSince ??= s.t
    else this.upSince = null
    const spun = up && this.upSince !== null && s.t - this.upSince >= THUMBS_HOLD_MS
    if (spun && !this.wasUp) this.spins = [...this.spins.filter((x) => s.t - x <= THUMBS_WITHIN_MS), s.t]
    if (!up) this.wasUp = false
    else if (spun) this.wasUp = true
    if (s.t < this.restUntil) return null
    if (this.hardSince !== null && s.t - this.hardSince >= FLEX_HOLD_MS) return this.reacted(s.t, 'flex')
    if (this.spins.length >= 2) return this.reacted(s.t, 'thumbs')
    return null
  }

  private reacted(t: number, r: 'flex' | 'thumbs'): 'flex' | 'thumbs' {
    this.restUntil = t + REACT_REST_MS
    this.spins = []
    this.hardSince = null
    return r
  }

  /** The average cadence of the ten seconds before the last two: a spin-up stands out from it. */
  private baseline(now: number): number | null {
    const win = this.cad.filter((x) => x.t <= now - 2_000 && x.t > now - 12_000)
    if (win.length < 4) return null
    const avg = win.reduce((a, x) => a + x.c, 0) / win.length
    return avg >= 50 ? avg : null
  }
}

// Words -------------------------------------------------------------------------------------------------------------

/** The coach's countdown as a dare lands: "Bolt from Dana in 3… 2… 1." */
export function warnWords(item: LineItem, name: string, double: boolean): string {
  if (isChaseItem(item)) return item === STAMPEDE_ID ? 'A stampede, from the crowd, in 3… 2… 1.' : `${double ? 'A double dare: a ' : 'A '}${chaseName(item).replace(/^The /, '').toLowerCase()} from ${name} in 3… 2… 1.`
  const what = item === 'counter-storm' ? 'A thunderstorm' : item === 'gift-tailwind' ? 'A tailwind' : `${double ? 'Double ' : ''}${SHORT[item]}`
  const lower = double ? what.toLowerCase() : what
  return item === 'counter-storm' ? `${what} from the crowd in 3… 2… 1.` : `${double ? 'A ' + lower : what} from ${name} in 3… 2… 1.`
}

const SHORT: Readonly<Record<DareId, string>> = {
  'dare-bolt': 'Bolt',
  'dare-headwind': 'Headwind',
  'dare-wall': 'Wall',
  'dare-hitch': 'Sir Loin',
  'dare-mosquito': 'Mosquitoes',
  'dare-paparazzi': 'Paparazzi',
}

export const isLineItem = (id: string): id is LineItem => isDareId(id) || id === 'gift-tailwind' || id === 'counter-storm' || isChaseItem(id)

/**
 * The way out of a dare that isn't a fail, said on its warning: shields up before it begins calls it off with every stake
 * back (End dare, or ending the ride, fails it). Where there's no keyboard (an iPhone or iPad), the Shield button.
 */
export const shieldWayOut = (touch: boolean): string => (touch ? 'Tap Shield to skip it' : 'Hold W for your shield to skip it')

/** A line item's name. */
export const itemName = (item: LineItem): string => (isChaseItem(item) ? chaseName(item) : item === 'gift-tailwind' ? TAILWIND.name : item === 'counter-storm' ? STORM.name : dareDef(item)!.name)

/** A pooled item (the storm, the stampede): chipped into by many, so no cooldown or queue check on a chip-in. */
export const isPooled = (item: LineItem): boolean => item === 'counter-storm' || item === STAMPEDE_ID

/** The crew wire's highlight for a ride's dares, or null when there's nothing to tell: "Dana grounded three bolts." */
export function wireLine(name: string, d: { boltsPassed: number; passed: number; failed: number }): string | null {
  const n = (k: number) => (['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][k] ?? String(k))
  if (d.boltsPassed >= 2) return `${name} grounded ${n(d.boltsPassed)} bolts.`
  if (d.passed >= 3) return `${name} beat ${n(d.passed)} dares in one ride.`
  if (d.passed + d.failed >= 3 && d.failed > d.passed) return `${name} took ${n(d.passed + d.failed)} dares and lost ${n(d.failed)}.`
  return null
}

// The tray's first check ---------------------------------------------------------------------------------------------

/** What the tray knows when it offers a dare: the room's dare state as the rider's app said it, the sender's own numbers. */
export interface DareAsk {
  name: string
  /** The rider's dares (core/community/watch.ts DareRoom); null from an app without them. */
  room: { open: boolean; shield: ShieldReason | null; offer: readonly string[]; line: readonly unknown[]; mode?: string; staked?: boolean; ftp?: boolean; sim?: boolean } | null
  /** The rider's Dares mode, as far as the hello says: false when gifts and pranks are off. */
  takes: boolean
  balance: number | null
  /** Whether the sender has a paid CrankHog ride (hogbucks_me's `rode`); null or left out while not known (the database checks). */
  rode?: boolean | null
  owed: number
  joinedAt: number
  daredAt: number
  now: number
}

/**
 * Why a dare (or the tailwind, or a chip-in) can't go, in the tray's words, or null: the same rules the database holds,
 * as far as the tray can see them. The rider's cover it can't see (the piggy bank is private): the database says that.
 */
export function dareProblem(item: LineItem, stake: number, a: DareAsk): string | null {
  if (!a.takes) return `${a.name} has dares turned off.`
  if (!a.room) return `${a.name}’s CrankHog can’t take dares.`
  const gift = item === 'gift-tailwind'
  if (a.room.mode === 'off') return `${a.name} has dares turned off.`
  if (!gift && a.room.mode === 'pranks') return `${a.name} takes gifts and pranks, not dares.`
  // the rider stakes as much as the sender, so they meet the same bar (a made-up friend could lose to the main account)
  // never why: their meter and their account's age are theirs
  if (!gift && a.room.staked === false) return `${a.name} can’t take staked dares yet. Gifts and pranks still land.`
  if (!gift && !a.room.open && !a.room.shield) return `Dares open once ${a.name} waves.`
  // the rider's own shield keeps the tailwind off too: their app takes it out of the offer
  if (a.room.shield === 'manual' && (!gift || !a.room.offer.includes(item))) return `${a.name}’s shield is up, so nothing that changes their resistance.`
  if (!gift && a.room.shield) return SHIELD_WORDS[a.room.shield].replace('Shields up', `${a.name}’s shields are up`).replace(' your ', ' their ')
  // a stand-in FTP, or an ERG-only trainer for a chase: said, rather than "doesn't fit"
  if (a.room.ftp === false && ftpPaced(item)) return `${a.name} hasn’t set an FTP yet, so nothing paced by it.`
  if (a.room.sim === false && isChaseItem(item) && !a.room.offer.includes(item)) return `${a.name}’s trainer can’t take a chase in ERG.`
  if (!a.room.offer.includes(item)) return `That doesn’t fit how ${a.name} is riding right now.`
  if (a.now - a.joinedAt < GRACE_MS) return `Nobody dares in their first 20 seconds.`
  if (!isPooled(item) && a.now - a.daredAt < COOLDOWN_MS) return 'One every two minutes from each of you.'
  if (!isPooled(item) && a.room.line.length >= QUEUE_MAX + 1) return `${a.name}’s queue is full.`
  if (!gift && a.rode === false) return DARES_OPEN_WORDS
  if (a.owed > 0) return `You owe ${a.owed.toLocaleString('en-US')} from a deleted workout. Your next workouts pay it off first.`
  if (a.balance === null) return 'Finding your piggy bank…'
  if (a.balance < 0) return 'You lost a dare. Earn it back before you send anything.'
  if (a.balance < stake) return `${(stake - a.balance).toLocaleString('en-US')} to go`
  return null
}
