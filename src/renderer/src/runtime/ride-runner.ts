// Owns the active RideSession inside the renderer: wiring it to the engine
// tick, the journal (via main), keep-awake, commands and persistence.
import { resetGear, shift } from './shifter'
import { maskLanguage } from '@core/persona'
import { MIN_RIDE_S } from '@core/ride/finalize'
import { FlatRoadLayer } from '@core/ride/flat-road'
import { DEFAULT_FLAT_COURSE, flatCourse, flatCourseForBuild } from '@core/journeys/flat-courses'
import { flatViewCourse, madeUpRouteCourse } from '@core/journeys/view-course'
import { isNative } from '../platform/native'
import { decideFtpUpdate, FTP_SOURCE } from '@core/ride/ftp-update'
import { FuelAlarmQueue, FuelingTimer, fuelingWords } from '@core/ride/fueling'
import { freeRidePlan, type RidePlan } from '@core/ride/plan'
import type { RideRecord } from '@core/ride/recorder'
import { RideSession, type JournalSink } from '@core/ride/session'
import { rideName } from '@core/ride/upload-text'
import { WorkoutPlan } from '@core/ride/workout-plan'
import { RoutePlan } from '@core/ride/route-plan'
import { routeViewCourse } from '@core/journeys/route-view'
import type { RideKind } from '@core/ride/types'
import type { RideExtras } from '@core/community/extras'
import { snapshotDue, type LiveEngine } from '@core/ride/live-engine'
import type { TrainerController } from '@core/control/trainer-controller'
import type { SensorHub } from '@core/sensors/hub'
import type { Clock } from '@core/time/clock'
import type { LiveFrame, RideCommand } from '@shared/live'
import { athleteSnapshot, currentFtp, deleteFtp, recordFtp } from '../db/athlete-repo'
import { bestPowers } from '../db/bests'
import { db } from '../db/db'
import { powerCurve } from '../db/fitness'
import { discardRecovery, pendingRecoveries, recoverRide, saveFinishedRide } from '../db/rides-repo'
import { finishRideJourney, prepareRideJourney, type RideJourney } from '../journeys/ride'
import { getJourney } from '../journeys/repo'
import { endRoadDrop, wantsRoad } from '../journeys/road'
import { dropMoments } from '../moments/store'
import { saveMoments } from '../moments/save'
import { bridge } from '../platform/bridge'
import { dismissFuelAlarm, pushToast, rideStore, showFuelAlarm } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { track } from '../usage/track'
import { bindFriendGhost, releaseFriendGhost } from '../community/ghost'
import { trackRideExtras, type RideExtrasTracker } from './ride-extras'
import { gameRideFinished, gameRideOver, gameRideStarted, gameRideThrown } from '@game/runtime'

/** The note that this browser can't keep the screen on goes up once a page load. */
let screenWakeNoted = false

const journal: JournalSink = {
  begin: async (rideId, meta) => {
    await bridge().invoke('journal.begin', { rideId, meta })
  },
  append: async (rideId, seq, lines) => (await bridge().invoke('journal.append', { rideId, seq, lines })).durableSeq,
  close: async (rideId) => {
    await bridge().invoke('journal.close', { rideId })
  },
}

/** A hidden mission ridden as this ride (core/missions): its laps' names, and whether it was ridden to its end. */
export interface MissionRide {
  id: 'hoarfrost'
  lapLabels: readonly string[]
  complete: () => boolean
}

/** What a mission ride won't take: anything that moves the workout's clock. */
const MISSION_LOCKED: ReadonlySet<RideCommand['type']> = new Set(['skip', 'back', 'extend'])

const newRideId = () => `r${Date.now().toString(36)}${crypto.randomUUID().slice(0, 8)}`

export interface RideRunnerDeps {
  clock: Clock
  hub: SensorHub
  controller: TrainerController
  engine: LiveEngine
  simulated: boolean
  /** True while a spin-down calibration runs: no ride starts then. */
  calibrating?: () => boolean
  /** The newer version a new ride waits for (src/core/updates/required.ts), or null: no ride starts until it's installed. */
  updateRequired?: () => { version: string } | null
  /** Whether the coach sees distress or has a safety line up (CoachRuntime.safetyMoment): the eat and drink alarm waits. */
  safetyMoment?: () => boolean
}

