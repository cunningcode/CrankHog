// Watching a friend ride (core/community/watch.ts), from the Watch page: joins
// their room, says "here" every HERE_MS so their screen keeps this rider's
// cloud, and keeps the ride as it comes (the hello once, a tick every two
// seconds) with the sky over it. Cheers and emotes go through the database,
// which passes them back to everyone in the room, this rider too. A boot, a
// closed door, a new key (someone blocked) or the ride ending each say so.
//
// Hogbucks (December 2026): the tray sends gifts and pranks through the
// database (hogbucks_send), which passes them back into the room's stands for
// everyone, so this rider sees theirs (and anyone else's) land on the rider's
// road; the rider's wave comes in from the room, and each greeted cloud gets
// its tick. Your cloud (core/hogbucks/sky.ts): each "here" says what this
// rider has on and owns (hogbucks/sky.ts), and the database passes on only
// what they own; everyone's sits in theirs and arrives by their entrance, this
// rider's own too, as they come in.
import { createStore, useStore } from 'zustand'
import { cardLook, type AvatarCard } from '@core/avatar/card'
import { petRides } from '@core/wardrobe'
import type { BoarResult, DareResult } from '@cloud/hogbucks'
import { gameCheered } from '@game/runtime'
import { CHEER_GAP_MS, cheerProblem, HERE_MS, WatchRoster, type DareRoom, type Emote, type WatchHeard, type WatchHello, type WatchTick } from '@core/community/watch'
import { dareDef, isLineItem, momentOfItem } from '@core/hogbucks/dares'
import { ChaseTrack, isChaseItem, trendGap, type BoarTag } from '@core/hogbucks/boars'
import { endMoment, MOMENT_OF, STORM_STRIKES, type DareMoment, type Moment } from '@core/hogbucks/moments'
import { HYPE_ITEM } from '@core/hogbucks/hype'
import { MUSTACHE_MS, SEND_GAP_MS, trayItem } from '@core/hogbucks/tray'
import { entranceOf, rideOf } from '@core/hogbucks/sky'
import { skyName } from '@core/community/watch-rides'
import { hasBlockedWords } from '@core/community/filter'
import { onSkyHere, skyHere } from '../hogbucks/sky'
import { hogbucksCloud } from '../hogbucks/client'
import { hogbucksStore } from '../hogbucks/store'
import { isNative } from '../platform/native'
import { community } from './client'
import { communityStore } from './runtime'
import { EMPTY_SKY, sameWatchers, tidySky, withCheer, withMoment, withoutWatcher, type SkyState } from './watch-sky'
import { onWatchHeard, watchOp } from './watch-link'

export type WatchStatus =
  /** Not watching anyone. */
  | 'idle'
  | 'joining'
  | 'watching'
  /** The rider closed the door to anyone new. */
  | 'closed'
  /** They aren't riding with watching on (or aren't friends any more). */
  | 'off'
  /** The rider booted this rider off their cloud; they can come back. */
  | 'booted'
  /** The ride ended. */
  | 'ended'
  /** Lost the room for a moment (the network): joining again. */
  | 'dropped'
  | 'error'

export interface WatchViewState extends SkyState {
  rider: string | null
  status: WatchStatus
  error: string | null
  hello: WatchHello | null
  tick: WatchTick | null
  /** When the tick came, by this device's clock, ms. */
  tickAt: number
  /** The rider's avatar, once read. */
  riderAvatar: AvatarCard | null
  /** When the rider last high-fived this rider. */
  highFived: number | null
  /** The rider's door: open to friends, or closed to anyone new. */
  open: boolean
  /** A mustache drawn on the rider (a Hogbucks prank) until this, ms, as their avatar card or a send in the room says. */
  mustacheUntil: number | null
  /** When anyone last sent the rider a compliment, ms, and the coach swaps heard this ride: the tray's first check. */
  complimentAt: number | null
  swaps: number
  /** The rider's dares as their app last said (core/community/watch.ts DareRoom), or null from an app without them. */
  dares: DareRoom | null
  /** When this rider last dared this rider, ms (two minutes between, as the database holds it); when they joined the room. */
  daredAt: number
  joinedAt: number
  /** What's gone on the rider's hype train this ride, as the room has heard it. */
  hype: number
  /**
   * The rider's pet's treats as the room last said (a treat tossed to it, core/wardrobe/pet-growth.ts), over their avatar
   * card's: which pet, and its count. Null until one's heard.
   */
  riderPet: { pet: string; fed: number } | null
}

