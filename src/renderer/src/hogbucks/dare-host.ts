// Dares on the rider's own ride (Ray's picks, December 2026; the rules are
// core/hogbucks/dares.ts, the money supabase/migrations/*_hogbucks_dares.sql).
// The rider's watch host (community/watch-host.ts) hands this every dare the
// database passes into the room's stands; this keeps the line (one playing,
// up to three waiting), runs each one in turn and tells the database how it
// went. A dare is warned of for three seconds (a countdown with a sound, the
// sender's cloud lit, the coach's "Bolt from Dana in 3… 2… 1."), then ridden:
// the trainer gets one overlay over what the ride wants (the controller's,
// core/control/trainer-controller.ts), taken off the moment it ends, and the
// judge watches power or cadence. On a trainer CrankHog can't control it only
// shows the target. A double dare waits ten seconds for a wave.
//
// What the rider's app knows (whether their wave opened the room, shields,
// the dare budget, what fits how they ride) goes to the database for each
// room, so it refuses dares up front in words. Safety wins: distress, a safety
// line, a pause or a stop calls the dare off with every stake back; ending it
// (the End dare button) or the ride fails it.
//
// A boar chase (core/hogbucks/boars.ts) is one more kind on the same line,
// under every guard the dares have: the hedge rustles through the warning,
// then the gap is judged from power (ChaseJudge) and fed to the moment's
// track (and the room, once a second) for the drawers; in ERG each leg hands
// the trainer to Slope with an overlay that ends by itself at the leg's end.
// Caught is a fail the moment the gap closes; escaped is a pass at the end.
// The heartbeat plays while it's close, and the chase's sounds and lines keep
// quiet whenever the coach must be heard (`quiet`).
import { gameOnTheBike } from '@game/state'
import type { DareRoom } from '@core/community/watch'
import { SHIFT_DOWN, boarLabel, chaseCheer, chaseTrend, type ChaseTrend, chaseOverlay, chaseRoast, chaseWarnWords, chaseWords, ChaseJudge, ChaseTrack, isChaseItem, legAt, legEndS, OVERLAY_SPARE_MS, STAMPEDE_ID, type BoarTag, type ChaseItem, type ChaseState } from '@core/hogbucks/boars'
import { scaledErgTarget, type OverlayShape, type TrainerController } from '@core/control/trainer-controller'
import type { RideSession } from '@core/ride/session'
import {
  chaseFits,
  controlOf,
  daresOpen,
  deliberateWave,
  fitsStep,
  modeAllows,
  SAFETY_SHIELD_MS,
  DareJudge,
  dareDef,
  dareFits,
  DOUBLE_ACCEPT_MS,
  effortFrom,
  forcedS,
  fitsBudget,
  isLineItem,
  itemName,
  momentOfItem,
  offerNow,
  overlayOf,
  playMs,
  QUEUE_WAIT_MS,
  shieldNow,
  stopsRunning,
  stormResult,
  targetOf,
  targetWords,
  warnWords,
  type JudgeState,
  type LineItem,
  type RideControl,
  type ShieldReason,
} from '@core/hogbucks/dares'
import { endMoment, PHASES, STORM_STRIKES, WARN_MS, type DareMoment, type Moment } from '@core/hogbucks/moments'
import type { WatchSound } from '../audio/watch-sounds'
import { hogIsOut } from '../brand/hog/useHogRace'
import { getRuntime } from '../runtime/composition'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { dareModeHere } from './dares-shown'
import { hogbucksCloud } from './client'
import { hogbucksStore } from './store'
import { setShield, shieldStore } from './shield'

/** A dare waiting its turn or playing. */
export interface LineEntry {
  id: string
  item: LineItem
  /** Who sent it (null: the storm, whose watchers are `crowd`). */
  from: string | null
  stake: number
  double: boolean
  crowd: string[]
  /** The day's cap on dare winnings is reached: it plays, the stakes go back. */
  capped: boolean
  heardAt: number
  /** A chase's boar as the database picked it (null: an older database's, drawn nameless), or a stampede's herd. */
  boar?: BoarTag | null
  herd?: BoarTag[]
}

/** The dare playing: offered (a double, waiting for a wave), warned of, or being ridden. */
export interface LiveDare {
  entry: LineEntry
  phase: 'offer' | 'warn' | 'effort'
  /** When the offer, or the warning, began, ms. */
  at: number
  /** When the effort begins and ends, ms (from the warning). */
  effortAt: number
  endAt: number
  control: RideControl
  targetW: number | null
  words: string
  state: JudgeState | null
  /** A storm's bolt being ridden now (0 to 2), or null. */
  bolt: number | null
  /** When the database expects its end, by this device's clock: when it heard the start, plus the dare's length; null before. */
  serverEnd: number | null
  /** The workout step and the controller's mode it started on: a new one under it calls it off. */
  segment: number | null
  mode: string
  /** Only a picture, never the trainer (the tailwind under Pranks and gifts, or with a shield up). */
  showOnly: boolean
  /** When its warning first began, and the moment it plays as now (a warning a cue held back starts over as a new one). */
  firstWarn: number
  momentId: string
  held: boolean
  restarts: number
  /** A chase being ridden: the gap, the boar's watts, red eyes (latched). */
  chase?: ChaseState | null
}

/** What the ride screen shows of the rider's dares. */
export interface DareView {
  line: LineEntry[]
  live: LiveDare | null
  shield: { reason: ShieldReason; until: number | null } | null
  /** Dares land, shields aside: the rider's Dares take them (core/hogbucks/dares.ts daresOpen). */
  open: boolean
  pool: number
  /** Hogbucks in the stampede's pool so far. */
  herd?: number
}

export const NO_DARES: DareView = { line: [], live: null, shield: null, open: false, pool: 0 }

/** What the host gives this: its store's moments and dares, its signals, sounds and voice, names, and its op chain. */
export interface DareHostDeps {
  view(): DareView
  setView(v: DareView): void
  addMoment(m: Moment): void
  endMoment(id: string, at: number): void
  signal(
    s:
      | { kind: 'dares'; dares: DareRoom }
      | { kind: 'dare'; id: string; item: string; from: string | null; double: boolean; phase: 'offer' | 'start' | 'pass' | 'fail' | 'void' | 'declined'; won?: number; crowd?: string[]; boar?: BoarTag | null; herd?: BoarTag[] }
      | { kind: 'chase'; id: string; gap?: number; trend?: ChaseTrend },
  ): void
  sound(s: WatchSound): void
  speak(text: string): void
  note(text: string): void
  nameOf(id: string): string
  /** Runs `fn` in turn with the room's own ops (the gate is said for the room as it is). */
  chain(fn: () => Promise<unknown>): void
  /** A dare ended: for the recap (a chase's boar too). */
  ended(d: { id: string; from: string | null; item: LineItem; outcome: string; won: number; capped: boolean; boar?: BoarTag | null }): void
  /**
   * Whether the app should keep quiet over the ride now (the coach muted, the distress window, a safety line in the last
   * 12 s): a chase's sounds and lines wait, and its words only show. Left out (tests), never quiet.
   */
  quiet?(): boolean
  /** A line shown in the banner without the coach saying it (while quiet). */
  show?(text: string): void
  /** The rider shares their power with watchers (left out: yes); without it a chase's gap goes only as how it's going. */
  sharesPower?(): boolean
  /** A workout cue or a safety line holds the banner: a dare's warning waits (it must be seen for its whole three seconds). */
  bannerHeld(): boolean
}

