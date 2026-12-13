// Watching a friend ride (core/community/watch.ts), from the Watch page: joins
// their room, says "here" every HERE_MS so their screen keeps this rider's
// cloud, and keeps the ride as it comes (the hello once, a tick every two
// seconds) with the sky over it. Cheers and emotes go through the database,
// which passes them back to everyone in the room, this rider too. A boot, a
// closed door, a new key (someone blocked) or the ride ending each say so.
import { createStore, useStore } from 'zustand'
import type { AvatarCard } from '@core/avatar/card'
import { CHEER_GAP_MS, cheerProblem, HERE_MS, WatchRoster, type Emote, type WatchHeard, type WatchHello, type WatchTick } from '@core/community/watch'
import { community } from './client'
import { communityStore } from './runtime'
import { EMPTY_SKY, sameWatchers, tidySky, withCheer, withoutWatcher, type SkyState } from './watch-sky'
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
}

const IDLE: WatchViewState = { ...EMPTY_SKY, rider: null, status: 'idle', error: null, hello: null, tick: null, tickAt: 0, riderAvatar: null, highFived: null, open: true }

export const watchViewStore = createStore<WatchViewState>(() => ({ ...IDLE }))
export const useWatchView = <T>(selector: (s: WatchViewState) => T): T => useStore(watchViewStore, selector)

const me = (): string | null => communityStore.getState().profile?.userId ?? null

let roster = new WatchRoster()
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
/** Riders this one has blocked: never on their sky, whoever's ride it is (a block reaches a friend you share). */
let blocked = new Set<string>()

/** The sky's watchers: this rider first while they're in, then everyone else here, with names where they're friends. */
function showWatchers(): void {
  const s = watchViewStore.getState()
  const self = me()
  const friends = communityStore.getState().friends
  const others = roster.present(Date.now()).filter((id) => id !== self && !blocked.has(id))
  const ids = s.status === 'watching' && self ? [self, ...others] : others
  const watchers = ids.map((id) => ({ id, name: id === self ? 'You' : (friends.find((f) => f.userId === id)?.name ?? 'Someone'), avatar: avatars.get(id) ?? null }))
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
  void watchOp({ op: 'here', on: true }).catch(() => undefined)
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
      set({ status: 'watching', error: null })
      joinedAt = Date.now()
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
      set({ hello: sig.hello })
      showWatchers()
      break
    case 'here':
      if (roster.here(sig.from, sig.on, now)) showWatchers()
      break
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
      void join(s.rider)
      break
    case 'end':
      stopBeat()
      set({ status: 'ended' })
      void watchOp({ op: 'leave' }).catch(() => undefined)
      break
  }
}

/** Starts watching a friend: their room, their avatar, and the sky. */
export function startWatching(rider: string): void {
  if (watchViewStore.getState().rider === rider && watchViewStore.getState().status !== 'idle') return
  stopWatching()
  roster = new WatchRoster()
  set({ ...IDLE, rider, status: 'joining' })
  stopHeard = onWatchHeard(heard)
  tidy = setInterval(() => {
    const s = watchViewStore.getState()
    const t = tidySky(s, Date.now())
    if (t !== s) watchViewStore.setState(t)
    showWatchers()
  }, 1_000)
  void community
    .riderAvatar(rider)
    .then((a) => watchViewStore.getState().rider === rider && set({ riderAvatar: a }))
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
  if (watchViewStore.getState().rider) void watchOp({ op: 'leave' }).catch(() => undefined)
  set({ ...IDLE })
}

/** Sends a cheer; throws with why it can't go. */
export async function sendCheer(text: string): Promise<void> {
  const problem = cheerProblem(text)
  if (problem) throw new Error(problem)
  await paced(() => watchOp({ op: 'cheer', body: text.trim(), emote: null }))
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
