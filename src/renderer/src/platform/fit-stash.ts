// The web app's copy of each ride's FIT file, for sending it to Strava. In a
// browser a saved ride's file is a download the page can't read back, so the
// bytes are kept here too, in IndexedDB, for 30 days (Strava's offer after
// connecting goes back as far, `STRAVA_BACKFILL_DAYS`) or until Strava has the
// ride. The iPhone app reads its own file in Documents instead (native.ts).
// Only in a build with a cloud project, the only kind that can connect Strava
// here, except in an iPhone browser (Bluefy, to ride), which gets no download
// and so keeps every ride's file here its 30 days, Strava or not, for Save FIT
// file and Garmin Connect's import (web-shim.ts `files.reveal`).
// Best effort throughout: a browser that won't keep it (private mode, storage
// full) holds it in memory for this page visit instead (`inMemory`), so the
// saved ride can still be sent or saved until the page reloads.
import { STRAVA_BACKFILL_DAYS } from '@core/ride/upload-policy'
import { profileKey } from './web-profiles'

const STORE = 'fits'
const KEEP_MS = STRAVA_BACKFILL_DAYS * 86_400_000

interface Kept {
  path: string
  bytes: Uint8Array
  at: number
}

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      // the open profile's own (web-profiles.ts), like every other store of the rider's
      const req = indexedDB.open(profileKey('freegaz.web.fits'), 1)
      // by when each was kept, so letting old ones go never reads the files themselves
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'path' }).createIndex('at', 'at')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function done(req: IDBRequest | IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    if ('oncomplete' in req) {
      req.oncomplete = () => resolve()
      req.onerror = () => reject(req.error)
      req.onabort = () => reject(req.error)
    } else {
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    }
  })
}

/** How long a ride's file is kept here. */
export const FIT_STASH_KEEP_MS = KEEP_MS

/** Files the browser wouldn't keep, held for this page visit only. */
const inMemory = new Map<string, Uint8Array>()

/**
 * Keeps a ride's file under the path `files.saveFit` gave it, and lets go of
 * any past 30 days. False when the browser wouldn't keep it: it's then held in
 * memory until the page reloads, so the saved ride's FIT file button (a tap,
 * which a share sheet needs) can still hand it over.
 */
export async function stashFit(path: string, bytes: Uint8Array, now = Date.now()): Promise<boolean> {
  const db = await open()
  if (!db) {
    inMemory.set(path, bytes.slice())
    return false
  }
  try {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    store.put({ path, bytes: bytes.slice(), at: now } satisfies Kept)
    const old = store.index('at').getAllKeys(IDBKeyRange.upperBound(now - KEEP_MS))
    old.onsuccess = () => {
      for (const key of old.result) store.delete(key)
    }
    await done(tx)
    inMemory.delete(path)
    return true
  } catch {
    // storage full or refused: held for this page visit, then this ride can't go to Strava, or be saved again, from here
    inMemory.set(path, bytes.slice())
    return false
  }
}

export async function stashedFit(path: string): Promise<Uint8Array | null> {
  const held = inMemory.get(path)
  if (held) return held
  const db = await open()
  if (!db) return null
  try {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(path)
    await done(req)
    const k = req.result as Kept | undefined
    return k?.bytes ?? null
  } catch {
    return null
  }
}

/** Whether this browser still has a ride's file (the 30-day offer after connecting lists only those it can send). */
export async function hasStashedFit(path: string): Promise<boolean> {
  if (inMemory.has(path)) return true
  const db = await open()
  if (!db) return false
  try {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).count(path)
    await done(req)
    return req.result > 0
  } catch {
    return false
  }
}

export async function dropStashedFit(path: string): Promise<void> {
  inMemory.delete(path)
  const db = await open()
  if (!db) return
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(path)
    await done(tx)
  } catch {
    // it goes with the rest after 30 days
  }
}