/** Breathing room between one dare and the next, ms. */
const GAP_MS = 4_000
/** Zero power and cadence this long during a dare is a stop: called off. */
const STOP_MS = 3_000
/** An overlay's own end is this long past its effort's: if this host ever failed to take it off, the controller would. */
const OVERLAY_GIVE_MS = 1_500
/** How long after its end (ours, or the database's as heard) a pass is reported. */
const REPORT_AFTER_MS = 1_200
/** A pass the database found too soon (the clocks a little apart), or a call it had to untangle, is said once more after this. */
const RETRY_MS = 1_500
/** What the database answers when a result is worth saying once more: too soon, or a deadlock or serialization failure. */
const SAY_AGAIN = /too soon|deadlock|could not serialize|serializ|40P01|40001/i
/**
 * The database's word for a dare whose row another call holds (its rider's account being deleted, another call settling
 * it): nothing was done, never an error; the start, the result and a call-off ask once more, RETRY_MS later.
 */
const BUSY = 'busy'
/** A warning a cue or a safety line keeps off the banner this long (it starts over each time the banner's back) is called off. */
const WARN_HOLD_MS = 20_000
/** The banner's on-track colour holds at least this long, so nothing near the pass line blinks faster than once a second. */
const OK_HOLD_MS = 1_000

/** The rider's say on what friends may send, as it counts on this device: no dares on an iPhone. */
function watchersHere() {
  const w = settingsStore.getState().community.watchers
  return { ...w, dares: dareModeHere(w.dares) }
}

export class DareHost {
  private live: LiveDare | null = null
  private judge: DareJudge | null = null
  private bolts: ('pass' | 'fail' | null)[] = []
  private line: LineEntry[] = []
  private readonly heard = new Set<string>()
  private safetyUntil = 0
  private lastEnded = 0
  /** Dares started in the budget's window, as the database counts them (a dare called off comes back out). */
  private started: { id: string; at: number; s: number }[] = []
  private stoppedSince: number | null = null
  private overlaid = false
  private gateKey = ''
  private offer: readonly string[] = []
  private roomKey = ''
  private viewKey = ''
  private pool = 0
  private herdPool = 0
  private beforeW: number[] = []
  private ticks = new Set<number>()
  private ok = { shown: true, raw: true, since: 0 }
  /** A chase being ridden: its judge, the track its moment is drawn from, its leg, and the heartbeat's and the room's last. */
  private chase: ChaseJudge | null = null
  private track: ChaseTrack | null = null
  private leg = -1
  private beatAt = 0
  private toldGapAt = 0
  private toldGap = 30
  /** A real FTP, and a trainer that takes Slope, as of the last tick (the room hears both, for the tray's words). */
  private ftpOk = true
  private simOk = true

  constructor(private readonly deps: DareHostDeps) {}

  /** A new ride (or the end of one): nothing carries over. */
  reset(): void {
    this.overlay(null)
    this.live = null
    this.judge = null
    this.bolts = []
    this.line = []
    this.heard.clear()
    // a safety shield outlives the ride it came up on, until its time is up
    this.lastEnded = 0
    this.started = []
    this.stoppedSince = null
    this.gateKey = ''
    this.offer = []
    this.roomKey = ''
    this.viewKey = ''
    this.pool = 0
    this.herdPool = 0
    this.beforeW = []
    this.chase = null
    this.track = null
    this.leg = -1
    this.deps.setView(NO_DARES)
  }

  // From the room ---------------------------------------------------------------------------------------------------

  /** A dare the database held and passed into the stands. */
  heardDare(d: { id: string; from: string | null; item: string; stake: number; double: boolean; counter: 'rod' | 'umbrella' | 'decoy' | null; capped: boolean; crowd: string[]; boar?: BoarTag | null; herd?: BoarTag[] }, now: number): void {
    if (this.heard.has(d.id)) return
    this.heard.add(d.id)
    if (!isLineItem(d.item)) {
      // a newer app's dare: called off, stakes back
      void hogbucksCloud.dareResult(d.id, 'void').catch(() => undefined)
      return
    }
    const name = d.from ? this.deps.nameOf(d.from) : 'The crowd'
    if (d.counter === 'decoy') {
      // the rider's bacon decoy met the boar as it landed: off the road after the rasher, stakes back (settled already)
      this.deps.addMoment({ id: `decoy:${d.id}`, kind: 'decoy', from: d.from, at: now, ...(d.boar ? { boar: d.boar } : {}) })
      if (!this.deps.quiet?.()) this.deps.sound('coins')
      this.tell(`Your bacon decoy sent ${d.boar ? boarLabel(d.boar) : `${name}’s boar`} off the road. Stakes back.`)
      this.deps.signal({ kind: 'dare', id: d.id, item: d.item, from: d.from, double: d.double, phase: 'void', won: 0, ...(d.boar ? { boar: d.boar } : {}) })
      this.deps.ended({ id: d.id, from: d.from, item: d.item, outcome: 'decoyed', won: 0, capped: d.capped, boar: d.boar ?? null })
      this.refreshPiggy()
      return
    }
    if (d.counter) {
      // the rider's counter met it as it landed: the database has settled it already
      this.deps.addMoment({ id: `${d.counter}:${d.id}`, kind: d.counter, from: d.from, at: now })
      this.deps.sound(d.counter === 'rod' ? 'crack' : 'coins')
      const won = d.counter === 'rod' && !d.capped ? d.stake : 0
      this.deps.note(d.counter === 'rod' ? `Your lightning rod sent ${name}’s bolt straight back.${won > 0 ? ` ${won} Hogbucks.` : ''}` : `Your umbrella blocked ${name}’s headwind.`)
      this.deps.signal({ kind: 'dare', id: d.id, item: d.item, from: d.from, double: d.double, phase: d.counter === 'rod' ? 'pass' : 'void', won })
      this.deps.ended({ id: d.id, from: d.from, item: d.item, outcome: d.counter === 'rod' ? 'reflected' : 'blocked', won, capped: d.capped })
      this.refreshPiggy()
      return
    }
    if (d.item === 'counter-storm') this.pool = 0
    if (d.item === STAMPEDE_ID) this.herdPool = 0
    this.line.push({ id: d.id, item: d.item, from: d.from, stake: d.stake, double: d.double, crowd: d.crowd, capped: d.capped, heardAt: now, ...(isChaseItem(d.item) ? { boar: d.boar ?? null, herd: d.herd ?? [] } : {}) })
    this.publish()
  }

