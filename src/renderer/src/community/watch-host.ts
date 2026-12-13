// Friends watching this rider ride, live (core/community/watch.ts): for the
// life of the page. As a ride starts (with watching on, the terms agreed and
// rides shared) it opens the ride's room with a new key; while anyone is in
// it, it sends the ride every TICK_MS, and a hello as each new watcher comes;
// cheers and emotes go up on the sky (watch-sky.ts) for the ride views to
// draw. The rider can high five or boot a watcher, close the door to anyone
// new, and block one (which gives the room a new key, leaving them behind).
// Simulated rides never open a room, but in a dev build.
import { createStore, useStore } from 'zustand'
import type { AvatarCard } from '@core/avatar/card'
import { shownGrade } from '@core/journeys/shown-grade'
import { seedFromId } from '@core/pixel-road'
import { agreedToTerms } from '@core/community/safety'
import { isShippedCourse, sharedHello, sharedTick, TICK_MS, WatchRoster, watchShare, type RiderSignal, type WatchHeard, type WatchHello, type WatchShare, type WatchTick } from '@core/community/watch'
import type { Timeline } from '@core/workout/compile'
import { cloudStore } from '../cloud/runtime'
import { liveStore } from '../stores/live'
import { rideStore, riderSpeedKmh } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { community } from './client'
import { communityStore } from './runtime'
import { EMPTY_SKY, sameWatchers, tidySky, withCheer, withoutWatcher, type SkyState } from './watch-sky'
import { onWatchHeard, watchOp } from './watch-link'

export interface WatchHostState extends SkyState {
  /** The ride's room is up: friends can find it. */
  live: boolean
  /** Open to friends, or closed to anyone new for the rest of this ride (the corner button). */
  open: boolean
}

export const watchHostStore = createStore<WatchHostState>(() => ({ ...EMPTY_SKY, live: false, open: true }))
export const useWatchHost = <T>(selector: (s: WatchHostState) => T): T => useStore(watchHostStore, selector)

/** What friends watching may have: the watch switches, and what the rider's rides share (heart rate, FTP). */
const prefs = (): WatchShare => {
  const c = settingsStore.getState().community
  return watchShare(c.watch, { heartRate: c.share.heartRate, ftpWeight: c.share.ftpWeight })
}

/** Whether this ride may have a room: signed in, watching on, rides shared, the terms agreed. */
function allowed(simulated: boolean): boolean {
  const c = settingsStore.getState().community
  if (simulated && !import.meta.env.DEV) return false
  return cloudStore.getState().status.signedIn && c.watch.on && c.shareRides && !c.sharingPaused && agreedToTerms(c)
}

/** The workout's power steps for a watcher's chart: [seconds, share of FTP]; ERG-off steps as 0. */
export function compactPlan(tl: Timeline, ftpW: number): [number, number][] {
  const share = (t: NonNullable<Timeline['steps'][number]['to']>) => (t.unit === 'ftp' ? t.value : ftpW > 0 ? t.value / ftpW : 0)
  return tl.steps.slice(0, 400).map((s) => [Math.round(s.durationS), s.ergOff || !s.from || !s.to ? 0 : Math.min(5, (share(s.from) + share(s.to)) / 2)])
}

/** The ride as it is now, before the rider's settings leave anything out; null between rides. */
function tickNow(): WatchTick | null {
  const r = rideStore.getState()
  const live = liveStore.getState()
  if (!r.active || !r.snapshot) return null
  const plan = r.plan
  const journey = plan?.journey ?? null
  const kmh = riderSpeedKmh(plan, live.speedKmh)
  const tl = r.workout?.plan.timeline ?? null
  const grade = journey ? shownGrade(journey, live.trainer.rawGradePct).gradePct : (plan?.grade ?? live.trainer.rawGradePct)
  const state = r.snapshot.state === 'riding' ? 'riding' : r.snapshot.state === 'paused' ? 'paused' : 'waiting'
  const round = (v: number | null | undefined, max: number) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.max(0, Math.min(max, Math.round(v))))
  return {
    m: Math.max(0, r.snapshot.distanceM),
    v: kmh === null ? null : Math.max(0, Math.min(40, kmh / 3.6)),
    s: r.snapshot.movingS,
    e: r.snapshot.elapsedS,
    state,
    p: round(live.power3s ?? live.power, 3000),
    c: round(live.cadence, 250),
    h: round(live.hr, 250),
    g: grade === null || grade === undefined ? null : Math.max(-40, Math.min(40, grade)),
    step:
      tl && plan?.segmentIndex !== null && plan?.segmentIndex !== undefined
        ? { i: Math.min(999, plan.segmentIndex), n: Math.max(1, Math.min(999, tl.steps.length)), label: (plan.segmentLabel ?? '').slice(0, 60), left: Math.max(0, plan.segmentRemainingS ?? 0), w: round(plan.targetW, 3000) }
        : null,
    prog: tl && plan?.positionS !== null && plan?.positionS !== undefined && tl.durationS > 0 ? Math.max(0, Math.min(1, plan.positionS / tl.durationS)) : null,
    rest: plan?.remainingS === null || plan?.remainingS === undefined ? null : Math.max(0, plan.remainingS),
    // a shipped journey's place, never a route's (the rider's own, ridden as a journey, can start at their door)
    pos: journey && isShippedCourse(journey.courseId) ? { m: Math.max(0, journey.positionM), rev: journey.reversed } : null,
  }
}

