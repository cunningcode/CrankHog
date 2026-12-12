// The route library: CrankHog's built-in demo routes, the shared tracks of
// Ride with others (OpenBikeNet), plus whatever the rider imports (GPX /
// TCX), and the rides on each route that a Challenge can race.
import { applyPrep, type RoutePrep } from '@core/journeys/prep'
import type { RideRecord } from '@core/ride/recorder'
import { isLoopRoute } from '@core/ride/route-course'
import { ghostFromDistances, recordedPaceGhost } from '@core/ride/route-ghost'
import type { RideSummary } from '@core/ride/types'
import type { Route, RouteSource } from '@core/routes/model'
import type { GhostSample, RouteMode } from '@core/routes/player'
import { buildRoute, routeFromFile } from '@core/routes/route'
import { demoRoutes } from '@core/routes/synthetic'
import { sharedTrackForRoute, sharedTrackRoutes } from '@core/openbikenet/tracks'
import { db } from '../db/db'
import { routeThumb, toStoredRoute, unpackPoints, type RouteThumb, type StoredRoute, type StoredRouteRide } from './route-codec'

/** What the library shows for a route, without building its profile. */
export interface RouteEntry {
  id: string
  name: string
  source: RouteSource
  builtin: boolean
  /** A shared track others can ride too: its OpenBikeNet route ID. */
  sharedTrack: string | null
  distanceM: number
  elevationGainM: number
  maxGradePct: number
  /** The file had timestamps: Steady rides its recorded pace. */
  hasTimes: boolean
  /** Ends where it starts, so it can be ridden for laps. */
  loop: boolean
  thumb: RouteThumb
  importedAt: number | null
  fileName?: string
  /** A crew race's course, saved from the race: public, so the real map may show it (`realMapAllowed`). */
  public: boolean
}

/** A previous ride on a route, as a Challenge ghost candidate. */
export interface RouteRideEntry {
  rideId: string
  startedAt: number
  name: string
  mode: RouteMode
  laps: number
  /** Moving time to the finish, s; null when the ride stopped short of it. */
  finishS: number | null
  movingS: number
  distanceM: number
  avgPower: number | null
  simulated: boolean
}

/** Import files bigger than this are refused before parsing (a 3-hour 1 Hz GPX is about 2 MB). */
export const MAX_ROUTE_FILE_BYTES = 50 * 1024 * 1024
export const ROUTE_FILE_EXTENSIONS = ['.gpx', '.tcx'] as const

let builtins: Route[] | null = null
/** Rebuilt routes by id, valid while the stored row keeps its import time and prep (a re-import, a restore or a new prep invalidates it). */
const cache = new Map<string, { importedAt: number; prepAt: number | null; route: Route }>()

/** The demo routes and the shared tracks, built once. */
export function builtinRoutes(): Route[] {
  builtins ??= [...demoRoutes(), ...sharedTrackRoutes()]
  return builtins
}

export const isBuiltinRoute = (id: string): boolean => builtinRoutes().some((r) => r.id === id)

/** Shared tracks are for Ride with others, which needs the Mac app: the web app and iPhone don't offer them. */
export const offeredHere = (r: RouteEntry): boolean => r.sharedTrack === null || !__CRANKHOG_WEB__

/** Built-ins first, then imports, newest first. */
export async function listRoutes(): Promise<RouteEntry[]> {
  const stored = await db().routes.orderBy('importedAt').reverse().toArray()
  return [...builtinRoutes().map(builtinEntry), ...stored.map(storedEntry)]
}

/** The full route (profile rebuilt from the stored points), or null if it's gone. */
export async function loadRoute(id: string): Promise<Route | null> {
  const builtin = builtinRoutes().find((r) => r.id === id)
  if (builtin) return builtin
  const row = await db().routes.get(id)
  if (!row) {
    cache.delete(id)
    return null
  }
  const hit = cache.get(id)
  const prepAt = row.prep?.at ?? null
  if (hit && hit.importedAt === row.importedAt && hit.prepAt === prepAt) return asStored(hit.route, row)
  // with the prep's heights where the file's were wrong or missing (its id stays the hash of the file's own)
  const route = asStored(buildRoute(applyPrep(unpackPoints(row.points), row.prep), { id: row.id, name: row.name, source: row.source }), row)
  cache.set(id, { importedAt: row.importedAt, prepAt, route })
  return route
}