const IDLE: WatchViewState = { ...EMPTY_SKY, rider: null, status: 'idle', error: null, hello: null, tick: null, tickAt: 0, riderAvatar: null, highFived: null, open: true, mustacheUntil: null, complimentAt: null, swaps: 0, dares: null, daredAt: 0, joinedAt: 0, hype: 0, riderPet: null }

export const watchViewStore = createStore<WatchViewState>(() => ({ ...IDLE }))
export const useWatchView = <T>(selector: (s: WatchViewState) => T): T => useStore(watchViewStore, selector)

const me = (): string | null => communityStore.getState().profile?.userId ?? null

let roster = new WatchRoster()
/** When this rider last sent something from the tray (the database refuses two inside SEND_GAP_MS). */
let lastSend = 0
let beat: ReturnType<typeof setInterval> | null = null
let tidy: ReturnType<typeof setInterval> | null = null
let stopHeard: (() => void) | null = null
let rejoin: ReturnType<typeof setTimeout> | null = null
let lastCheer = 0
/** When this rider last said "here", and when they got into the room. */
let lastBeat = 0
let joinedAt = 0
/** No ride from the room for this long and it's gone quiet (the rider's app closed or crashed)... */
const QUIET_BEAT_MS = 2 * 60_000
/** ...so "here" goes only this often, and the dead room's door can shut (watch_reset waits two minutes after the last). */
const SLOW_BEAT_MS = 5 * 60_000
const avatars = new Map<string, AvatarCard | null>()
/** What everyone else here rides (shop ids), as the database stamped their "here": only what they own. */
const skies = new Map<string, { ride: string | null; entrance: string | null }>()
let stopSky: (() => void) | null = null
/** Riders this one has blocked: never on their sky, whoever's ride it is (a block reaches a friend you share). */
let blocked = new Set<string>()

/** The sky's watchers: this rider first while they're in, then everyone else here, with names where they're friends. */
function showWatchers(): void {
  const s = watchViewStore.getState()
  const self = me()
  const friends = communityStore.getState().friends
  const others = roster.present(Date.now()).filter((id) => id !== self && !blocked.has(id))
  const ids = s.status === 'watching' && self ? [self, ...others] : others
  const mine = skyHere()
  const watchers = ids.map((id) => {
    const friend = id === self ? (communityStore.getState().profile?.displayName ?? null) : (friends.find((f) => f.userId === id)?.name ?? null)
    // this rider's own as they have it on (what the room's told), everyone else's as the database passed it on
    const sky = id === self ? mine : skies.get(id)
    return { id, name: id === self ? 'You' : (friend ?? 'Someone'), avatar: avatars.get(id) ?? null, ride: rideOf(sky?.ride, isNative()), entrance: entranceOf(sky?.entrance), sign: skyName(friend, hasBlockedWords) }
  })
  // set only when someone came, went or changed: the page doesn't redraw every second for nothing
  if (!sameWatchers(watchers, s.watchers)) {
    const gone = s.watchers.filter((w) => !ids.includes(w.id))
    watchViewStore.setState({ ...gone.reduce<SkyState>((acc, w) => withoutWatcher(acc, w.id), s), watchers })
  }
  for (const id of ids)
    if (!avatars.has(id)) {
      avatars.set(id, null)
      void community
        .riderAvatar(id)
        .then((a) => {
          avatars.set(id, a)
          showWatchers()
        })
        .catch(() => undefined)
    }
}

function set(patch: Partial<WatchViewState>): void {
  watchViewStore.setState(patch)
}

/** "Here", every HERE_MS while the ride comes in; once it's gone quiet, only every SLOW_BEAT_MS. */
function beatOnce(): void {
  const now = Date.now()
  const heardAt = Math.max(watchViewStore.getState().tickAt, joinedAt)
  if (now - heardAt > QUIET_BEAT_MS && now - lastBeat < SLOW_BEAT_MS) return
  lastBeat = now
  // with what they watch from and arrive by: the database passes it on only if it's theirs
  const sky = skyHere()
  void watchOp({ op: 'here', on: true, ride: sky.ride, entrance: sky.entrance }).catch(() => undefined)
}

