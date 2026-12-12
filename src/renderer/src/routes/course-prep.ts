// Course prep for the rider's saved routes (src/core/journeys/prep.ts): the
// map's bridges, water and towns along a route, and its heights checked
// against the terrain, worked out once and kept with the route, so it syncs.
//
// Reading the tiles along a route tells the map's hosts where it is, so it
// only runs where the real map is allowed for that route (Settings → Journeys
// → Real map): a crew race's course, which is public, unless the map is off;
// the rider's own imported route only under "For my imported routes too".
// Changing the setting stops a prep under way at once, as does starting a
// ride (the work is on the page's thread: it waits for the ride to end).
// Offline, or if anything fails, the route rides as it always has and is tried
// again later, less often each time: at the next start, when the device is back
// online, after a sync, or when the setting changes.
import { gunzipSync } from 'fflate'
import { terrariumToHeights } from '@core/journeys/carve'
import { decodeTile } from '@core/journeys/mvt'
import { courseTiles, emptyCourseMap, finishPrep, planPrep, readCourseTile, terrainPositions, terrainSampler, terrainTiles, PREP_VERSION, ROAD_ZOOM, TERRAIN_ZOOM, type RoutePrep, type TileKey } from '@core/journeys/prep'
import { TERRAIN_TILES, VECTOR_TILEJSON } from '@shared/map-tiles'
import { db } from '../db/db'
import { afterEachSync } from '../cloud/runtime'
import { realMapAllowed } from '../features/ride/ride-views'
import { rideStore } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { unpackPoints, type StoredRoute } from './route-codec'
import { onRouteAdded, saveRoutePrep } from './routes-repo'

type RealMap = Parameters<typeof realMapAllowed>[0]

/** Tiles fetched at once. */
const PARALLEL = 6
/** A tile that hasn't come whole in this long has stalled, ms. */
const FETCH_TIMEOUT_MS = 30_000
/** After a route's prep fails it waits this long before the next try, twice as long after each failure, ms. */
const RETRY_MS = 10 * 60_000
/** And after this many it isn't tried again until the app starts again. */
const MAX_TRIES = 3
/** A vector tile that would unpack to more than this is refused, bytes (they run to a few hundred KB). */
const MAX_TILE_BYTES = 16 * 1024 * 1024
/** After the app starts, the first look waits this long: the first screen comes first. */
const START_DELAY_MS = 8_000

/** Failures this session, by route, while the device was online (offline isn't the route's fault). */
const failures = new Map<string, { count: number; at: number }>()
/** Routes that need no look again under `settledFor` (prepared, a demo road, or not allowed by that setting), so a sweep after every sync doesn't read them all. */
const settled = new Set<string>()
let settledFor: RealMap | null = null
let running: Promise<void> | null = null
let again = false
/** The sweep under way's: aborted when Real map changes or a ride starts. */
let current: AbortController | null = null

const riding = () => rideStore.getState().active

/** Whether this route still wants its prep, and may have it. A prep from a newer version is as good as one from this. */
export function wantsPrep(row: Pick<StoredRoute, 'id' | 'source' | 'prep' | 'public'>, realMap: RealMap): boolean {
  if (row.source === 'synthetic' || (row.prep && row.prep.v >= PREP_VERSION)) return false
  return realMapAllowed(realMap, `route:${row.id}`, row.public === true)
}

/** Whether a route that failed may be tried again now: after RETRY_MS, doubling, and not after MAX_TRIES. */
export function retryDue(failed: { count: number; at: number } | undefined, now: number): boolean {
  if (!failed) return true
  return failed.count < MAX_TRIES && now - failed.at >= RETRY_MS * 2 ** (failed.count - 1)
}

/** Looks over the library and prepares what wants it, one route at a time; asked again while running, it goes round once more. */
export function prepRoutesSoon(): void {
  if (running) {
    again = true
    return
  }
  running = (async () => {
    do {
      again = false
      current = new AbortController()
      await sweep(current.signal)
      // stopped for a changed setting, it goes round again under the new one; stopped for a ride, it waits for the ride to end
    } while (again)
  })()
    .catch((e: unknown) => console.warn('[course prep]', e))
    .finally(() => {
      running = null
      current = null
    })
}

/** The sweep under way, if any, finished (for tests). */
export const coursePrepIdle = (): Promise<void> => running ?? Promise.resolve()

/** Stops what's under way: Real map changed, or a ride started. */
function stopNow(reason: string): void {
  current?.abort(new DOMException(reason, 'AbortError'))
}