/** The built route with its row's name and public mark, which can change after it's built (a rename, a save from a race). */
function asStored(route: Route, row: StoredRoute): Route {
  const isPublic = row.public === true
  if (route.name === row.name && (route.public === true) === isPublic) return route
  const out: Route = { ...route, name: row.name }
  if (isPublic) out.public = true
  else delete out.public
  return out
}

/** An imported route's prep, if it has one yet. */
export async function routePrep(id: string): Promise<RoutePrep | null> {
  return (await db().routes.get(id))?.prep ?? null
}

/**
 * Keeps a route's prep with it, and its library summary (climbing, steepest, the thumbnail) from the heights the
 * prep gives. False when the route was deleted, or isn't the one the prep was worked out for.
 */
export async function saveRoutePrep(id: string, prep: RoutePrep, pointCount: number): Promise<boolean> {
  const saved = await db().transaction('rw', db().routes, async () => {
    const row = await db().routes.get(id)
    if (!row || row.points.n !== pointCount) return false
    const route = buildRoute(applyPrep(unpackPoints(row.points), prep), { id: row.id, name: row.name, source: row.source })
    await db().routes.update(id, {
      prep,
      elevationGainM: route.elevationGainM,
      elevationLossM: route.elevationLossM,
      maxGradePct: route.maxGradePct,
      minGradePct: route.minGradePct,
      thumb: routeThumb(route.profile),
    })
    return true
  })
  cache.delete(id)
  return saved
}

const added = new Set<() => void>()

/**
 * Calls `fn` after a route is added to the library (an import, a race course saved), or one already there is marked
 * public (a race's course saved again): either can make a route one the real map may show. Returns the unsubscribe.
 */
export function onRouteAdded(fn: () => void): () => void {
  added.add(fn)
  return () => added.delete(fn)
}

export interface ImportResult {
  route: Route
  /** The same track was already in the library (routes are identified by their geometry). */
  duplicate: boolean
}

/**
 * Parses and stores a GPX or TCX file. Throws RouteImportError (a rider-facing message) for bad files. `public`: a
 * course published for anyone (a crew race's), marked so on the new route, or on the one already there with the same
 * road, since it's that course too.
 */
export async function importRouteFile(fileName: string, content: string | Uint8Array, opts: { public?: boolean } = {}): Promise<ImportResult> {
  const size = typeof content === 'string' ? content.length : content.byteLength
  if (size > MAX_ROUTE_FILE_BYTES) throw new Error(`${fileName} is too big to be a route (over ${MAX_ROUTE_FILE_BYTES / 1024 / 1024} MB).`)
  const parsed = routeFromFile(content, { fileName })
  const existing = await loadRoute(parsed.id)
  if (existing) {
    if (!opts.public || existing.public || isBuiltinRoute(existing.id)) return { route: existing, duplicate: true }
    await db().routes.update(existing.id, { public: true })
    for (const fn of added) fn()
    return { route: { ...existing, public: true }, duplicate: true }
  }
  const route: Route = opts.public ? { ...parsed, public: true } : parsed
  const row = toStoredRoute(route, { fileName, importedAt: Date.now() })
  await db().routes.put(row)
  cache.set(route.id, { importedAt: row.importedAt, prepAt: null, route })
  for (const fn of added) fn()
  return { route, duplicate: false }
}

export async function renameRoute(id: string, name: string): Promise<void> {
  const trimmed = name.trim().slice(0, 120)
  if (!trimmed || isBuiltinRoute(id)) return
  await db().routes.update(id, { name: trimmed })
}

/** Removes an imported route and its ride index (the rides themselves stay in History). */
export async function deleteRoute(id: string): Promise<void> {
  if (isBuiltinRoute(id)) throw new Error('Built-in routes cannot be deleted.')
  await db().transaction('rw', db().routes, db().routeRides, async () => {
    await db().routes.delete(id)
    await db().routeRides.where('routeId').equals(id).delete()
  })
  cache.delete(id)
}

// ---- rides on a route --------------------------------------------------------