export class RideRunner {
  session: RideSession | null = null
  private journey: RideJourney | null = null
  /** Watches the ride for its extras (journey stretch, bridges, climbs, Sir Loin's race) until it finishes. */
  private extras: RideExtrasTracker | null = null
  private offTick: (() => void) | null = null
  private offSession: (() => void) | null = null
  private lastPublish = 0
  private lastMetrics = 0
  private actualSeen = 0
  private actualRev = -1
  /** Set synchronously in start(), so a double click can't create two sessions across its awaits. */
  private starting = false
  private readonly sessionListeners = new Set<(session: RideSession) => void>()
  /** The mission this ride is, if any. */
  private mission: MissionRide | null = null
  /** The phone remote has shifted this ride (counted once). */
  private remoteShifted = false
  /** The flat course this ride goes round (a Flat ride with Map on Strava on), for Hoggeymon. */
  private flatCourse: string | null = null

  constructor(private readonly deps: RideRunnerDeps) {
    bridge().on('ride.command', (cmd) => this.command(cmd))
    bridge().on('power.suspend', ({ suspended }) => {
      if (suspended) this.session?.pause('system')
    })
  }

  get active(): boolean {
    return !!this.session && this.session.currentState !== 'finished'
  }

  /**
   * Called with every new ride right after it starts, for features that react
   * to rides (the coach, integrations). Subscribe to its events with session.on().
   */
  onSessionStart(listener: (session: RideSession) => void): () => void {
    this.sessionListeners.add(listener)
    return () => this.sessionListeners.delete(listener)
  }

  async start(opts: { plan?: RidePlan; name?: string; kind?: RideKind; mission?: MissionRide } = {}): Promise<void> {
    if (this.active || this.starting) return
    if (this.deps.calibrating?.()) throw new Error('The trainer is calibrating. Finish or cancel the calibration, then start the ride.')
    // the Ride page offers the update in the start button's place; this is for any way in that missed it
    const update = this.deps.updateRequired?.()
    if (update) throw new Error(`Update to CrankHog ${update.version} before you ride. The Ride page has it.`)
    this.starting = true
    try {
      await this.begin(opts)
    } finally {
      this.starting = false
    }
  }