/** Someone's cloud coming onto this sky now: it floats in, or comes by their entrance. */
function arrive(id: string, now: number): void {
  const s = watchViewStore.getState()
  set({ ...withMoment(s, { id: `arrive:${id}:${now}`, kind: 'arrive', from: id, at: now }, now), arrived: { ...s.arrived, [id]: now } })
}

function stopBeat(): void {
  if (beat) clearInterval(beat)
  beat = null
}

async function join(rider: string): Promise<void> {
  if (rejoin) clearTimeout(rejoin)
  rejoin = null
  try {
    const r = await watchOp({ op: 'join', rider })
    if (watchViewStore.getState().rider !== rider) return
    if (r.refused) {
      stopBeat()
      set({ status: r.refused })
    }
  } catch (e) {
    if (watchViewStore.getState().rider === rider) set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
  }
}

function heard(h: WatchHeard): void {
  const s = watchViewStore.getState()
  if (h.role !== 'watcher' || !s.rider) return
  if ('status' in h) {
    if (h.status === 'joined') {
      // this rider's own cloud arrives as they first come in (not again after a dropped link)
      const mine = me()
      if (s.status === 'joining' && mine && s.arrived[mine] === undefined) arrive(mine, Date.now())
      joinedAt = Date.now()
      // the first join of this rider's room starts the dare grace; a rejoin after the network keeps it
      set({ status: 'watching', error: null, ...(watchViewStore.getState().joinedAt === 0 ? { joinedAt } : {}) })
      lastBeat = 0
      beatOnce()
      stopBeat()
      beat = setInterval(beatOnce, HERE_MS)
      showWatchers()
    } else if (h.status === 'dropped' && (s.status === 'watching' || s.status === 'joining')) {
      // the network, or the room given a new key: join again in a moment (the database says if we may)
      set({ status: 'dropped' })
      const rider = s.rider
      rejoin = setTimeout(() => void join(rider), 4_000)
    } else if (h.status === 'closed' || h.status === 'off') {
      stopBeat()
      set({ status: h.status })
    }
    return
  }
  const sig = h.signal
  const self = me()
  const now = Date.now()
  switch (sig.kind) {
    case 'tick':
      set({ tick: sig.tick, tickAt: Date.now() })
      break
    case 'hello':
      for (const id of sig.hello.watchers) roster.here(id, true, now)
      {
        // a watcher joining after the first chip: the hype train's pot as the rider's app has it (a new ride starts at 0)
        const was = watchViewStore.getState()
        const sameRide = was.hello?.seed === sig.hello.seed
        set({ hello: sig.hello, hype: Math.max(sameRide ? was.hype : 0, sig.hello.hype ?? 0) })
      }
      showWatchers()
      break
    case 'here': {
      // what they ride and arrive by; on a newcomer's first "here", what everyone already here rides too
      const was = skies.get(sig.from)
      const sky = { ride: sig.ride ?? null, entrance: sig.entrance ?? null }
      let rides = sig.on && (was?.ride !== sky.ride || was?.entrance !== sky.entrance)
      if (sig.on) skies.set(sig.from, sky)
      if (sig.from === self)
        for (const o of sig.sky ?? []) {
          if (o.from === self || skies.get(o.from)?.ride === o.ride) continue
          skies.set(o.from, { ride: o.ride, entrance: skies.get(o.from)?.entrance ?? null })
          rides = true
        }
      const change = roster.here(sig.from, sig.on, now)
      // someone new after the rider's hello (everyone before it came with it): their cloud arrives
      if (change === 'joined' && sig.from !== self && s.hello) arrive(sig.from, now)
      if (change || rides) showWatchers()
      break
    }
    case 'cheer':
      if (blocked.has(sig.from)) break
      roster.here(sig.from, true, now)
      set(withCheer(watchViewStore.getState(), sig, now))
      break
    case 'high-five':
      set({ highFive: { to: sig.to, at: now }, ...(sig.to === self ? { highFived: now } : {}) })
      break
    case 'boot':
      if (sig.to === self) {
        stopBeat()
        set({ status: 'booted' })
        void watchOp({ op: 'leave' }).catch(() => undefined)
      } else {
        roster.boot(sig.to)
      }
      showWatchers()
      break
    case 'door':
      set({ open: sig.open })
      break
    case 'moved':
      // a new key is a new count of coach swaps, as the database keeps it
      set({ swaps: 0 })
      void join(s.rider)
      break
    case 'end':
      stopBeat()
      set({ status: 'ended' })
      void watchOp({ op: 'leave' }).catch(() => undefined)
      break
    case 'wave': {
      // the rider waved: their figure waves, every cloud waves back, and the greeted get their tick
      const greeted = { ...s.greeted }
      for (const id of sig.to) greeted[id] = now
      set({ ...withMoment(watchViewStore.getState(), { id: `wave:${now}`, kind: 'wave', from: null, at: now, to: sig.to }, now), greeted })
      break
    }
    case 'dares':
      set({ dares: sig.dares })
      break
    case 'react':
      set(withMoment(watchViewStore.getState(), { id: `${sig.what}:${now}`, kind: sig.what, from: null, at: now }, now))
      break
    case 'dare': {
      // the database's dare in the stands waits for the rider's app to play it; the rider's own say plays it here
      if ('stake' in sig) {
        if (sig.counter) set(withMoment(watchViewStore.getState(), { id: `${sig.counter}:${sig.id}`, kind: sig.counter, from: sig.from, at: now, ...(sig.boar ? { boar: sig.boar } : {}) }, now))
        break
      }
      if (sig.from && blocked.has(sig.from)) break
      playDare(sig, now)
      break
    }
    case 'storm':
    case 'stampede':
      break
    case 'chase': {
      // how far behind the boar is now, into its moment's track (the same object: no new list, no re-render)
      const m = watchViewStore.getState().moments.find((x) => x.id === sig.id)
      // the gap as the rider's app says it, or (their power not shared) moved the way the chase is going
      if (m?.track) m.track.push(now, sig.gap ?? trendGap(m.track.last(), sig.trend ?? 'holding'))
      break
    }
    case 'gift': {
      // a chip into the hype train: the coins fly to the rider, and the pot grows
      if (sig.item === HYPE_ITEM) {
        if (blocked.has(sig.from)) break
        roster.here(sig.from, true, now)
        const was = watchViewStore.getState()
        set({ ...withMoment(was, { id: sig.id, kind: 'hype', from: sig.from, at: now, amount: sig.amount }, now), hype: sig.pot ?? was.hype + sig.amount })
        showWatchers()
        break
      }
      // anyone's gift or prank, this rider's own too, landing on the rider's road; one this version doesn't know isn't played
      const item = trayItem(sig.item)
      if (!item || blocked.has(sig.from)) break
      roster.here(sig.from, true, now)
      const m: Moment = { id: sig.id, kind: MOMENT_OF[item.id], from: sig.from, at: now, amount: sig.amount }
      const was = watchViewStore.getState()
      set({
        ...withMoment(was, m, now),
        ...(m.kind === 'mustache' ? { mustacheUntil: now + MUSTACHE_MS } : {}),
        ...(m.kind === 'compliment' ? { complimentAt: now } : {}),
        ...(m.kind === 'swap' ? { swaps: was.swaps + 1 } : {}),
      })
      showWatchers()
      break
    }
    case 'treat': {
      // a treat someone tossed the rider's pet: it's that big now whoever tossed it (the database's count); the biscuit
      // falls and the pet catches it, swells and burps on the rider's road, unless whoever tossed it is blocked here
      const was = watchViewStore.getState()
      const riderPet = { pet: sig.pet, fed: sig.fed }
      if (blocked.has(sig.from)) {
        set({ riderPet })
        break
      }
      roster.here(sig.from, true, now)
      set({ ...withMoment(was, { id: sig.id, kind: 'treat', from: sig.from, at: now }, now), riderPet })
      showWatchers()
      break
    }
  }
}