/** What a new watcher needs, as the rider's settings allow. */
function helloNow(watchers: string[]): WatchHello | null {
  const r = rideStore.getState()
  if (!r.active || !r.rideId || !r.snapshot) return null
  const tl = r.workout?.plan.timeline ?? null
  const ftpW = r.workout?.plan.ftpW ?? null
  const journey = r.plan?.journey ?? null
  const hello: WatchHello = {
    v: 1,
    seed: seedFromId(r.rideId),
    name: r.snapshot.name ?? r.workout?.plan.name ?? r.journeyCourse?.name ?? 'Ride',
    startedAt: Date.now() - r.snapshot.elapsedS * 1000,
    cheers: true,
    share: { power: true, heartRate: true, workout: true, place: true, ftp: true },
    plan: tl && ftpW ? compactPlan(tl, ftpW) : null,
    course: journey && isShippedCourse(journey.courseId) ? { id: journey.courseId, lengthM: journey.lengthM } : null,
    ftpW: ftpW ? Math.round(ftpW) : null,
    watchers: watchers.slice(0, 50),
  }
  return sharedHello(hello, prefs())
}

const roster = new WatchRoster()
const avatars = new Map<string, AvatarCard | null>()

function send(signal: RiderSignal): void {
  void watchOp({ op: 'signal', signal }).catch(() => undefined)
}

/** The sky's watchers, from who's here now, with their names and avatars. */
function showWatchers(now: number): void {
  const friends = communityStore.getState().friends
  const ids = roster.present(now)
  const watchers = ids.map((id) => ({ id, name: friends.find((f) => f.userId === id)?.name ?? 'A friend', avatar: avatars.get(id) ?? null }))
  const sky = watchHostStore.getState()
  if (sameWatchers(watchers, sky.watchers)) return
  // anyone gone takes their last cheer with them
  const gone = sky.watchers.filter((w) => !ids.includes(w.id))
  watchHostStore.setState({ ...gone.reduce<SkyState>((acc, w) => withoutWatcher(acc, w.id), sky), watchers })
}

function heard(h: WatchHeard): void {
  if (h.role !== 'rider') return
  const now = Date.now()
  if ('status' in h) {
    if (h.status === 'joined') watchHostStore.setState({ live: true })
    if (h.status === 'dropped') watchHostStore.setState({ live: false })
    return
  }
  const s = h.signal
  if (s.kind === 'here') {
    const change = roster.here(s.from, s.on, now)
    // someone new, or back from a page that closed without saying goodbye (the database says it's their first "here"
    // since joining): they need the hello
    if (change === 'joined' || (s.on && s.first && roster.present(now).includes(s.from))) {
      const hello = helloNow(roster.present(now))
      if (hello) send({ kind: 'hello', hello })
    }
    if (change === 'joined') {
      if (!avatars.has(s.from))
        void community
          .riderAvatar(s.from)
          .then((a) => {
            avatars.set(s.from, a)
            showWatchers(Date.now())
          })
          .catch(() => avatars.set(s.from, null))
    }
    if (change) showWatchers(now)
  } else if (s.kind === 'cheer') {
    // only from someone on the sky, and only while the rider wants them
    if (!prefs().cheers || !roster.present(now).includes(s.from)) return
    watchHostStore.setState(withCheer(watchHostStore.getState(), s, now))
  }
}

/** How often a ride's app says its door again (watch_set): another device's launch may have closed it during a long pause. */
const DOOR_EVERY_MS = 5 * 60_000

let opening: Promise<unknown> = Promise.resolve()

/** Opens (or with `fresh`, re-keys) the ride's room, or with `open` null shuts it. One at a time, in order. */
function room(open: boolean | null, fresh: boolean): void {
  opening = opening.then(() => watchOp({ op: 'room', open, fresh })).catch(() => watchHostStore.setState({ live: false }))
}