  private async begin(opts: { plan?: RidePlan; name?: string; kind?: RideKind; mission?: MissionRide }): Promise<void> {
    const athlete = await athleteSnapshot()
    const bests = await bestPowers([5, 60, 300, 1200]).catch(() => ({}))
    const rideId = newRideId()
    const name = opts.plan?.name ?? opts.name ?? defaultName()
    // a free ride rides a journey's road in Road (the layer gives the trainer its grade; never on scenery)
    const plan = opts.plan ?? ((opts.kind ?? 'free') === 'free' ? freeRidePlan(name, wantsRoad) : undefined)
    const journey = await prepareRideJourney({ plan: opts.plan, athlete })
    const t = settingsStore.getState().trainer
    // without a journey the watts move the rider along a flat road, round the flat course the rider picked with Map on
    // Strava on, so a Flat ride still gets its map (journeys/flat-courses.ts)
    const roadPrefs = settingsStore.getState().journeys
    const flat = roadPrefs.gps ? flatCourseForBuild(roadPrefs.flatCourse, isNative()) : null
    const layer = journey?.layer ?? new FlatRoadLayer({ riderKg: athlete.weightKg, bikeKg: t.bikeKg, cda: t.cda, crr: t.crr }, flat)
    // every ride starts at the intensity it was written at: last ride's "5 % easier" isn't this one's
    this.deps.controller.updateSettings({ intensityPct: 100 })
    // nor last ride's gear (a shifter's virtual gears start each ride in the bike's own)
    resetGear(this.deps.controller)
    const session = new RideSession(
      { clock: this.deps.clock, hub: this.deps.hub, controller: this.deps.controller, journal, setPaused: (p) => this.deps.engine.setPaused(p) },
      {
        rideId,
        name,
        kind: opts.plan?.kind ?? opts.kind ?? 'free',
        simulated: this.deps.simulated,
        athlete,
        autoPause: t.autoPause,
        plan,
        layer,
        bests,
        // a mission laps by scene, not by step
        ...(opts.mission ? { segmentLaps: false } : {}),
      },
    )
    this.session = session
    this.journey = journey
    this.mission = opts.mission ?? null
    this.remoteShifted = false
    this.flatCourse = !journey && !(plan instanceof RoutePlan) && roadPrefs.gps ? (flatCourseForBuild(roadPrefs.flatCourse, isNative())?.id ?? null) : null
    gameRideStarted()
    // before the store takes the new ride's id, so Sir Loin's race is read as it stood. Only extras:
    // if watching for them fails, the ride goes on without them (like prepareRideJourney)
    this.stopExtras()
    try {
      this.extras = trackRideExtras({ journey, movingS: () => session.movingSeconds })
    } catch (e) {
      console.warn('crankhog: ride extras not tracked', e)
      this.extras = null
    }
    // the map and 3D views show the journey, or a route ride's own road (positions from the route ride itself)
    const journeyCourse = journey?.course ?? (opts.plan instanceof RoutePlan ? routeViewCourse(opts.plan.route) : null)
    // and a ride with neither still has a road in 3D: its demo route's, or its flat course's (view-course.ts)
    const viewCourse = journeyCourse
      ? null
      : opts.plan instanceof RoutePlan
        ? madeUpRouteCourse(opts.plan.route)
        : flat
          ? flatViewCourse(flat)
          : flatViewCourse(flatCourse(DEFAULT_FLAT_COURSE)!, 'Flat road')
    rideStore.setState({ journeyCourse, viewCourse })
    const workout = opts.plan instanceof WorkoutPlan ? opts.plan : null
    this.actualSeen = 0
    this.actualRev = -1
    this.offSession = session.on((e) => {
      // workout cues can swear: bleeped to the rider's language setting
      if (e.type === 'cue') rideStore.setState({ cue: { text: maskLanguage(e.text, settingsStore.getState().coach.profanity), at: Date.now() } })
      if (e.type === 'journal-error') rideStore.setState({ error: `Ride journal: ${e.message}` })
      if (e.type === 'rescue') rideStore.setState({ rescue: { ...e.offer, at: Date.now() } })
      if (e.type === 'plan-finished') rideStore.setState({ planFinished: true })
      if (e.type === 'pr') pushToast({ tone: 'pr', title: `New ${prLabel(e.durationS)} best: ${e.watts} W`, body: e.previous === null ? undefined : `Previous best ${Math.round(e.previous)} W` })
    })
    const fueling = new FuelingTimer(settingsStore.getState().fueling)
    const alarms = new FuelAlarmQueue()
    this.offTick = this.deps.engine.onTick((now) => {
      session.tick(now)
      rideStore.setState({ plan: session.liveTick })
      if (workout) this.trackActual(session, workout)
      // the reminders can be changed mid-ride
      const { fueling: prefs, units } = settingsStore.getState()
      fueling.prefs = prefs
      const due = fueling.due(session.movingSeconds)
      const flash = prefs.enabled && prefs.flash
      const safety = this.deps.safetyMoment?.() ?? false
      const up = rideStore.getState().fuelAlarm
      if (safety && up) {
        // it makes way at once, and comes again when the moment's over
        alarms.putBack(up.reminders)
        dismissFuelAlarm()
      }
      const alarm = alarms.next(flash ? due : null, safety || !!session.liveTick?.effort)
      if (alarm) showFuelAlarm(alarm)
      if (!flash) for (const r of due) pushToast({ tone: 'fuel', ...fuelingWords([r], units === 'imperial') })
      if (snapshotDue(now, this.lastMetrics)) {
        this.lastMetrics = now
        rideStore.setState({ snapshot: session.snapshot(), metrics: session.liveMetrics() })
      }
    })
    session.start()
    for (const l of this.sessionListeners) l(session)
    rideStore.setState({
      active: true,
      rideId,
      kind: session.kind,
      flatCourse: journey || session.kind === 'route' ? null : (flat?.id ?? null),
      snapshot: session.snapshot(),
      error: null,
      lastSaved: null,
      plan: session.liveTick,
      workout: workout ? { plan: workout, rev: workout.revision } : null,
      actual: workout ? new Array<number | null>(Math.ceil(workout.timeline.durationS)).fill(null) : null,
      actualHr: workout ? new Array<number | null>(Math.ceil(workout.timeline.durationS)).fill(null) : null,
      rescue: null,
      planFinished: false,
      ftpTest: null,
      mission: opts.mission?.id ?? null,
    })
    // a friend's ghost armed for the next ride races this one, if its screen shows the race
    bindFriendGhost(rideId, session.kind)
    void bridge()
      .invoke('power.keepAwake', { on: true })
      .then((r) => {
        // a browser that can't keep the screen on (an older iPhone browser): say so once, so the phone doesn't lock mid-ride
        if (r.ok || !__CRANKHOG_WEB__ || screenWakeNoted) return
        screenWakeNoted = true
        pushToast({ tone: 'info', title: 'Your screen may lock', body: 'This browser can’t keep it on, and the trainer can drop if it locks. Set Auto-Lock to Never while you ride.' })
      })
      .catch(() => undefined)
  }