  /** A chip-in into the storm: the pool grows on everyone's tray. */
  heardStorm(pooled: number): void {
    this.pool = pooled
    this.publish()
  }

  /** A chip-in into the stampede: the pool grows on everyone's tray. */
  heardHerd(pooled: number): void {
    this.herdPool = pooled
    this.publish()
  }

  /**
   * The rider waved. Only their own say-so (W, the button, the cloud menu, or a hands-free wave that really greeted
   * someone waiting; never a spin-up in a cadence drill, never Auto-wave) takes a double dare.
   */
  onWave(how: 'button' | 'key' | 'hands-free' | 'auto', now: number, greeted = false): void {
    if (!deliberateWave(how, greeted)) return
    if (this.live?.phase === 'offer') this.warn(now)
  }

  /**
   * The rider's shield, up or down (the button, or holding W): it stays until they change it. Up, whatever is waiting (or
   * only warned of) goes back at the next tick; a dare already being ridden is theirs to finish or end.
   */
  toggleShield(): void {
    setShield(!shieldStore.getState().on)
    this.publish()
  }

  /** The End dare button: ending a dare early counts as failing it. */
  endDare(now: number): void {
    const l = this.live
    if (!l) return
    if (l.phase === 'offer') return this.finish('declined', now)
    // the tailwind is a gift: ending it early just ends it
    if (l.entry.item === 'gift-tailwind') return this.finish('played', now)
    // in its warning or under way, ending it early counts as failing it (Ray's rule): a shield is how to say not now
    this.finish('fail', now)
  }

  /**
   * Distress or a safety line (or the trainer letting go of a collapsing rider): everything stops, the dare playing and
   * every one waiting, with every stake back, and shields stay up at least five minutes.
   */
  safety(now: number): void {
    this.safetyUntil = Math.max(this.safetyUntil, now + SAFETY_SHIELD_MS)
    if (this.busy()) this.callOffAll(now, 'Dares called off for safety, and shields are up for a while. Stakes back.')
    else this.publish()
  }

  /** The ride is being saved: a dare being ridden fails (quitting mid-dare); one only warned of, an offer and the queue are called off. */
  rideSaving(now: number): void {
    const l = this.live
    if (l && l.phase === 'effort') this.finish(l.entry.item === 'gift-tailwind' ? 'played' : 'fail', now, null)
    this.callOffAll(now, null)
  }

  /** Everything called off, stakes back: the ride thrown away, watching turned off, a safety call. */
  callOffAll(now: number, words: string | null = null): void {
    const l = this.live
    if (l) this.finish(l.phase === 'offer' ? 'declined' : 'void', now, words)
    for (const e of this.line) this.callOff(e)
    this.line = []
    this.overlay(null)
    this.publish()
  }

  /**
   * A watcher blocked, booted or gone from the room: their dares are called off, stakes back. `queuedOnly` (one gone
   * quiet off the roster) calls off only those still waiting.
   */
  callOffFrom(id: string, now: number, queuedOnly = false): void {
    const theirs = this.line.filter((x) => x.from === id)
    this.line = this.line.filter((x) => x.from !== id)
    for (const e of theirs) this.callOff(e)
    const l = this.live
    if (l && l.entry.from === id && !queuedOnly) this.finish(l.phase === 'offer' ? 'declined' : 'void', now, `${this.deps.nameOf(id)} has gone, so their dare is off. Stakes back.`)
    this.publish()
  }

  /** A dare playing or waiting: the shield control stays while there is, whoever is still on the sky. */
  busy(): boolean {
    return this.live !== null || this.line.length > 0
  }

  // Each tick -------------------------------------------------------------------------------------------------------