function leave(): void {
  roster.clear()
  watchHostStore.setState({ ...EMPTY_SKY, live: false, open: true })
  opening = opening.then(() => watchOp({ op: 'leaveRoom' })).catch(() => undefined)
}

export function startWatchHost(opts: { simulated: boolean }): void {
  onWatchHeard(heard)
  let on = false
  const check = () => {
    const want = rideStore.getState().active && allowed(opts.simulated)
    if (want === on) return
    on = want
    if (want) {
      // a new ride, a new key: nobody's in it yet
      roster.clear()
      watchHostStore.setState({ ...EMPTY_SKY, live: false, open: true })
      room(true, true)
    } else {
      leave()
      // watching turned off altogether takes the room away; a ride ending only closes its door (leaveRoom)
      if (rideStore.getState().active) room(null, false)
    }
  }
  rideStore.subscribe((s, prev) => {
    if (s.active !== prev.active) check()
    // pedalling again after a long pause: the door as this ride has it, in case another device's launch closed it
    // while "Riding now" had lapsed
    else if (on && s.snapshot?.state === 'riding' && prev.snapshot?.state === 'paused') room(watchHostStore.getState().open, false)
  })
  // and now and then while the ride goes on, for the same reason
  setInterval(() => {
    if (on && watchHostStore.getState().live) room(watchHostStore.getState().open, false)
  }, DOOR_EVERY_MS)
  settingsStore.subscribe((s, prev) => {
    if (s.community !== prev.community) {
      check()
      // the rider changed what friends see mid-ride: whoever's watching gets the new picture
      if (on && s.community.watch !== prev.community.watch) {
        const hello = helloNow(roster.present(Date.now()))
        if (hello) send({ kind: 'hello', hello })
      }
    }
  })
  // a room an app never got to close (quit mid-ride, a crash, a Mac asleep on the trainer) shuts at the first sign-in
  // after launch, unless a ride has started since; with watching off, it goes
  let launched = false
  const tidyUp = () => {
    if (launched || !cloudStore.getState().status.signedIn) return
    launched = true
    if (!rideStore.getState().active) void watchOp({ op: 'reset', off: !allowed(opts.simulated) }).catch(() => undefined)
  }
  cloudStore.subscribe((s, prev) => {
    if (s.status.signedIn !== prev.status.signedIn) check()
    tidyUp()
  })
  tidyUp()
  // someone on the sky no longer a friend (blocked from the feed, Settings or another device, or unfriended): Realtime
  // only asks at joining, so the room gets a new key and leaves them behind
  communityStore.subscribe((s, prev) => {
    if (!on || !s.loaded || s.friends === prev.friends) return
    const friends = new Set(s.friends.filter((f) => f.direction === 'friend').map((f) => f.userId))
    // anyone the key may let in, not only those on the sky: one gone quiet can still be listening
    const gone = roster.admittedIds().filter((id) => !friends.has(id))
    if (gone.length > 0) leaveBehind(gone)
  })
  setInterval(() => {
    const now = Date.now()
    if (!on) return
    showWatchers(now)
    const sky = watchHostStore.getState()
    const tidied = tidySky(sky, now)
    if (tidied !== sky) watchHostStore.setState(tidied)
    if (!sky.live || roster.present(now).length === 0) return
    const t = tickNow()
    if (t) send({ kind: 'tick', tick: sharedTick(t, prefs()) })
  }, TICK_MS)
}

/** A high five for one watcher: they see it on their screen. */
export function highFive(id: string): void {
  send({ kind: 'high-five', to: id })
  watchHostStore.setState({ highFive: { to: id, at: Date.now() } })
}

/** Boots a watcher off their cloud; they can come back. */
export function boot(id: string): void {
  roster.boot(id)
  send({ kind: 'boot', to: id })
  showWatchers(Date.now())
}

/** Opens the door to friends, or closes it to anyone new for the rest of this ride. */
export function setDoor(open: boolean): void {
  watchHostStore.setState({ open })
  room(open, false)
  send({ kind: 'door', open })
}

/** After blocking a watcher: the room gets a new key, so they're left behind, and they're off the sky at once. */
export function afterBlock(id: string): void {
  leaveBehind([id])
}

/**
 * Takes watchers off the sky at once and gives the room a new key: once, however many, for anyone the key as it is may
 * let in (heard from since it last changed, quiet or not), and not again for the same block (a block from a cloud is
 * heard twice, as the friends list refreshes and as the dialog closes; the first new key already left them behind).
 */
function leaveBehind(ids: readonly string[]): void {
  const now = Date.now()
  if (!roster.leaveBehind(ids, now)) return
  showWatchers(now)
  room(watchHostStore.getState().open, true)
}