  command(cmd: RideCommand): void {
    if (cmd.type === 'muteCoach') {
      window.dispatchEvent(new CustomEvent('crankhog:mute-coach'))
      return
    }
    // the phone remote's Shift: the same path as a Zwift Click's press, ride or not (it does nothing with no ride)
    if (cmd.type === 'shift') {
      if (this.session && !this.remoteShifted) {
        this.remoteShifted = true
        track('remote.shift')
      }
      return shift(this.deps, cmd.direction)
    }
    // a mission runs on the workout's clock: skipping ahead would reach the ridge (and its kit) without the riding, and
    // going back or stretching a step would leave the footage out of step with it
    if (this.mission && MISSION_LOCKED.has(cmd.type)) return
    if (cmd.type === 'rescue') rideStore.setState({ rescue: null })
    this.session?.command(cmd)
    if (this.session) rideStore.setState({ snapshot: this.session.snapshot(), plan: this.session.liveTick })
  }

  /** Keeps the chart's actual-power and heart-rate traces aligned with the (possibly edited) workout timeline. */
  private trackActual(session: RideSession, plan: WorkoutPlan): void {
    const records = session.records
    if (plan.revision !== this.actualRev) {
      this.actualRev = plan.revision
      this.actualSeen = records.length
      rideStore.setState({
        workout: { plan, rev: plan.revision },
        actual: plan.alignToTimeline(records, (r: RideRecord) => r.power),
        actualHr: plan.alignToTimeline(records, (r: RideRecord) => r.hr),
      })
      return
    }
    if (records.length === this.actualSeen) return
    const state = rideStore.getState()
    const actual = [...(state.actual ?? [])]
    const actualHr = [...(state.actualHr ?? [])]
    for (let i = this.actualSeen; i < records.length; i++) {
      const r = records[i]!
      const k = Math.floor(plan.positionAt(r.t + 0.5))
      if (k >= 0 && k < actual.length) actual[k] = r.power
      if (k >= 0 && k < actualHr.length) actualHr[k] = r.hr
    }
    this.actualSeen = records.length
    rideStore.setState({ actual, actualHr })
  }