/** A dare's moment on the rider's road as their app says it goes: offered, warned of and ridden, passed or failed. */
function playDare(sig: { id: string; item: string; from: string | null; double: boolean; phase: string; won?: number; crowd?: string[]; boar?: BoarTag | null; herd?: BoarTag[] }, now: number): void {
  if (!isLineItem(sig.item)) return
  if (isChaseItem(sig.item)) return playChase({ ...sig, item: sig.item }, now)
  const was = watchViewStore.getState()
  const kind = momentOfItem(sig.item)
  const dare: DareMoment = sig.item === 'counter-storm' ? 'bolt' : (dareDef(sig.item)?.moment ?? 'bolt')
  switch (sig.phase) {
    case 'offer':
      set(withMoment(was, { id: `double:${sig.id}`, kind: 'double', from: sig.from, at: now }, now))
      break
    case 'start': {
      const moments = endMoment(was.moments, `double:${sig.id}`, now)
      const m: Moment = { id: sig.id, kind, from: sig.from, at: now, ...(sig.double ? { double: true } : {}), ...(sig.item === 'counter-storm' ? { strikes: STORM_STRIKES, crowd: sig.crowd ?? [] } : {}) }
      set(withMoment({ ...was, moments: [...moments] }, m, now))
      break
    }
    case 'pass':
    case 'fail': {
      const moments = [...endMoment(endMoment(was.moments, sig.id, now), `double:${sig.id}`, now)]
      if (sig.item === 'gift-tailwind') return set({ moments })
      const passed = (sig.won ?? 0) >= 0 && sig.phase === 'pass'
      let next = withMoment({ ...was, moments }, { id: `${passed ? 'pass' : 'fail'}:${sig.id}`, kind: passed ? 'pass' : 'fail', from: sig.from, at: now, dare }, now)
      if ((sig.won ?? 0) < 0) next = withMoment(next, { id: `collector:${sig.id}`, kind: 'collector', from: sig.from, at: now + 2_500, amount: -(sig.won ?? 0), dare }, now)
      set(next)
      break
    }
    default:
      set({ moments: [...endMoment(endMoment(was.moments, sig.id, now), `double:${sig.id}`, now)] })
  }
}