  tick(now: number): void {
    const ride = rideStore.getState()
    const live = liveStore.getState()
    let session: RideSession | null = null
    let controller: TrainerController | null = null
    try {
      const rt = getRuntime()
      session = rt.rides.session
      controller = rt.controller
    } catch {
      // no runtime (tests)
    }
    if (!ride.active || !session) return
    const athlete = session.options.athlete
    const ftpW = athlete.ftpW
    const plan = ride.plan
    // riding: the session itself (never the once-a-second snapshot), and never once the ride is being saved
    const riding = session.currentState === 'riding' && !ride.saving
    const power = live.power
    const cadence = live.cadence
    // the half minute of power before a dare, for a target where the ride has none: never a dare's own effort
    if (power !== null && riding && this.live?.phase !== 'effort') {
      this.beforeW.push(power)
      if (this.beforeW.length > 120) this.beforeW.shift()
    }
    const ftpTest = session.kind === 'ftp-test'
    const snap = controller?.snapshot ?? null
    const desired = snap?.desired.mode ?? 'idle'
    const guard = snap?.guard ?? 'none'
    // the ERG the controller holds (a manual ERG too), before any dare: over 120 % of FTP is a hard step's shield
    const ergW = snap && snap.desired.mode === 'erg' && controller ? scaledErgTarget(snap.desired.watts, controller.currentSettings) : null
    // Hoggeymon played on the bike sets the trainer itself: shields are up for all of it, as for a hard interval
    const maxEffort = gameOnTheBike() || plan?.segmentKind === 'maxeffort' || !!plan?.effort
    const control = controlOf({
      trainer: live.trainer.connected,
      mode: desired,
      road: !!plan?.followsRoad && !!plan.journey && !plan.journey.scenery,
      power: power !== null || live.power3s !== null,
      cadence: cadence !== null,
    })
    // a real FTP (never the app's stand-in) for what's paced by it, and a trainer that takes Slope for a chase in ERG
    this.ftpOk = athlete.ftpDefault !== true
    this.simOk = controller?.takesSim !== false
    const fit = { control, power: power !== null || live.power3s !== null, cadence: cadence !== null, rickshaw: !hogIsOut(), ftpTest, ftp: this.ftpOk, sim: this.simOk }
    const shielded = shieldStore.getState().on
    const reason = shieldNow({
      ftpTest,
      hr: live.hr,
      maxHr: athlete.maxHr ?? null,
      targetW: plan?.targetW ?? null,
      ergW,
      hrErg: desired === 'hr',
      maxEffort,
      ftpW,
      manual: shielded,
      safetyUntil: this.safetyUntil,
      now,
    })
    const w = watchersHere()
    const open = daresOpen(w.dares)
    // with the rider's shield up, nothing that touches the resistance: the tailwind neither
    const offer = shielded ? [] : offerNow(fit).filter((i) => modeAllows(w.dares, i) !== 'no')
    this.gate(open, reason !== null, w.dareBudgetS, offer)

    // the rider's say-so, asked again every tick: Dares turned Off (or to gifts only) calls off whatever it no longer allows, and so
    // does their shield, tailwinds too
    for (const e of [...this.line]) {
      if (!shielded && modeAllows(w.dares, e.item) !== 'no') continue
      this.line = this.line.filter((x) => x !== e)
      this.callOff(e)
    }

    // the trainer can't be trusted to judge or to take a dare while it ramps (a soft start, even one just asked for) or
    // the spiral guard has let go; a trainer CrankHog doesn't control has neither
    const controlled = control !== null && control !== 'basic'
    const settling = controlled && (guard !== 'none' || !!snap?.wantsSoftStart)
    const spiral = controlled && guard === 'spiral'
    // the step's time left against what's left of a dare: one that would run past it is off before the step changes
    const stepLeftMs = plan?.segmentRemainingS === null || plan?.segmentRemainingS === undefined ? null : plan.segmentRemainingS * 1000
    const l = this.live
    if (l) {
      const zero = (power === null || power === 0) && (cadence === null || cadence === 0)
      this.stoppedSince = zero && l.phase !== 'offer' ? (this.stoppedSince ?? now) : null
      const stopped = this.stoppedSince !== null && now - this.stoppedSince >= STOP_MS
      const gift = l.entry.item === 'gift-tailwind'
      if (modeAllows(w.dares, l.entry.item) === 'no') this.finish(l.phase === 'offer' ? 'declined' : 'void', now, 'Dares are off now, so that one is too. Stakes back.')
      // a stop (or a pause) under a dare's load, or the trainer letting go of a collapsing rider (whatever's playing, an
      // offer too), is a safety call: the queue off and shields up a while, so nothing comes back up to that load
      else if (spiral || (l.phase === 'effort' && !gift && (!riding || stopped))) this.safety(now)
      else if (l.phase !== 'offer' && (!riding || stopped)) this.finish('void', now, 'You stopped, so the dare is off. Stakes back.')
      else if (l.phase !== 'offer' && stepLeftMs !== null && stepLeftMs + 250 < l.endAt - now) this.finish('void', now, 'The step ends before the dare would, so it’s off. Stakes back.')
      else if (l.phase !== 'offer' && !gift && stopsRunning(reason)) this.finish('void', now, 'Shields came up, so the dare is off. Stakes back.')
      // shields raised in a dare's warning are the way out that isn't a fail (the warning says so): off, stakes back. Once
      // it's under way, a shield only holds back what's still to come
      else if (l.phase !== 'effort' && shielded) this.finish(l.phase === 'offer' ? 'declined' : 'void', now, gift ? 'Your shield’s up, so the tailwind is off.' : 'Your shield’s up, so that dare is off. Stakes back.')
      // a new step or a new mode under it: never a dare's load carried onto what the ride does next
      else if (l.phase !== 'offer' && ((plan?.segmentIndex ?? null) !== l.segment || desired !== l.mode)) this.finish('void', now, 'The ride moved on under it, so the dare is off. Stakes back.')
      else {
        // a tailwind never touches the trainer once a shield is up (a hard step, the heart rate): it only shows
        if (gift && reason !== null && !l.showOnly) {
          l.showOnly = true
          this.overlay(null)
        }
        // in ERG, what the trainer is really commanded: the soft start's ramp while it ramps, else the target as overlaid
        const ramp = snap && snap.guard === 'soft-start' && snap.effective.kind === 'erg' ? snap.effective.watts : null
        this.advance(l, now, power, cadence, ramp ?? live.trainer.targetW, settling)
      }
    }
    // the trainer letting go with only a queue waiting raises shields too
    if (!this.live && spiral && this.line.length > 0) this.safety(now)
    // dares that waited too long go back
    for (const e of [...this.line]) {
      if (now - e.heardAt > QUEUE_WAIT_MS) {
        this.line = this.line.filter((x) => x !== e)
        this.callOff(e)
      }
    }
    // the next, when nothing plays and the gap is over, if it still fits; and only into a calm moment: shields down (the
    // tailwind, a gift, comes anyway, but only shows), the trainer steady (no soft start ramping, no spiral guard), the
    // banner free for the warning's whole three seconds, room in the step for all of it, and the budget
    if (!this.live && now - this.lastEnded >= GAP_MS && riding && this.line.length > 0) {
      const next = this.line[0]!
      const gift = next.item === 'gift-tailwind'
      const def = dareDef(next.item)
      const fits = gift || next.item === 'counter-storm' ? control !== null && !ftpTest && (gift || fit.ftp) : isChaseItem(next.item) ? chaseFits(fit) : !!def && dareFits(def, fit)
      // one that can never fit the rider's budget now (it was lowered under it) is called off, never left blocking the line
      if (!fits || forcedS(next.item) > w.dareBudgetS) {
        this.line.shift()
        this.callOff(next)
      } else if (
        control !== null &&
        (gift || reason === null) &&
        !settling &&
        !this.deps.bannerHeld() &&
        // room in the step for all of it (a double's ten seconds to answer counted too)
        fitsStep(next.item, plan?.segmentRemainingS === null || plan?.segmentRemainingS === undefined ? null : plan.segmentRemainingS - (next.double ? DOUBLE_ACCEPT_MS / 1000 : 0)) &&
        fitsBudget(this.started, forcedS(next.item), w.dareBudgetS, now)
      ) {
        this.line.shift()
        const showOnly = gift && (modeAllows(w.dares, next.item) === 'show' || reason !== null)
        this.begin(next, { control, ftpW, planW: plan?.targetW ?? null, segment: plan?.segmentIndex ?? null, mode: desired, showOnly }, now)
      }
    }
    this.publish(reason)
  }

  // Inside ---------------------------------------------------------------------------------------------------------

  private begin(e: LineEntry, at: { control: RideControl; ftpW: number; planW: number | null; segment: number | null; mode: string; showOnly: boolean }, now: number): void {
    const trainerW = liveStore.getState().trainer.targetW
    const before = this.beforeW.length > 0 ? this.beforeW.slice(-120).reduce((a, x) => a + x, 0) / Math.min(120, this.beforeW.length) : null
    const targetW = targetOf(e.item, { ftpW: at.ftpW, targetW: at.control === 'erg' ? (trainerW ?? at.planW) : at.planW, beforeW: before === null ? null : Math.round(before) })
    const ms = playMs(e.item)
    const live: LiveDare = {
      entry: e,
      phase: e.double ? 'offer' : 'warn',
      at: now,
      effortAt: now + effortFrom(e.item),
      endAt: now + ms,
      control: at.control,
      targetW,
      words: at.showOnly ? 'Enjoy the breeze' : targetWords(e.item, targetW),
      state: null,
      bolt: null,
      serverEnd: null,
      segment: at.segment,
      mode: at.mode,
      showOnly: at.showOnly,
      firstWarn: now,
      momentId: e.id,
      held: false,
      restarts: 0,
    }
    this.live = live
    if (e.double) {
      this.deps.addMoment({ id: `double:${e.id}`, kind: 'double', from: e.from, at: now })
      this.deps.signal({ kind: 'dare', id: e.id, item: e.item, from: e.from, double: true, phase: 'offer' })
      this.deps.speak(`${e.from ? this.deps.nameOf(e.from) : 'Someone'} double dares you. Wave to take it.`)
    } else this.warn(now)
  }