async function sweep(signal: AbortSignal): Promise<void> {
  const realMap = settingsStore.getState().journeys.realMap
  if (realMap === 'off' || !navigator.onLine || riding()) return
  if (settledFor !== realMap) {
    settled.clear()
    settledFor = realMap
  }
  const ids = (await db().routes.toCollection().primaryKeys()) as string[]
  for (const id of ids) {
    if (signal.aborted || riding()) return
    if (settled.has(id)) continue
    const row = await db().routes.get(id)
    if (!row) continue
    if (!wantsPrep(row, realMap)) {
      settled.add(id)
      continue
    }
    if (!retryDue(failures.get(id), Date.now())) continue
    const allowed = () => !riding() && realMapAllowed(settingsStore.getState().journeys.realMap, `route:${row.id}`, row.public === true)
    try {
      const prep = await prepare(row, signal, allowed)
      if (signal.aborted) return
      if (await saveRoutePrep(id, prep, row.points.n)) settled.add(id)
      failures.delete(id)
    } catch (e) {
      if (signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return
      if (navigator.onLine) failures.set(id, { count: (failures.get(id)?.count ?? 0) + 1, at: Date.now() })
      console.warn(`[course prep] ${row.name}: not this time`, e)
    }
  }
}

/** Lets the page draw between the long stretches of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Reads the tiles along the route and works out its prep. Throws when a tile won't come, or when `allowed` stops being so. */
async function prepare(row: StoredRoute, signal: AbortSignal, allowed: () => boolean): Promise<RoutePrep> {
  const check = () => {
    signal.throwIfAborted()
    if (!allowed()) throw new DOMException('not allowed now', 'AbortError')
  }
  check()
  const points = unpackPoints(row.points)
  const template = await vectorTemplate(signal)
  const map = emptyCourseMap()
  await fetchAll(
    courseTiles(points),
    async (key, s) => {
      check()
      const bytes = await vectorTile(template, key, s)
      if (bytes) readCourseTile(key, decodeTile(bytes, key.z === ROAD_ZOOM ? ['transportation', 'transportation_name', 'water'] : ['place']), map)
    },
    signal,
  )
  await breathe()
  check()
  const plan = planPrep(points, map)
  const tiles = new Map<string, { size: number; heights: Float32Array }>()
  await fetchAll(
    terrainTiles(terrainPositions(plan)),
    async (key, s) => {
      check()
      tiles.set(`${key.x}/${key.y}`, await terrainTile(key, s))
    },
    signal,
  )
  await breathe()
  check()
  return finishPrep(
    plan,
    terrainSampler(TERRAIN_ZOOM, (x, y) => tiles.get(`${x}/${y}`)),
    Date.now(),
  )
}

/**
 * Runs `fn` over the keys, `parallel` at a time. The first failure empties the queue and aborts the rest under way
 * (the signal each gets), as does `signal`; it then rejects with that failure.
 */
export async function fetchAll<T>(keys: readonly T[], fn: (key: T, signal: AbortSignal) => Promise<void>, signal: AbortSignal, parallel = PARALLEL): Promise<void> {
  const inner = new AbortController()
  const stop = () => inner.abort(signal.reason)
  if (signal.aborted) stop()
  else signal.addEventListener('abort', stop, { once: true })
  const queue = [...keys]
  try {
    await Promise.all(
      Array.from({ length: Math.min(parallel, queue.length) }, async () => {
        while (queue.length) {
          inner.signal.throwIfAborted()
          const key = queue.shift()!
          try {
            await fn(key, inner.signal)
          } catch (e) {
            queue.length = 0
            if (!inner.signal.aborted) inner.abort(e)
            throw e
          }
        }
      }),
    )
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

/** A response's status and body, given up after FETCH_TIMEOUT_MS or when `signal` aborts. */
async function get<T>(url: string, signal: AbortSignal, body: (res: Response) => Promise<T>): Promise<{ status: number; ok: boolean; body: T | null }> {
  const ctl = new AbortController()
  const stop = () => ctl.abort(signal.reason)
  if (signal.aborted) stop()
  else signal.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(() => ctl.abort(new Error(`no answer in ${FETCH_TIMEOUT_MS / 1000} s: ${url}`)), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctl.signal })
    return { status: res.status, ok: res.ok, body: res.ok ? await body(res) : null }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}

let template: Promise<string> | null = null

/** The vector tiles' URL template for the map's current build, from its TileJSON (asked once a session), on the same host. */
function vectorTemplate(signal: AbortSignal): Promise<string> {
  template ??= (async () => {
    const res = await get(VECTOR_TILEJSON, signal, (r) => r.json() as Promise<{ tiles?: unknown[] }>)
    if (!res.ok) throw new Error(`no tile list (${res.status})`)
    const url = res.body?.tiles?.[0]
    if (typeof url !== 'string' || !sameOrigin(url, VECTOR_TILEJSON)) throw new Error('an odd tile list')
    return url
  })()
  template.catch(() => (template = null))
  return template
}

/** Whether a tile URL template is on the given URL's host (not merely starting with its name). */
export function sameOrigin(url: string, of: string): boolean {
  try {
    return new URL(url.replace(/[{}]/g, '')).origin === new URL(of).origin
  } catch {
    return false
  }
}

const tileUrl = (template: string, { z, x, y }: TileKey) => template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))