  /** Stops, saves (Dexie + FIT + uploads) and resets. */
  async finish(): Promise<void> {
    const session = this.session
    if (!session) return
    rideStore.setState({ saving: true })
    // too short to keep: a friend's ghost that raced it waits for the next ride
    let tooShort = false
    try {
      const { records } = await session.finish()
      const extras = this.stopExtras()
      this.detach()
      if (records.length < MIN_RIDE_S) {
        tooShort = true
        dropMoments()
        await bridge().invoke('journal.remove', { rideId: session.rideId })
        rideStore.setState({ active: false, rideId: null, snapshot: null, metrics: null, saving: false, ...ENDED })
        return
      }
      const plan = session.options.plan
      if (plan instanceof WorkoutPlan && plan.workout.ftpTest) await this.applyFtpTest(session, plan, records)
      const endedAt = records.at(-1)!.ts
      const rj = this.journey ? await finishRideJourney(this.journey, { rideId: session.rideId, endedAt, simulated: session.options.simulated }).catch(() => null) : null
      const saved = await saveFinishedRide({
        rideId: session.rideId,
        name: rideName({ name: plan?.finalName?.() ?? session.options.name, kind: session.kind, ...(rj ? { journeyTitle: rj.title } : {}) }),
        ...(rj ? { descriptionExtra: rj.description } : {}),
        kind: session.kind,
        simulated: session.options.simulated,
        startedAt: records[0]!.ts - 1000,
        athlete: session.options.athlete,
        records,
        workoutId: plan?.workoutId,
        workoutName: plan?.kind === 'workout' || plan?.kind === 'ftp-test' ? plan.name : undefined,
        workoutJson: plan?.workoutJson,
        ...(extras ? { extras } : {}),
        ...(this.mission ? { lapLabels: [...this.mission.lapLabels], mission: { id: this.mission.id, complete: this.mission.complete() } } : {}),
      })
      await recordTestOnRide(session.rideId)
      const { startedAt, movingS, distanceM } = saved.summary
      await gameRideFinished({ rideId: session.rideId, startedAt, endedAt, simulated: session.options.simulated, athlete: session.options.athlete, records, movingS, distanceM, flatCourse: this.flatCourse })
      const moments = await saveMoments(session.rideId, (saved.summary.fit?.fileName ?? saved.summary.name).replace(/\.fit$/i, ''))
      const finishedJourney = rj?.saved.justFinished && rj.saved.journeyId ? await getJourney(rj.saved.journeyId) : null
      rideStore.setState({
        active: false,
        rideId: null,
        snapshot: null,
        metrics: null,
        saving: false,
        lastSaved: { ...saved, moments, ...(rj ? { journey: rj.saved } : {}), ...(finishedJourney ? { finishedJourney } : {}) },
        ...ENDED,
      })
    } catch (e) {
      // the session is over either way: leave the recording screen and offer the journal for recovery now
      this.detach()
      rideStore.setState({
        active: false,
        rideId: null,
        snapshot: null,
        metrics: null,
        saving: false,
        ...ENDED,
        error: `Could not save the ride: ${e instanceof Error ? e.message : String(e)}. It is safe in the journal and is offered for recovery.`,
      })
      void this.loadRecoveries()
    } finally {
      gameRideOver()
      this.session = null
      this.journey = null
      this.mission = null
      releaseFriendGhost(session.rideId, { keep: tooShort })
      void bridge().invoke('power.keepAwake', { on: false })
    }
  }

  /** Throws the ride away (the user confirmed). */
  async discard(): Promise<void> {
    gameRideThrown()
    const session = this.session
    if (!session) return
    await session.finish()
    this.detach()
    dropMoments()
    await bridge().invoke('journal.remove', { rideId: session.rideId })
    gameRideOver()
    this.session = null
    this.journey = null
    this.mission = null
    releaseFriendGhost(session.rideId)
    rideStore.setState({ active: false, rideId: null, snapshot: null, metrics: null, ...ENDED })
    void bridge().invoke('power.keepAwake', { on: false })
  }

  /** Works out FTP from a finished test and saves it when that's safe (see decideFtpUpdate). */
  private async applyFtpTest(session: RideSession, plan: WorkoutPlan, records: RideRecord[]): Promise<void> {
    const result = plan.ftpResult(records)
    if (!result) return
    const [current, curve] = await Promise.all([currentFtp(), powerCurve().catch(() => null)])
    // Only a proper critical-power fit is trusted as a sanity check.
    const eftpW = curve?.eftp.method === 'cp' ? curve.eftp.ftpW : null
    const decision = decideFtpUpdate({ result, currentFtpW: current?.ftpW ?? null, simulated: session.options.simulated, eftpW })
    let savedEntryId: number | null = null
    if (decision.action === 'auto') savedEntryId = await saveTestFtp(session, plan, decision.newFtpW, result.basisW)
    rideStore.setState({
      ftpTest: {
        rideId: session.rideId,
        testName: plan.name,
        protocol: plan.workout.ftpTest!.protocol,
        simulated: session.options.simulated,
        result,
        decision,
        previousFtpW: current?.ftpW ?? null,
        savedEntryId,
      },
    })
  }