  /** The warning begins (the database's clock starts with it): the countdown, the cloud lit, the coach. */
  private warn(now: number): void {
    const l = this.live
    if (!l) return
    if (l.phase === 'offer') this.deps.endMoment(`double:${l.entry.id}`, now)
    // a double taken late, or a step that's shorter by now: room left for all of it, or it's off
    if (!fitsStep(l.entry.item, this.stepLeftS())) return this.finish(l.phase === 'offer' ? 'declined' : 'void', now, 'Not enough of the step left for that one, so it’s off. Stakes back.')
    const e = l.entry
    l.phase = e.item === 'gift-tailwind' ? 'effort' : 'warn'
    l.firstWarn = now
    const chasing = isChaseItem(e.item)
    this.track = chasing ? new ChaseTrack(260) : null
    this.playFrom(l, now)
    this.started.push({ id: e.id, at: now, s: forcedS(e.item) })
    const name = e.from ? this.deps.nameOf(e.from) : 'The crowd'
    if (e.item === 'gift-tailwind') this.deps.note(l.showOnly ? `A tailwind from ${name}.` : `A tailwind from ${name}. Ease off for 30 seconds.`)
    else if (chasing) {
      // the boar's own sound from the hedge (a piglet squeals, the Hogfather has his theme), and the coach's countdown
      if (!this.deps.quiet?.()) this.deps.sound(e.item === 'boar-piglet' ? 'squeal' : e.item === 'boar-father' ? 'theme' : 'snort')
      // handing ERG to Slope: the gear they're in now is the one they'll push, so shift down first
      this.say(`${chaseWarnWords(e.item as ChaseItem, e.boar ?? null, name, e.double)}${l.control === 'erg' && this.simOk ? ` ${SHIFT_DOWN}` : ''}`)
    } else this.deps.speak(warnWords(e.item, name, e.double))
    if (e.item === 'gift-tailwind') this.startEffort(l, now)
    // the database won't have it (it expired, the network, its row still busy when asked again): it can't count, so it
    // stops here
    const off = () => {
      if (this.live?.entry.id === e.id) this.finish('void', Date.now(), null, false)
    }
    const begin = (again: boolean) =>
      hogbucksCloud
        .dareStart(e.id)
        .then((r) => {
          if (r === BUSY) {
            if (again && this.live?.entry.id === e.id) setTimeout(() => void begin(false), RETRY_MS)
            else off()
            return
          }
          // the database's clock started as it answered: its end is the dare's length from now, as near as this device can tell
          if (this.live?.entry.id === e.id) this.live.serverEnd = Date.now() + playMs(e.item)
        })
        .catch(off)
    void begin(true)
  }

  /** The workout step's time left, s, or null with no step. */
  private stepLeftS(): number | null {
    const left = rideStore.getState().plan?.segmentRemainingS
    return left === null || left === undefined ? null : left
  }

  /** The dare's moment and clock from `now`: at the warning, and again when a cue held the banner over it. */
  private playFrom(l: LiveDare, now: number): void {
    const e = l.entry
    l.at = now
    l.effortAt = now + effortFrom(e.item)
    l.endAt = now + playMs(e.item)
    this.ticks.clear()
    if (l.restarts > 0) this.deps.endMoment(l.momentId, now)
    l.momentId = l.restarts > 0 ? `${e.id}#${l.restarts}` : e.id
    // a chase's moment carries its boar and the track its gap is drawn from (a fresh one each time its warning starts)
    const chasing = isChaseItem(e.item)
    if (chasing && l.restarts > 0) this.track = new ChaseTrack(260)
    const boarBits = chasing ? { ...(e.boar ? { boar: e.boar } : {}), ...(e.herd?.length ? { herd: e.herd } : {}), ...(this.track ? { track: this.track } : {}) } : {}
    this.deps.addMoment({ id: l.momentId, kind: momentOfItem(e.item), from: e.from, at: now, ...(e.double ? { double: true } : {}), ...(e.item === 'counter-storm' ? { strikes: STORM_STRIKES, crowd: e.crowd } : {}), ...boarBits })
    this.deps.signal({ kind: 'dare', id: e.id, item: e.item, from: e.from, double: e.double, phase: 'start', ...(e.crowd.length ? { crowd: e.crowd } : {}), ...(chasing && e.boar ? { boar: e.boar } : {}), ...(chasing && e.herd?.length ? { herd: e.herd } : {}) })
    // a warning started over says its 3-2-1 again (a chase's with its boar)
    if (l.restarts > 0 && e.item !== 'gift-tailwind') {
      const who = e.from ? this.deps.nameOf(e.from) : 'The crowd'
      if (chasing) this.say(chaseWarnWords(e.item as ChaseItem, e.boar ?? null, who, e.double))
      else this.deps.speak(warnWords(e.item, who, e.double))
    }
  }

  private startEffort(l: LiveDare, now: number, settling = false): void {
    // the trainer still ramping (or let go) as the effort would start: it can't be ridden fairly, so it's off
    if (settling && l.entry.item !== 'gift-tailwind') return this.finish('void', now, 'The trainer was still settling, so the dare is off. Stakes back.')
    l.phase = 'effort'
    this.ok = { shown: true, raw: true, since: now }
    const def = dareDef(l.entry.item)
    if (isChaseItem(l.entry.item)) {
      this.chase = new ChaseJudge(l.entry.item, this.ftp(), this.weight(), !!l.entry.boar?.of)
      this.leg = -1
      this.beatAt = 0
      this.toldGapAt = 0
      this.toldGap = 30
      this.layLeg(l, now)
      if (!this.deps.quiet?.()) this.deps.sound('go')
      return
    }
    if (l.entry.item !== 'counter-storm') {
      this.judge = new DareJudge(l.entry.item, l.control, l.targetW, def?.effortS ?? 30)
      if (!l.showOnly) this.overlay(overlayOf(l.entry.item, l.control, this.ftp()), Math.max(0, l.endAt - Date.now()) + OVERLAY_GIVE_MS)
    }
    if (l.entry.item !== 'gift-tailwind') this.deps.sound('go')
    if (l.entry.item === 'dare-bolt') this.deps.sound('crack')
    if (l.entry.item === 'dare-paparazzi') this.deps.sound('click')
  }

  /** The judge's state with its on-track colour held at least OK_HOLD_MS, so the banner never blinks near the line. */
  private steady(s: JudgeState | null, now: number): JudgeState | null {
    if (!s) return null
    if (s.ok !== this.ok.raw) this.ok = { ...this.ok, raw: s.ok, since: now }
    if (this.ok.shown !== this.ok.raw && now - this.ok.since >= OK_HOLD_MS) this.ok = { ...this.ok, shown: this.ok.raw }
    return { ...s, ok: this.ok.shown }
  }