/** A vector tile's bytes; null where the map has none (the open sea). */
async function vectorTile(template: string, key: TileKey, signal: AbortSignal): Promise<Uint8Array | null> {
  const res = await get(tileUrl(template, key), signal, async (r) => new Uint8Array(await r.arrayBuffer()))
  if (res.status === 204 || res.status === 404) return null
  if (!res.ok || !res.body) throw new Error(`tile ${key.z}/${key.x}/${key.y}: ${res.status}`)
  return unpackTile(res.body)
}

/** A tile's bytes, unzipped when it came gzipped without saying so (the browser leaves that to us); never past MAX_TILE_BYTES. */
export function unpackTile(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  // gzip's last four bytes are the unpacked size
  const n = bytes.length
  const size = (bytes[n - 4]! | (bytes[n - 3]! << 8) | (bytes[n - 2]! << 16) | (bytes[n - 1]! << 24)) >>> 0
  if (size > MAX_TILE_BYTES) throw new Error(`tile too big unpacked (${size} bytes)`)
  return gunzipSync(bytes, { out: new Uint8Array(size) })
}

/** A terrain tile's heights, exactly as encoded (no colour management, nothing premultiplied: the tiles are opaque). */
async function terrainTile(key: TileKey, signal: AbortSignal): Promise<{ size: number; heights: Float32Array }> {
  const res = await get(tileUrl(TERRAIN_TILES, key), signal, (r) => r.blob())
  if (!res.ok || !res.body) throw new Error(`terrain ${key.z}/${key.x}/${key.y}: ${res.status}`)
  const bitmap = await createImageBitmap(res.body, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const size = bitmap.width
  const canvas = new OffscreenCanvas(size, bitmap.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || bitmap.height !== size) {
    bitmap.close()
    throw new Error('terrain tile not square')
  }
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const heights = new Float32Array(size * size)
  terrariumToHeights(ctx.getImageData(0, 0, size, size).data, heights)
  return { size, heights }
}

let started = false
let hookedSync = false

/**
 * Prepares saved routes in the background: soon after start, after each import or sync, back online, when Real map
 * changes and when a ride ends. Changing Real map, or starting a ride, stops what's under way.
 */
export function startCoursePrep(): () => void {
  started = true
  const first = window.setTimeout(prepRoutesSoon, START_DELAY_MS)
  const offAdded = onRouteAdded(() => {
    // a route deleted and imported again is the same id without its prep; one just marked public may have it now
    settled.clear()
    prepRoutesSoon()
  })
  const offSettings = settingsStore.subscribe((s, prev) => {
    if (s.journeys.realMap === prev.journeys.realMap) return
    stopNow('Real map changed')
    prepRoutesSoon()
  })
  const offRide = rideStore.subscribe((s, prev) => {
    if (s.active && !prev.active) stopNow('a ride started')
    else if (!s.active && prev.active) prepRoutesSoon()
  })
  const online = () => prepRoutesSoon()
  window.addEventListener('online', online)
  // sync's hooks can't be taken back: this one is added once and does nothing once stopped
  if (!hookedSync) {
    hookedSync = true
    afterEachSync(async () => {
      if (started) prepRoutesSoon()
    })
  }
  return () => {
    started = false
    window.clearTimeout(first)
    offAdded()
    offSettings()
    offRide()
    window.removeEventListener('online', online)
    stopNow('stopped')
  }
}

/** Forgets this session's failures and what's settled (for tests). */
export function resetCoursePrep(): void {
  failures.clear()
  settled.clear()
  settledFor = null
  template = null
}