  /** The rider accepted a result that needed confirming. */
  async acceptFtpTest(): Promise<void> {
    const t = rideStore.getState().ftpTest
    if (!t || t.savedEntryId !== null || t.decision.action === 'none') return
    const id = await recordFtp({ date: Date.now(), ftpW: t.decision.newFtpW, source: FTP_SOURCE[t.protocol], rideId: t.rideId, basisW: Math.round(t.result.basisW) })
    rideStore.setState({ ftpTest: { ...t, savedEntryId: id } })
    await recordTestOnRide(t.rideId)
  }

  /** Undo an auto-saved (or accepted) test result. */
  async undoFtpTest(): Promise<void> {
    const t = rideStore.getState().ftpTest
    if (!t || t.savedEntryId === null) return
    await deleteFtp(t.savedEntryId)
    rideStore.setState({ ftpTest: { ...t, savedEntryId: null } })
    await recordTestOnRide(t.rideId)
  }

  /** Called ~4 Hz from the engine frame to feed the mini-HUD and phone. */
  publish(frame: LiveFrame): void {
    const now = frame.t
    if (now - this.lastPublish < 240) return
    this.lastPublish = now
    bridge().send('live.publish', { frame, ride: this.session && this.session.currentState !== 'finished' ? this.session.snapshot() : null })
  }

  async loadRecoveries(): Promise<void> {
    rideStore.setState({ recoveries: await pendingRecoveries() })
  }

  async recover(rideId: string): Promise<void> {
    const saved = await recoverRide(rideId)
    rideStore.setState((s) => ({ recoveries: s.recoveries.filter((r) => r.rideId !== rideId), lastSaved: saved ?? s.lastSaved }))
  }

  async discardRecovery(rideId: string): Promise<void> {
    await discardRecovery(rideId)
    rideStore.setState((s) => ({ recoveries: s.recoveries.filter((r) => r.rideId !== rideId) }))
  }

  /** What the ride saw beyond its records, read as it ends (and before the store moves on). Never stops a save. */
  private stopExtras(): RideExtras | undefined {
    const tracker = this.extras
    this.extras = null
    try {
      return tracker?.stop()
    } catch (e) {
      console.warn('crankhog: ride extras lost', e)
      return undefined
    }
  }

  private detach(): void {
    this.offTick?.()
    this.offSession?.()
    this.offTick = this.offSession = null
    this.stopExtras()
    // ↑/↓ out of Road was for that ride: the next free ride on a journey starts as the rider last picked
    endRoadDrop()
  }
}

function prLabel(s: number): string {
  return s < 60 ? `${s}-second` : `${Math.round(s / 60)}-minute`
}

/** Keeps the ride's own record of its FTP test (result and whether it was applied) in step. */
async function recordTestOnRide(rideId: string): Promise<void> {
  const t = rideStore.getState().ftpTest
  if (!t || t.rideId !== rideId) return
  await db().rides.update(rideId, {
    ftpTest: {
      protocol: t.protocol,
      ftpW: t.decision.newFtpW,
      basisW: Math.round(t.result.basisW),
      valid: t.result.valid,
      problems: t.result.problems,
      applied: t.savedEntryId !== null,
    },
  })
}

const ENDED = { plan: null, workout: null, actual: null, actualHr: null, rescue: null, fuelAlarm: null, planFinished: false, journeyCourse: null, viewCourse: null, kind: null, flatCourse: null, mission: null } as const

async function saveTestFtp(session: RideSession, plan: WorkoutPlan, ftpW: number, basisW: number): Promise<number> {
  return recordFtp({
    date: Date.now(),
    ftpW,
    source: FTP_SOURCE[plan.workout.ftpTest!.protocol],
    rideId: session.rideId,
    basisW: Math.round(basisW),
    weightKg: session.options.athlete.weightKg,
  })
}

function defaultName(): string {
  const h = new Date().getHours()
  const part = h < 5 ? 'Night' : h < 11 ? 'Morning' : h < 14 ? 'Lunch' : h < 18 ? 'Afternoon' : 'Evening'
  return `${part} ride`
}