/**
 * A chase on the rider's road as their app says it goes: the hedge and the boar (its gap fed by the room's `chase`, a
 * second or so behind, `lag`), then the boar's own end, escaped or caught, and the collector for what a catch cost.
 */
function playChase(sig: { id: string; item: string; from: string | null; double: boolean; phase: string; won?: number; boar?: BoarTag | null; herd?: BoarTag[] }, now: number): void {
  const was = watchViewStore.getState()
  const tag = { ...(sig.boar ? { boar: sig.boar } : {}), ...(sig.herd?.length ? { herd: sig.herd } : {}) }
  const ended = () => [...endMoment(endMoment(was.moments, sig.id, now), `double:${sig.id}`, now)]
  switch (sig.phase) {
    case 'offer':
      set(withMoment(was, { id: `double:${sig.id}`, kind: 'double', from: sig.from, at: now }, now))
      break
    case 'start': {
      const kind = momentOfItem(sig.item as Parameters<typeof momentOfItem>[0])
      const m: Moment = { id: sig.id, kind, from: sig.from, at: now, ...(sig.double ? { double: true } : {}), ...tag, track: new ChaseTrack(1_100) }
      set(withMoment({ ...was, moments: [...endMoment(was.moments, `double:${sig.id}`, now)] }, m, now))
      break
    }
    case 'pass':
    case 'fail': {
      const escaped = sig.phase === 'pass' && (sig.won ?? 0) >= 0
      const track = was.moments.find((x) => x.id === sig.id)?.track
      let next = withMoment({ ...was, moments: ended() }, { id: `${escaped ? 'escaped' : 'caught'}:${sig.id}`, kind: escaped ? 'escaped' : 'caught', from: sig.from, at: now, ...tag, ...(track ? { track } : {}) }, now)
      if ((sig.won ?? 0) < 0) next = withMoment(next, { id: `collector:${sig.id}`, kind: 'collector', from: sig.from, at: now + 3_000, amount: -(sig.won ?? 0) }, now)
      set(next)
      break
    }
    default:
      set({ moments: ended() })
  }
}