  private advance(l: LiveDare, now: number, power: number | null, cadence: number | null, commandedW: number | null, settling = false): void {
    if (l.phase === 'offer') {
      if (now - l.at >= DOUBLE_ACCEPT_MS) this.finish('declined', now, `Nobody took the double dare, so ${l.entry.from ? this.deps.nameOf(l.entry.from) : 'they'} keep their Hogbucks.`)
      return
    }
    if (l.phase === 'warn') {
      // a cue or a safety line took the banner: the warning starts over once it's free, for its whole three seconds
      if (this.deps.bannerHeld()) {
        l.held = true
        if (now - l.firstWarn > WARN_HOLD_MS) this.finish('void', now, 'The banner was busy too long, so the dare is off. Stakes back.')
        return
      }
      if (l.held) {
        l.held = false
        // started over only with room left in the step for all of it
        if (!fitsStep(l.entry.item, this.stepLeftS())) return this.finish('void', now, 'Not enough of the step left for that one, so it’s off. Stakes back.')
        l.restarts++
        this.playFrom(l, now)
        return
      }
      // the countdown's ticks: three, two, one
      for (let k = 0; k < 3; k++)
        if (now - l.at >= k * 1000 && !this.ticks.has(k)) {
          this.ticks.add(k)
          // (the countdown keeps quiet while the coach must be heard; the banner counts down either way)
          if (!this.deps.quiet?.()) this.deps.sound('tick')
        }
      if (now >= l.effortAt) this.startEffort(l, now, settling)
      return
    }
    // in ERG the target to meet is what the trainer is really commanded (as ramped, as it moves)
    const asked = l.control === 'erg' ? commandedW : null
    // the effort
    if (l.entry.item === 'counter-storm') {
      // three bolts, each judged like a bolt over its ten seconds, the trainer changed only while one is ridden
      const holdT = (now - l.at - PHASES.storm[0]![1]) / 1000
      const k = STORM_STRIKES.findIndex((t) => holdT >= t && holdT < t + 10)
      if (k !== l.bolt) {
        if (l.bolt !== null && this.judge) this.bolts[l.bolt] = this.judge.verdict()
        l.bolt = k < 0 ? null : k
        if (k >= 0) {
          this.judge = new DareJudge('counter-storm', l.control, l.targetW, 10)
          this.ok = { shown: true, raw: true, since: now }
          // each bolt's overlay ends with its own ten seconds
          this.overlay(overlayOf('counter-storm', l.control, this.ftp()), Math.max(0, (STORM_STRIKES[k]! + 10 - holdT) * 1000) + OVERLAY_GIVE_MS)
          this.deps.sound('crack')
        } else {
          this.judge = null
          this.overlay(null)
        }
      }
      if (this.judge && l.bolt !== null) {
        const t = holdT - STORM_STRIKES[l.bolt]!
        this.judge.push({ t, power, cadence, targetW: asked })
        l.state = this.steady(this.judge.state(t), now)
      } else l.state = null
      if (now >= l.endAt) this.finish('storm', now)
      return
    }
    if (isChaseItem(l.entry.item) && this.chase) {
      const t = (now - l.effortAt) / 1000
      this.chase.push(t, power, cadence)
      const st = this.chase.state(t)
      l.chase = st
      l.words = chaseWords(st.paceW, st.gapM, l.entry.boar ?? l.entry.herd?.[0] ?? null)
      this.track?.push(now, st.gapM)
      // the room hears the gap about once a second, for watchers' boars; without power shared, only how it's going (the
      // gap against the boar's known pace would give the rider's effort away)
      if (now - this.toldGapAt >= 1_000) {
        this.toldGapAt = now
        if (this.deps.sharesPower?.() !== false) this.deps.signal({ kind: 'chase', id: l.entry.id, gap: st.gapM })
        else this.deps.signal({ kind: 'chase', id: l.entry.id, trend: chaseTrend(this.toldGap, st.gapM) })
        this.toldGap = st.gapM
      }
      // close behind: the heartbeat, once a second (latched with the red eyes, so never a flicker)
      if (st.red && now - this.beatAt >= 1_000 && !this.deps.quiet?.()) {
        this.beatAt = now
        this.deps.sound('heart')
      }
      this.layLeg(l, now)
      if (this.chase.caught !== null) {
        // caught, but on too few readings to say so: called off, never a loss
        const v = this.chase.verdict()
        return this.finish(v ?? 'void', now, v === null ? 'Too few readings to judge the chase by, so it’s off. Stakes back.' : undefined)
      }
      if (now >= l.endAt) {
        const v = this.chase.verdict()
        this.finish(v ?? 'void', now, v === null ? 'Too few readings to judge the chase by, so it’s off. Stakes back.' : undefined)
      }
      return
    }
    const t = (now - l.effortAt) / 1000
    this.judge?.push({ t, power, cadence, targetW: asked })
    l.state = this.steady(this.judge?.state(t) ?? null, now)
    if (l.entry.item === 'dare-mosquito' && Math.floor(t * 2) !== Math.floor((t - 0.25) * 2) && Math.floor(t) % 2 === 0) this.deps.sound('buzz')
    if (now >= l.endAt) {
      if (l.entry.item === 'gift-tailwind') return this.finish('played', now)
      const v = this.judge?.verdict() ?? null
      this.finish(v ?? 'void', now, v === null ? 'Too few readings to judge the dare by, so it’s off. Stakes back.' : undefined)
    }
  }

