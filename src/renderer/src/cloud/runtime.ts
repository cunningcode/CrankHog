// When cloud sync runs, and what the Account tab shows about it. A full pass
// (every table read and compared) runs at launch, after signing in, after a
// failed pass and on Sync now. Lighter passes run when the rider comes back to
// the app, every 15 minutes, and a few seconds after anything changes here (at
// once when they leave): they pull everything new, and push only the tables
// that changed. None runs during a ride: the ride just saved goes up as soon as it ends.
import Dexie from 'dexie'
import { createStore, useStore } from 'zustand'
import { hashValue } from '@core/cloud/hash'
import type { HeldDelete } from '@core/cloud/plan'
import type { CloudRecord, RecordPush } from '@core/cloud/records'
import type { CloudStatus } from '@shared/ipc/contract'
import { riderSettings } from '@shared/settings-sync'
import { db } from '../db/db'
import { bridge } from '../platform/bridge'
import { patchSettings, settingsStore, storedSettings } from '../stores/settings'
import { rideStore } from '../stores/ride'
import { DataSync, SYNCED_TABLES, type DataCloud } from './data-sync'

const AFTER_CHANGE_MS = 5000
const EVERY_MS = 15 * 60_000
/** Back in the app after it was out of sight (a phone, a tab) sooner than this after a pass, nothing is asked. */
const ON_RETURN_AFTER_MS = 20_000
/** Clicking back into a window that stayed in sight: a pass runs every after-sync hook (community, Hogbucks), so not on each window switch. */
const ON_FOCUS_AFTER_MS = 5 * 60_000
/** A request for records that hasn't answered by now never will: a phone that put the page to sleep can leave one so, and no pass could follow it. One given up on may still land: a push sent again then changes nothing (content hashes, last writer wins). */
const ANSWER_MS = 90_000

export interface CloudState {
  status: CloudStatus
  /** The page's own pass (main's is in status). */
  syncing: boolean
  lastSyncAt: number | null
  lastError: string | null
  /** Deletes held back for the rider to decide: too many at once. */
  held: HeldDelete[]
  /**
   * Something changed here that no pass has taken up yet: the few seconds before the pass a change asks for
   * (AFTER_CHANGE_MS), a ride holding it back, or a pass that failed. Until one does, the change is only on
   * this device.
   */
  pending: boolean
}

export const cloudStore = createStore<CloudState>(() => ({
  status: { available: false, signedIn: false, email: null, syncing: false, lastSyncAt: null, lastError: null, held: [] },
  syncing: false,
  lastSyncAt: null,
  lastError: null,
  held: [],
  pending: false,
}))

export const useCloud = <T>(selector: (s: CloudState) => T): T => useStore(cloudStore, selector)

async function ok<T extends { ok: boolean; error?: string }>(p: Promise<T>): Promise<T> {
  const r = await p
  if (!r.ok) throw new Error(r.error ?? 'The cloud refused that.')
  return r
}

async function inTime<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('CrankHog’s server didn’t answer. It tries again by itself.')), ANSWER_MS)))])
  } finally {
    clearTimeout(timer)
  }
}

/** The page's records go through main on the Mac, straight to Supabase on the web and iPhone: the bridge hides which. */
export const bridgeCloud: DataCloud = {
  push: async (records: RecordPush[]) => new Map((await inTime(ok(bridge().invoke('cloud.push', { records: records as never })))).revs ?? []),
  pull: async (since, limit) => ((await inTime(ok(bridge().invoke('cloud.pull', { since, limit })))).records ?? []) as CloudRecord[],
  fetch: async (kind, keys) => ((await inTime(ok(bridge().invoke('cloud.fetch', { kind, keys })))).records ?? []) as CloudRecord[],
  putBlob: async (path, bytes) => void (await ok(bridge().invoke('cloud.putBlob', { path, bytes }))),
  getBlob: async (path) => {
    const r = await ok(bridge().invoke('cloud.getBlob', { path }))
    if (!r.bytes) throw new Error(`Missing in the cloud: ${path}`)
    return r.bytes
  },
  removeBlobs: async (paths) => void (await ok(bridge().invoke('cloud.removeBlobs', { paths }))),
}

let sync: DataSync | null = null
const after: (() => Promise<void>)[] = []

/** Runs after every pass that finished (the community feed publishes this way). A failure here doesn't fail the sync. */
export function afterEachSync(fn: () => Promise<void>): void {
  after.push(fn)
}
let applyingSettings = false
const dirty = new Set<string>()
let full = true
let timer: ReturnType<typeof setTimeout> | null = null
let running: Promise<void> | null = null
/** A pass was asked for while one was running (a write in an after-sync hook, say): go again once it's done. */
let again = false
let waitingForRide: (() => void) | null = null
let allow = new Set<string>()

function schedule(ms: number, everything = false): void {
  if (everything) full = true
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void runNow(), ms)
}