/** Starts watching a friend: their room, their avatar, and the sky. */
export function startWatching(rider: string): void {
  if (watchViewStore.getState().rider === rider && watchViewStore.getState().status !== 'idle') return
  stopWatching()
  roster = new WatchRoster()
  set({ ...IDLE, rider, status: 'joining' })
  stopHeard = onWatchHeard(heard)
  skies.clear()
  // their own ride changed (a switch flipped, a purchase): their cloud now, and the room at their next "here"
  stopSky = onSkyHere(() => {
    showWatchers()
    if (watchViewStore.getState().status === 'watching') beatOnce()
  })
  tidy = setInterval(() => {
    const s = watchViewStore.getState()
    const t = tidySky(s, Date.now())
    if (t !== s) watchViewStore.setState(t)
    showWatchers()
  }, 1_000)
  void community
    .riderAvatar(rider)
    .then((a) => {
      if (watchViewStore.getState().rider !== rider) return
      // a mustache a friend drew on them, as their card says (it runs out on its own)
      const m = a?.mustache ?? null
      set({ riderAvatar: a, ...(m && m > Date.now() ? { mustacheUntil: Math.max(m, watchViewStore.getState().mustacheUntil ?? 0) } : {}) })
    })
    .catch(() => undefined)
  blocked = new Set()
  // this rider's blocks first, so nobody they blocked flashes up in the room as it opens (no network: join anyway)
  void community
    .blocks()
    .then((list) => {
      blocked = new Set(list.map((b) => b.userId))
    })
    .catch(() => undefined)
    .then(() => {
      if (watchViewStore.getState().rider === rider) return join(rider)
    })
}

/** After blocking someone watching the same ride (from their cloud's menu): off this sky at once, cheers and all. */
export function blockedWatcher(id: string): void {
  blocked.add(id)
  set(withoutWatcher(watchViewStore.getState(), id))
  showWatchers()
}

/** Watches again after a boot, a dropped link or a closed door. */
export function watchAgain(): void {
  const rider = watchViewStore.getState().rider
  if (!rider) return
  set({ status: 'joining', error: null })
  void join(rider)
}

/** Leaves the room (the page closing, or Leave). */
export function stopWatching(): void {
  stopBeat()
  if (tidy) clearInterval(tidy)
  if (rejoin) clearTimeout(rejoin)
  tidy = null
  rejoin = null
  stopHeard?.()
  stopHeard = null
  stopSky?.()
  stopSky = null
  if (watchViewStore.getState().rider) void watchOp({ op: 'leave' }).catch(() => undefined)
  set({ ...IDLE })
}

/**
 * Sends the rider a gift or prank from the tray, once for this tap (`key`: a retry with it sends nothing more); `amount`
 * is a tip's amount, or the price the tray showed. Throws the database's words when it won't (not in the room, their
 * Dares off, how far to go, owed). The piggy bank is read again after.
 */
export async function sendFromTray(item: string, amount: number | null, key: string): Promise<void> {
  const s = watchViewStore.getState()
  if (s.status !== 'watching' || !s.rider) throw new Error('You’re not in the room right now.')
  const now = Date.now()
  if (now - lastSend < SEND_GAP_MS) throw new Error('Slow down a little.')
  lastSend = now
  try {
    const r = await hogbucksCloud.send(s.rider, item, amount, key)
    const me = hogbucksStore.getState().me
    if (me) hogbucksStore.setState({ me: { ...me, balance: r.balance } })
  } finally {
    void hogbucksCloud
      .me()
      .then((me) => me && hogbucksStore.setState({ me }))
      .catch(() => undefined)
  }
}

/**
 * Tosses the rider's pet a treat from the tray, once for this tap (`key`); `amount` is the price the tray showed. Throws
 * the database's words when it won't (not in the room, their Dares off, no pet, full, how far to go, owed). The pet's
 * count is what the database says now; the room's `treat` plays it for everyone watching. The piggy bank is read again.
 */
export async function tossFromTray(amount: number, key: string): Promise<void> {
  const s = watchViewStore.getState()
  if (s.status !== 'watching' || !s.rider) throw new Error('You’re not in the room right now.')
  const now = Date.now()
  if (now - lastSend < SEND_GAP_MS) throw new Error('Slow down a little.')
  lastSend = now
  try {
    const r = await hogbucksCloud.tossTreat(s.rider, amount, key)
    if (r.pet && watchViewStore.getState().rider === s.rider) set({ riderPet: { pet: r.pet, fed: r.fed } })
    const me = hogbucksStore.getState().me
    if (me) hogbucksStore.setState({ me: { ...me, balance: r.balance } })
  } finally {
    void hogbucksCloud
      .me()
      .then((me) => me && hogbucksStore.setState({ me }))
      .catch(() => undefined)
  }
}

/**
 * Whether the rider's pet rides on their bike (a shop bike's seat or basket, wardrobe/bike-kinds.ts), where a toss can't
 * reach it; as their avatar card has it, so a bike swapped mid-ride shows at their next card.
 */