/** Links a ride that is starting to its route (so even a crash-recovered ride can be raced later). */
export async function noteRouteRide(row: Omit<StoredRouteRide, 'dist' | 'finishS'>): Promise<void> {
  await db().routeRides.put({ ...row, finishS: null, dist: null })
}

/**
 * Stores the ghost of a finished route ride: the cumulative distance of its
 * records, cut where the route was completed.
 */
export async function saveRouteRideGhost(rideId: string, records: readonly RideRecord[], finish: { finishS: number | null; totalM: number }): Promise<void> {
  const row = await db().routeRides.get(rideId)
  if (!row) return
  const dist = ghostDistances(Float32Array.from(records, (r) => r.distance), finish.totalM)
  await db().routeRides.put({ ...row, finishS: finish.finishS, dist })
}

/**
 * Previous rides on a route that still exist in History, fastest finish
 * first, then unfinished ones, newest first. Index rows whose ride was
 * discarded or deleted are skipped.
 */
export async function routeRides(routeId: string): Promise<RouteRideEntry[]> {
  const rows = await db().routeRides.where('routeId').equals(routeId).toArray()
  const rides = await db().rides.bulkGet(rows.map((r) => r.rideId))
  const out: RouteRideEntry[] = []
  rows.forEach((row, i) => {
    const ride = rides[i]
    if (ride) out.push(rideEntry(row, ride))
  })
  return out.sort((a, b) => (a.finishS ?? Infinity) - (b.finishS ?? Infinity) || b.startedAt - a.startedAt)
}

/** A previous ride's ghost: its stored distances, or, for a ride recovered after a crash, its recorded streams. */
export async function loadGhost(rideId: string): Promise<GhostSample[] | null> {
  const row = await db().routeRides.get(rideId)
  if (!row) return null
  let dist = row.dist
  if (!dist) {
    const streams = await db().rideStreams.get(rideId)
    if (!streams) return null
    const route = await loadRoute(row.routeId)
    dist = ghostDistances(streams.distance, route ? route.distanceM * row.laps : Number.POSITIVE_INFINITY)
  }
  const ghost = ghostFromDistances(dist)
  return ghost.length >= 2 && ghost[ghost.length - 1]!.distM > 0 ? ghost : null
}

/** The route's own recorded pace as a ghost (timed routes only). */
export function recordedGhost(route: Route, laps = 1): GhostSample[] | null {
  return recordedPaceGhost(route.profile, laps)
}

/** Per-second distance, cut after the first second that reaches `untilM`. */
function ghostDistances(distance: ArrayLike<number>, untilM: number): Float32Array {
  let end = distance.length
  for (let k = 0; k < distance.length; k++) {
    if (distance[k]! >= untilM - 1e-3) {
      end = k + 1
      break
    }
  }
  return Float32Array.from({ length: end }, (_, k) => distance[k]!)
}

function rideEntry(row: StoredRouteRide, ride: RideSummary): RouteRideEntry {
  return {
    rideId: row.rideId,
    startedAt: ride.startedAt,
    name: ride.name,
    mode: row.mode,
    laps: row.laps,
    finishS: row.finishS,
    movingS: ride.movingS,
    distanceM: ride.distanceM,
    avgPower: ride.avgPower,
    simulated: ride.simulated,
  }
}

function builtinEntry(r: Route): RouteEntry {
  return {
    id: r.id,
    name: r.name,
    source: r.source,
    builtin: true,
    sharedTrack: sharedTrackForRoute(r.id)?.obnId ?? null,
    distanceM: r.distanceM,
    elevationGainM: r.elevationGainM,
    maxGradePct: r.maxGradePct,
    hasTimes: r.hasTimes,
    loop: isLoopRoute(r),
    thumb: routeThumb(r.profile),
    importedAt: null,
    public: false,
  }
}

function storedEntry(r: StoredRoute): RouteEntry {
  const e: RouteEntry = {
    id: r.id,
    name: r.name,
    source: r.source,
    builtin: false,
    sharedTrack: null,
    distanceM: r.distanceM,
    elevationGainM: r.elevationGainM,
    maxGradePct: r.maxGradePct,
    hasTimes: r.hasTimes,
    loop: r.loop,
    thumb: r.thumb,
    importedAt: r.importedAt,
    public: r.public === true,
  }
  if (r.fileName) e.fileName = r.fileName
  return e
}
