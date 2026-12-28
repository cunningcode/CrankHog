// "Who watched" (Ray's pick, December 2026): after a ride, on the saved ride's
// card, the friends who came to watch, what each sent, and what the rider got
// in tips. Gathered by the rider's host (community/watch-host.ts) as the ride
// goes, kept on this device and profile for the last rides (never synced or
// shared: it names friends), and read back by features/watch/WhoWatched.tsx.
import type { BoarTag } from '@core/hogbucks/boars'
import { createStore, useStore } from 'zustand'
import { trayItem } from '@core/hogbucks/tray'
import { profileKey } from '../platform/web-profiles'

export interface RecapSend {
  id: string
  from: string
  item: string
  /** What it cost the sender, Hogbucks (a tip's amount, the bottle's 10). */
  amount: number
}

/** A dare on the ride (core/hogbucks/dares.ts): who sent it (null: the storm's crowd), how it went, what it won the rider. */
export interface RecapDare {
  id: string
  from: string | null
  item: string
  /** passed, failed, void, declined, expired, reflected (a lightning rod), blocked (an umbrella), played (a tailwind), decoyed (a bacon decoy). */
  outcome: string
  /** Hogbucks it won the rider (negative: lost). */
  won: number
  /** The day's cap on dare winnings held it back. */
  capped: boolean
  /** A chase's boar (core/hogbucks/boars.ts), or a stampede's lead: for "Gary the razorback (you escaped)". */
  boar?: BoarTag | null
}

export interface WatchRecap {
  rideId: string
  /** Everyone who came, in the order they came, with the name they had then. */
  watchers: { id: string; name: string }[]
  sends: RecapSend[]
  /** Dares, as they ended (left out by builds from before them). */
  dares?: RecapDare[]
}

/** How many rides' recaps this device keeps. */
const KEEP = 20

const key = (): string => profileKey('crankhog.watch.recaps')

function readAll(): WatchRecap[] {
  try {
    const raw = localStorage.getItem(key())
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? list.filter((r): r is WatchRecap => !!r && typeof r === 'object' && typeof (r as WatchRecap).rideId === 'string' && Array.isArray((r as WatchRecap).watchers) && Array.isArray((r as WatchRecap).sends)) : []
  } catch {
    return []
  }
}

function writeAll(list: WatchRecap[]): void {
  try {
    localStorage.setItem(key(), JSON.stringify(list.slice(-KEEP)))
  } catch {
    // a full or blocked store loses the recap, nothing else
  }
}

/** The ride being watched now, as it goes; the saved ones are read from storage. */
export const recapStore = createStore<{ live: WatchRecap | null; saved: number }>(() => ({ live: null, saved: 0 }))

/** A new ride: an empty recap for it. */
export function startRecap(rideId: string): void {
  recapStore.setState({ live: { rideId, watchers: [], sends: [] } })
}

export function recapWatcher(id: string, name: string): void {
  const live = recapStore.getState().live
  if (!live || live.watchers.some((w) => w.id === id)) return
  recapStore.setState({ live: { ...live, watchers: [...live.watchers, { id, name }] } })
}

export function recapSend(send: RecapSend, name: string): void {
  const live = recapStore.getState().live
  if (!live || live.sends.some((s) => s.id === send.id)) return
  const watchers = live.watchers.some((w) => w.id === send.from) ? live.watchers : [...live.watchers, { id: send.from, name }]
  recapStore.setState({ live: { ...live, watchers, sends: [...live.sends, send] } })
}

export function recapDare(d: RecapDare, name: string): void {
  const live = recapStore.getState().live
  if (!live) return
  const list = (live.dares ?? []).filter((x) => x.id !== d.id)
  const watchers = d.from === null || live.watchers.some((w) => w.id === d.from) ? live.watchers : [...live.watchers, { id: d.from, name }]
  recapStore.setState({ live: { ...live, watchers, dares: [...list, d] } })
}

/** What the rider won and lost to dares on a ride, Hogbucks (each a positive number), and how many were capped. */
export function daresNet(r: WatchRecap): { won: number; lost: number; capped: number } {
  const ds = r.dares ?? []
  return { won: ds.reduce((a, d) => a + Math.max(0, d.won), 0), lost: ds.reduce((a, d) => a + Math.max(0, -d.won), 0), capped: ds.filter((d) => d.capped).length }
}

/** The ride ended: its recap is kept (only when someone came). */
export function saveRecap(): void {
  const live = recapStore.getState().live
  if (live && live.watchers.length > 0) {
    writeAll([...readAll().filter((r) => r.rideId !== live.rideId), live])
    recapStore.setState((s) => ({ saved: s.saved + 1 }))
  }
  recapStore.setState({ live: null })
}

/** A ride's recap: the one going now, or one this device kept. */
export function recapFor(rideId: string): WatchRecap | null {
  const live = recapStore.getState().live
  if (live?.rideId === rideId) return live
  return readAll().find((r) => r.rideId === rideId) ?? null
}

export function useRecap(rideId: string): WatchRecap | null {
  useStore(recapStore, (s) => `${s.live?.rideId === rideId ? `${s.live.watchers.length}.${s.live.sends.length}.${s.live.dares?.length ?? 0}` : ''}|${s.saved}`)
  return recapFor(rideId)
}

/** Everyone who has watched the rider's rides, by id, across the recaps this device keeps. */
export function watchersEver(): Set<string> {
  const live = recapStore.getState().live
  return new Set([...readAll(), ...(live ? [live] : [])].flatMap((r) => r.watchers.map((w) => w.id)))
}

/** What the rider got in tips (the water bottle and tips), Hogbucks. */
export const tipsIn = (r: WatchRecap): number => r.sends.reduce((a, s) => a + (trayItem(s.item)?.toRider ? s.amount : 0), 0)