export function riderPetSeated(s: Pick<WatchViewState, 'riderAvatar'>): boolean {
  return !!s.riderAvatar && petRides(cardLook(s.riderAvatar, '#2456c9'))
}

/** The rider's pet as the tray sees it: the one on their avatar card, and its treats (the room's word over the card's). */
export function riderPetNow(s: Pick<WatchViewState, 'riderAvatar' | 'riderPet'>): { pet: string; fed: number } | null {
  const id = s.riderAvatar?.outfit.pet
  const pet = id && id !== 'pet.none' ? id.replace(/^pet\./u, '') : null
  if (!pet) return null
  return { pet, fed: s.riderPet?.pet === pet ? s.riderPet.fed : (s.riderAvatar?.petFed ?? 0) }
}

/**
 * Dares the rider from the tray (or sends the tailwind), once for this tap: `stake` the stake the tray showed (twice the
 * price for a double). Throws the database's words when it won't ("Jack can't cover this one", shields up, the budget).
 */
export async function dareFromTray(item: string, double: boolean, stake: number, key: string): Promise<DareResult> {
  const s = watchViewStore.getState()
  if (s.status !== 'watching' || !s.rider) throw new Error('You’re not in the room right now.')
  try {
    const r = await hogbucksCloud.dare(s.rider, item, double, stake, key)
    if (item !== 'gift-tailwind' || !r.again) set({ daredAt: Date.now() })
    return r
  } finally {
    void hogbucksCloud
      .me()
      .then((me) => me && hogbucksStore.setState({ me }))
      .catch(() => undefined)
  }
}

/**
 * Sends the rider a boar from the tray, once for this tap: `stake` the stake the tray showed (twice the price for a
 * double). Throws the database's words when it won't. Counts as a dare for the two minutes between.
 */
export async function boarFromTray(item: string, double: boolean, stake: number, key: string): Promise<BoarResult> {
  const s = watchViewStore.getState()
  if (s.status !== 'watching' || !s.rider) throw new Error('You’re not in the room right now.')
  try {
    const r = await hogbucksCloud.boar(s.rider, item, double, stake, key)
    if (!r.again) set({ daredAt: Date.now() })
    return r
  } finally {
    void hogbucksCloud
      .me()
      .then((me) => me && hogbucksStore.setState({ me }))
      .catch(() => undefined)
  }
}

/** Chips into the rider's stampede, once for this tap. */
export async function chipIntoHerd(amount: number, key: string): Promise<{ pooled: number; full: boolean }> {
  const s = watchViewStore.getState()
  if (s.status !== 'watching' || !s.rider) throw new Error('You’re not in the room right now.')
  try {
    return await hogbucksCloud.stampede(s.rider, amount, key)
  } finally {
    void hogbucksCloud
      .me()
      .then((me) => me && hogbucksStore.setState({ me }))
      .catch(() => undefined)
  }
}

/** Chips into the rider's thunderstorm, once for this tap. */
export async function chipIntoStorm(amount: number, key: string): Promise<{ pooled: number; full: boolean }> {
  const s = watchViewStore.getState()
  if (s.status !== 'watching' || !s.rider) throw new Error('You’re not in the room right now.')
  try {
    return await hogbucksCloud.storm(s.rider, amount, key)
  } finally {
    void hogbucksCloud
      .me()
      .then((me) => me && hogbucksStore.setState({ me }))
      .catch(() => undefined)
  }
}

/** Sends a cheer; throws with why it can't go. */
export async function sendCheer(text: string): Promise<void> {
  const problem = cheerProblem(text)
  if (problem) throw new Error(problem)
  await paced(() => watchOp({ op: 'cheer', body: text.trim(), emote: null }))
  gameCheered()
}

/** Sends an emote; throws with why it didn't go. */
export async function sendEmote(emote: Emote): Promise<void> {
  await paced(() => watchOp({ op: 'cheer', body: null, emote }))
}

async function paced(go: () => Promise<unknown>): Promise<void> {
  if (watchViewStore.getState().status !== 'watching') throw new Error('You’re not in the room right now.')
  const now = Date.now()
  if (now - lastCheer < CHEER_GAP_MS) throw new Error('Slow down a little.')
  lastCheer = now
  await go()
}