/** Runs a pass now (after a ride, if one is going). Resolves when it's done. */
export async function runNow(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  const { status } = cloudStore.getState()
  if (!sync || !status.available || !status.signedIn || !status.email) return
  if (running) {
    again = true
    return running
  }
  const ride = rideStore.getState()
  if (ride.active || ride.saving) {
    // the ride comes first; go as soon as it's over
    if (!waitingForRide) {
      waitingForRide = rideStore.subscribe((s) => {
        if (s.active || s.saving) return
        waitingForRide?.()
        waitingForRide = null
        schedule(1000, true)
      })
    }
    return
  }
  const s = sync
  const email = status.email
  const tables = full ? undefined : [...dirty]
  const allowed = allow
  full = false
  dirty.clear()
  allow = new Set()
  running = (async () => {
    // what changed before now goes in this pass; a change while it runs sets this again
    cloudStore.setState({ syncing: true, pending: false })
    try {
      await s.ensureAccount(email)
      await ok(bridge().invoke('cloud.syncMain', { allowDeletes: [...allowed] }))
      applyingSettings = true
      const result = await s.pass({ ...(tables ? { tables } : {}), allowMassDelete: allowed }).finally(() => {
        applyingSettings = false
      })
      cloudStore.setState({ syncing: false, lastSyncAt: Date.now(), lastError: null, held: result.held })
      for (const fn of after) await fn().catch((e: unknown) => console.warn('[cloud] after sync', e))
    } catch (e) {
      full = true // try everything next time
      cloudStore.setState({ syncing: false, pending: true, lastError: e instanceof Error ? e.message : String(e) })
    } finally {
      running = null
      // what changed while it ran (a race ride's summary read in a hook) goes up now, not at the next tick
      if (again && (dirty.size > 0 || full)) schedule(AFTER_CHANGE_MS)
      again = false
    }
  })()
  return running
}

/** Sync now, from the Account tab. */
export const syncNow = () => {
  full = true
  return runNow()
}

/** The rider lets held deletes through: the cloud copies of these kinds go too. */
export function allowDeletes(kinds: readonly string[]): Promise<void> {
  allow = new Set(kinds)
  full = true
  return runNow()
}

/** The rider keeps what a held delete would have removed: the cloud copies come back to this device. */
export async function bringBack(held: readonly HeldDelete[]): Promise<void> {
  if (!sync) return
  for (const h of held) if (h.kind.startsWith('db:')) await sync.restore(h.kind, h.keys)
  cloudStore.setState({ held: [] })
  await syncNow()
}

/** A change here: up in the next pass, a few seconds from now. */
function changed(): void {
  if (!cloudStore.getState().pending) cloudStore.setState({ pending: true })
  schedule(AFTER_CHANGE_MS)
}

/** Starts cloud sync for the life of the page. Does nothing in a build without a cloud project. */
export async function startCloudSync(): Promise<void> {
  const set = (status: CloudStatus) => {
    const was = cloudStore.getState().status.signedIn
    cloudStore.setState({ status })
    if (status.signedIn && !was) schedule(500, true)
  }
  bridge().on('cloud.status', set)
  set(await bridge().invoke('cloud.status', {}))
  if (!cloudStore.getState().status.available) return

  // the settings as stored, not as shown: a coach the iPhone hides is still the Mac's choice (stores/settings.ts)
  sync = new DataSync(db(), bridgeCloud, { get: () => storedSettings.getState(), patch: patchSettings }, () => settingsStore.getState().cloud.deviceId)

  // anything written to the database marks its table for the next pass
  const name = db().name
  Dexie.on('storagemutated', (parts) => {
    let any = false
    for (const part of Object.keys(parts)) {
      const m = /^idb:\/\/([^/]+)\/([^/]+)\//.exec(part)
      if (!m || m[1] !== name || !(SYNCED_TABLES as readonly string[]).includes(m[2]!)) continue
      dirty.add(m[2]!)
      any = true
    }
    if (any) changed()
  })
  // in place before startCloudSync resolves: the one-time settings upgrades run then (main.tsx) and count on it
  let riderHash = hashValue(riderSettings(storedSettings.getState()))
  storedSettings.subscribe((s) => {
    const h = hashValue(riderSettings(s))
    if (h === riderHash) return
    riderHash = h
    if (!applyingSettings) void sync?.touchSettings()
    changed()
  })
  // coming back brings in what other devices did meanwhile. A phone's browser says so with visibilitychange (or pageshow,
  // from its page cache), and often never with focus; none of its timers ran while the page was away
  const back = () => {
    if (document.visibilityState === 'hidden') return
    const { lastSyncAt, lastError } = cloudStore.getState()
    if (!lastSyncAt || lastError || Date.now() - lastSyncAt > ON_RETURN_AFTER_MS) schedule(500)
  }
  window.addEventListener('focus', () => {
    const last = cloudStore.getState().lastSyncAt
    if (!last || Date.now() - last > ON_FOCUS_AFTER_MS) schedule(1000)
  })
  // `persisted`: back from the page cache, not the page's first load
  window.addEventListener('pageshow', (e) => e.persisted && back())
  window.addEventListener('online', back)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return back()
    // leaving with a change still waiting out its few seconds: it goes now, as the page may not run again
    if (cloudStore.getState().pending) void runNow()
  })
  // between full passes, a pass pulls everything new but only reads the tables that changed here
  setInterval(() => schedule(0), EVERY_MS)
  schedule(3000, true)
}