  /**
   * Ends the dare playing: pass, fail, void (stakes back), declined (a double nobody took), played (the tailwind), or a
   * storm's three bolts. The database hears how it went (a pass a moment after its end, so its clock has it over).
   */
  private finish(how: 'pass' | 'fail' | 'void' | 'declined' | 'played' | 'storm', now: number, words?: string | null, tell = true): void {
    const l = this.live
    if (!l) return
    this.live = null
    this.overlay(null)
    this.lastEnded = now
    this.stoppedSince = null
    const e = l.entry
    const name = e.from ? this.deps.nameOf(e.from) : 'the crowd'
    // ended early (End dare, the ride): said at once, never waiting for an end that hasn't come
    const early = how === 'fail'
    let result: string
    if (e.item === 'counter-storm' && (how === 'storm' || how === 'fail')) {
      // the bolts ridden keep their verdicts; ended early (the rider, or the ride), the bolt under way and any to come
      // are failed. A ridden bolt with no readings to judge it by calls the whole storm off: missing is not zero
      const done = how === 'storm' && l.bolt !== null && this.judge ? this.judge.verdict() : undefined
      if (done !== undefined && l.bolt !== null) this.bolts[l.bolt] = done
      const ridden = how === 'storm' ? 3 : (l.bolt ?? STORM_STRIKES.filter((t) => now - l.at - PHASES.storm[0]![1] >= (t + 10) * 1000).length)
      const bolts = [0, 1, 2].map((i) => (i < ridden ? this.bolts[i] : 'fail'))
      result = bolts.some((b) => b === null || b === undefined) ? 'void' : stormResult(bolts as ('pass' | 'fail')[])
      if (result === 'void') {
        how = 'void'
        words ??= 'A bolt had too few readings to judge, so the storm is off. Stakes back.'
      } else how = 'storm'
    } else result = how === 'played' ? 'pass' : how
    this.judge = null
    this.bolts = []
    const chasing = isChaseItem(e.item)
    const tag = e.boar ?? e.herd?.[0] ?? null
    // the boar's end starts from where it was (its track, kept on the end's moment)
    const lastTrack = this.track
    this.chase = null
    this.track = null
    this.leg = -1
    // a dare called off doesn't count toward the budget, as the database counts it
    if (how === 'void' || how === 'declined') this.started = this.started.filter((x) => x.id !== e.id)
    // the dare's own moment stops where it is, unless it ran its course
    if (how !== 'pass' && how !== 'fail' && how !== 'played' && how !== 'storm') this.deps.endMoment(l.momentId, now)
    else if (now < l.endAt) this.deps.endMoment(l.momentId, now)
    if (l.phase === 'offer') this.deps.endMoment(`double:${e.id}`, now)
    const dare = momentOf(e.item)
    const passed = how === 'pass' || (how === 'storm' && (result.match(/p/g)?.length ?? 0) >= 2)
    if (chasing && (how === 'pass' || how === 'fail')) {
      // the boar's own end: out of steam and flopped over, or the headbutt and a coin taken (ended early, the rider simply
      // let it catch them)
      this.deps.addMoment({ id: `${how === 'pass' ? 'escaped' : 'caught'}:${e.id}`, kind: how === 'pass' ? 'escaped' : 'caught', from: e.from, at: now, ...(e.boar ? { boar: e.boar } : {}), ...(e.herd?.length ? { herd: e.herd } : {}), ...(lastTrack ? { track: lastTrack } : {}) })
      if (!this.deps.quiet?.()) this.deps.sound(how === 'pass' ? 'coins' : 'lost')
    } else if ((how === 'pass' || how === 'fail' || how === 'storm') && dare) {
      this.deps.addMoment({ id: `${passed ? 'pass' : 'fail'}:${e.id}`, kind: passed ? 'pass' : 'fail', from: e.from, at: now, dare })
      this.deps.sound(passed ? 'coins' : 'lost')
    }
    // (the call-off's words only show while the app keeps quiet)
    if (words) this.tell(words)
    if (!tell) return
    const told = (r: { status: string; won: number; capped: boolean }) => {
      const won = r.won
      // the phase as the database settled it: a dare whose sender's account has gone (or a storm that lost a chip-in) is called off
      const phase = r.status === 'passed' || r.status === 'reflected' || r.status === 'played' ? 'pass' : r.status === 'failed' ? 'fail' : r.status === 'declined' ? 'declined' : 'void'
      this.deps.signal({ kind: 'dare', id: e.id, item: e.item, from: e.from, double: e.double, phase, won, ...(chasing && e.boar ? { boar: e.boar } : {}), ...(chasing && e.herd?.length ? { herd: e.herd } : {}) })
      this.deps.ended({ id: e.id, from: e.from, item: e.item, outcome: r.status, won, capped: r.capped, ...(chasing ? { boar: tag } : {}) })
      if (chasing && (how === 'pass' || how === 'fail')) {
        const who = e.item === STAMPEDE_ID ? 'the stampede' : tag ? boarLabel(tag) : 'the boar'
        const seed = e.id.charCodeAt(0) + e.id.charCodeAt(e.id.length - 1)
        if (phase === 'void') this.tell('That one played for nothing, so nobody was paid. Stakes back.')
        else if (won > 0) this.tell(`You escaped ${who}. ${won} Hogbucks${r.capped ? ', as much as you can win from friends today' : ''}. ${chaseCheer(who, seed)}`)
        else if (won < 0) {
          // the collector comes for what a catch cost, after the boar's trot off; the coach's roast says how much
          this.deps.addMoment({ id: `collector:${e.id}`, kind: 'collector', from: e.from, at: Date.now() + 3_000, amount: -won })
          this.tell(`${chaseRoast(who, seed)} ${-won} Hogbucks to ${e.from ? name : 'the crowd'}.`)
        } else if (r.capped) this.tell('That one played for nothing: you’ve won all you can from friends today. Stakes back.')
      } else if (e.item !== 'gift-tailwind' && (how === 'pass' || how === 'fail' || how === 'storm')) {
        if (phase === 'void') this.deps.note('That one played for nothing, so nobody was paid. Stakes back.')
        else if (won > 0) this.deps.note(`${how === 'storm' ? 'You rode out the storm.' : `You beat ${name}’s ${itemName(e.item).toLowerCase()}.`} ${won} Hogbucks${r.capped ? ', as much as you can win from friends today' : ''}.`)
        else if (won < 0) {
          // the collector comes for what a lost dare pays
          this.deps.addMoment({ id: `collector:${e.id}`, kind: 'collector', from: e.from, at: Date.now(), amount: -won, dare: dare ?? 'bolt' })
          this.deps.note(`${how === 'storm' ? 'The storm got you.' : `${name}’s ${itemName(e.item).toLowerCase()} beat you.`} ${-won} Hogbucks to ${how === 'storm' ? 'the crowd' : name}.`)
        } else if (r.capped) this.deps.note('That one played for nothing: you’ve won all you can from friends today. Stakes back.')
      }
      this.refreshPiggy()
    }
    // a pass is said once the database's clock has it over too (its end, from when it heard the start, and a second); a
    // "Too soon" (clocks apart) is said again once, a moment later
    // said once more, a moment later, after "Too soon" (the clocks a little apart) or the database untangling two calls
    // at once (a deadlock or serialization failure): a real result is never lost to either
    // and once more for "busy" (its row held elsewhere: nothing was done); still busy, it's left to the database, which
    // settles it lazily (stakes back) once it's been left too long
    const report = (again: boolean, busyAgain = true) =>
      (chasing ? hogbucksCloud.boarResult(e.id, result as 'pass' | 'fail' | 'void' | 'declined') : hogbucksCloud.dareResult(e.id, result))
        .then((r) => {
          if (r.status !== BUSY) return told(r)
          if (busyAgain) setTimeout(() => void report(again, false), RETRY_MS)
          else this.refreshPiggy()
        })
        .catch((err: unknown) => {
          if (again && SAY_AGAIN.test(String(err instanceof Error ? err.message : err))) setTimeout(() => void report(false, busyAgain), RETRY_MS)
          else this.refreshPiggy()
        })
    // a pass (or a storm, or a tailwind played) is said once the database's end has come, from when it heard the start; a
    // storm ended early once the database's clock has its last ridden bolt over; a fail or a call-off at once
    let at = 0
    if (!early && (how === 'pass' || how === 'storm' || how === 'played')) at = (l.serverEnd ?? now) + REPORT_AFTER_MS
    else if (early && e.item === 'counter-storm' && result.includes('p')) {
      const lastP = result.lastIndexOf('p')
      const serverStart = (l.serverEnd ?? l.endAt) - playMs(e.item)
      at = serverStart + PHASES.storm[0]![1] + (STORM_STRIKES[lastP]! + 10) * 1000 + REPORT_AFTER_MS
    }
    const wait = at > 0 ? Math.max(REPORT_AFTER_MS, at - now) : 0
    if (wait > 0) setTimeout(() => void report(true), wait)
    else void report(true)
  }

  /** A dare that won't play (waited too long, doesn't fit any more, the ride ended): stakes back. */
  private callOff(e: LineEntry, again = true): void {
    void (isChaseItem(e.item) ? hogbucksCloud.boarResult(e.id, 'void') : hogbucksCloud.dareResult(e.id, 'void'))
      .then((r) => {
        // its row held elsewhere: asked once more; still busy, the database gives the stakes back once it's waited too long
        if (r.status === BUSY) {
          if (again) setTimeout(() => this.callOff(e, false), RETRY_MS)
          return
        }
        this.deps.signal({ kind: 'dare', id: e.id, item: e.item, from: e.from, double: e.double, phase: 'void' })
        this.deps.ended({ id: e.id, from: e.from, item: e.item, outcome: 'void', won: 0, capped: false })
        this.refreshPiggy()
      })
      .catch(() => undefined)
  }

  /** Lays an overlay for `forMs` (it ends by itself then, in the controller), or with null takes it off. */
  private overlay(o: OverlayShape | null, forMs = 0): void {
    if (!o && !this.overlaid) return
    this.overlaid = !!o
    try {
      getRuntime().controller.setOverlay(o, forMs)
    } catch {
      // no runtime (tests)
    }
  }

  /**
   * A chase's leg on the trainer: in ERG it's handed to Slope for the leg alone, the overlay ending by itself at the
   * leg's end (and OVERLAY_SPARE_MS), so the Hogfather's two legs are two overlays and none outlives the chase. The
   * controller ramps the grade in and eases back out (OVERLAY_RAMP_MS).
   */
  private layLeg(l: LiveDare, now: number): void {
    if (!isChaseItem(l.entry.item) || l.showOnly) return
    const t = Math.max(0, (now - l.effortAt) / 1000)
    const leg = legAt(l.entry.item, t)
    if (leg === this.leg) return
    this.leg = leg
    const endsAt = l.effortAt + legEndS(l.entry.item, leg) * 1000
    const shape = chaseOverlay(l.entry.item, l.control, leg, !!l.entry.boar?.of)
    if (shape) this.overlay(shape, Math.max(0, endsAt - now) + OVERLAY_SPARE_MS)
    else this.overlay(null)
  }

  /** A line said in the coach's voice, or only shown while the app keeps quiet. */
  private tell(text: string): void {
    if (this.deps.quiet?.() && this.deps.show) this.deps.show(text)
    else this.deps.note(text)
  }

  /** A chase's warning in the coach's voice, unless the app keeps quiet (the banner shows the countdown either way). */
  private say(text: string): void {
    if (!this.deps.quiet?.()) this.deps.speak(text)
  }

  private weight(): number | null {
    try {
      return getRuntime().rides.session?.options.athlete.weightKg ?? null
    } catch {
      return null
    }
  }

  private ftp(): number {
    try {
      return getRuntime().rides.session?.options.athlete.ftpW ?? 200
    } catch {
      return 200
    }
  }

  private refreshPiggy(): void {
    setTimeout(() => {
      void hogbucksCloud
        .me()
        .then((me) => me && hogbucksStore.setState({ me }))
        .catch(() => undefined)
    }, 600)
  }

  /** Tells the database what this app knows, when it changes (and after every room op, `force`). */
  gate(open: boolean, shield: boolean, budget: number, offer: readonly string[], force = false): void {
    const key = JSON.stringify([open, shield, budget, offer])
    if (!force && key === this.gateKey) return
    this.gateKey = key
    this.offer = offer
    this.deps.chain(() => hogbucksCloud.dareGate(open, shield, budget, offer))
  }

  /** A room op happened (opened, re-keyed): the gate goes again for the room as it is now. */
  regate(): void {
    this.gateKey = ''
  }

  private publish(reason?: ShieldReason | null): void {
    const w = watchersHere()
    let r = reason === undefined ? (this.deps.view().shield?.reason ?? null) : reason
    // a safety call raises shields at once, ahead of the next tick (only a test's comes before it)
    if (this.safetyUntil > Date.now() && r !== 'test') r = 'safety'
    if (!r && shieldStore.getState().on) r = 'manual'
    if (r === 'manual' && !shieldStore.getState().on) r = null
    const view: DareView = {
      line: this.line,
      live: this.live ? { ...this.live } : null,
      shield: r ? { reason: r, until: r === 'safety' ? this.safetyUntil : null } : null,
      open: daresOpen(w.dares),
      pool: this.pool,
      herd: this.herdPool,
    }
    // the screen re-draws only for a change (four ticks a second otherwise re-render the banner for nothing)
    const l = view.live
    const viewKey = JSON.stringify([view.line.map((x) => x.id), l && [l.entry.id, l.phase, l.at, l.state?.u, l.state?.ok, l.state?.avgW, l.bolt, l.chase && Math.round(l.chase.gapM), l.chase?.red, l.chase && Math.round(l.chase.u * 100), l.words], view.shield, view.open, view.pool, view.herd])
    if (viewKey !== this.viewKey) {
      this.viewKey = viewKey
      this.deps.setView(view)
    }
    const room: DareRoom = {
      open: view.open && !view.shield && !shieldStore.getState().on,
      // the rider's own shield first: it's what a watcher waits on, and it keeps the tailwind off as well
      shield: shieldStore.getState().on ? 'manual' : (view.shield?.reason ?? null),
      offer: [...this.offer],
      line: [...(this.live ? [this.live.entry] : []), ...this.line].slice(0, 8).map((x) => ({ id: x.id, item: x.item, from: x.from, double: x.double })),
      pool: Math.min(1000, this.pool),
      herd: Math.min(1000, this.herdPool),
      mode: w.dares,
      // the rider's own side of the bar for staked dares (a paid CrankHog ride), as far as this app knows: not known yet,
      // or from a database before `rode`, the database says
      staked: hogbucksStore.getState().me?.rode !== false,
      // said only when it stops something, so an older tray never sees a field it doesn't know for nothing
      ...(this.ftpOk ? {} : { ftp: false }),
      ...(this.simOk ? {} : { sim: false }),
    }
    const key = JSON.stringify(room)
    if (key !== this.roomKey) {
      this.roomKey = key
      this.deps.signal({ kind: 'dares', dares: room })
    }
  }

  /** The room's dare state as it was last sent, for a new watcher's hello. */
  room(): DareRoom | null {
    return this.roomKey ? (JSON.parse(this.roomKey) as DareRoom) : null
  }
}

/** The dare moment a line item's pass or fail names (the storm's bolts are bolts; the tailwind has none). */
function momentOf(item: LineItem): DareMoment | null {
  if (item === 'gift-tailwind') return null
  if (item === 'counter-storm') return 'bolt'
  return dareDef(item)?.moment ?? null
}

/** The rider's dare host's moments get cut short through the sky's list. */
export const cutShort = endMoment

/** WARN_MS, for the banner's countdown. */
export const DARE_WARN_MS = WARN_MS
