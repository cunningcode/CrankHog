// Full backup / restore of the local database as a zip (fflate). Typed-array
// streams are stored as base64 so the round trip is lossless.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { RideStreams } from '@core/ride/streams'
import { completeActivity, db, type OtherActivity } from './db'
import { adoptLegacyPlanWorkouts } from './legacy-plan'

export const BACKUP_FORMAT = 'crankhog-backup'
// 2: plans, the calendar, other sports and days off. An older app refuses a
// newer backup rather than silently leaving those out.
// 3: multisport: run, swim and other session workouts, and activities that
// say where they came from (FIT, intervals.icu, entered by hand).
export const BACKUP_VERSION = 3

type TypedKey = Exclude<keyof RideStreams, 'rideId' | 'length'>
const TYPED: Record<TypedKey, 'f64' | 'f32' | 'u16' | 'u32'> = {
  ts: 'f64',
  power: 'f32',
  cadence: 'f32',
  hr: 'f32',
  speed: 'f32',
  distance: 'f32',
  altitude: 'f32',
  grade: 'f32',
  targetW: 'f32',
  lrBalance: 'f32',
  coreTemp: 'f32',
  skinTemp: 'f32',
  smo2: 'f32',
  lap: 'u16',
  rr: 'f32',
  rrOffsets: 'u32',
  lat: 'f64',
  lon: 'f64',
}

const b64 = (u8: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000))
  return btoa(s)
}
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

// Tables with typed arrays inside rows (routes, route rides) go through this
// JSON encoding: each typed array becomes { __ta: 'Float32Array', b64: '…' }.
const TYPED_ARRAYS = { Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array } as const
type TypedName = keyof typeof TYPED_ARRAYS

export function typedReplacer(_key: string, v: unknown): unknown {
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
    return { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }
  }
  return v
}

export function typedReviver(_key: string, v: unknown): unknown {
  if (v && typeof v === 'object' && '__ta' in v && 'b64' in v) {
    const { __ta, b64: data } = v as { __ta: string; b64: string }
    const C = TYPED_ARRAYS[__ta as TypedName]
    if (C && typeof data === 'string') {
      const copy = new Uint8Array(unb64(data)) // own, aligned ArrayBuffer
      return new C(copy.buffer)
    }
  }
  return v
}

export function encodeStreams(s: RideStreams): Record<string, unknown> {
  const out: Record<string, unknown> = { rideId: s.rideId, length: s.length }
  for (const k of Object.keys(TYPED) as TypedKey[]) {
    const arr = s[k] as ArrayBufferView | undefined
    if (!arr) continue // optional columns (positions) only exist on some rides
    out[k] = b64(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength))
  }
  return out
}

export function decodeStreams(o: Record<string, unknown>): RideStreams {
  const s = { rideId: String(o.rideId), length: Number(o.length) } as RideStreams
  for (const [k, t] of Object.entries(TYPED) as [TypedKey, string][]) {
    if (o[k] === undefined && (k === 'lat' || k === 'lon')) continue
    const bytes = unb64(String(o[k] ?? ''))
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    ;(s as unknown as Record<string, ArrayBufferView>)[k] =
      t === 'f64' ? new Float64Array(buf) : t === 'f32' ? new Float32Array(buf) : t === 'u16' ? new Uint16Array(buf) : new Uint32Array(buf)
  }
  return s
}

export async function createBackup(): Promise<Uint8Array> {
  const d = db()
  const [rides, streams, workouts, ftpHistory, profile, kv, routes, routeRides, journeys, schedule, plans, activities, dayMarks, sessionWorkouts] = await Promise.all([
    d.rides.toArray(),
    d.rideStreams.toArray(),
    d.workouts.toArray(),
    d.ftpHistory.toArray(),
    d.profile.toArray(),
    d.kv.toArray(),
    d.routes.toArray(),
    d.routeRides.toArray(),
    d.journeys.toArray(),
    d.schedule.toArray(),
    d.plans.toArray(),
    d.activities.toArray(),
    d.dayMarks.toArray(),
    d.sessionWorkouts.toArray(),
  ])
  const files: Zippable = {
    'manifest.json': strToU8(JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: Date.now(), counts: { rides: rides.length, workouts: workouts.length, routes: routes.length } })),
    'rides.json': strToU8(JSON.stringify(rides)),
    'workouts.json': strToU8(JSON.stringify(workouts)),
    'ftpHistory.json': strToU8(JSON.stringify(ftpHistory)),
    'profile.json': strToU8(JSON.stringify(profile)),
    'kv.json': strToU8(JSON.stringify(kv)),
    'routes.json': strToU8(JSON.stringify(routes, typedReplacer)),
    'routeRides.json': strToU8(JSON.stringify(routeRides, typedReplacer)),
    'journeys.json': strToU8(JSON.stringify(journeys)),
    'schedule.json': strToU8(JSON.stringify(schedule)),
    'plans.json': strToU8(JSON.stringify(plans)),
    'activities.json': strToU8(JSON.stringify(activities)),
    'dayMarks.json': strToU8(JSON.stringify(dayMarks)),
    'sessionWorkouts.json': strToU8(JSON.stringify(sessionWorkouts)),
  }
  for (const s of streams) files[`streams/${s.rideId}.json`] = strToU8(JSON.stringify(encodeStreams(s)))
  return zipSync(files, { level: 6 })
}

export interface RestoreResult {
  rides: number
  workouts: number
  ftpEntries: number
  routes: number
}

/** Merges a backup into the database (existing ids are overwritten, nothing is deleted). */
export async function restoreBackup(zip: Uint8Array): Promise<RestoreResult> {
  const files = unzipSync(zip)
  const json = <T>(name: string, fallback: T): T => (files[name] ? (JSON.parse(strFromU8(files[name]!)) as T) : fallback)
  // Backups made before routes existed simply have no route files.
  const typedJson = <T>(name: string, fallback: T): T => (files[name] ? (JSON.parse(strFromU8(files[name]!), typedReviver) as T) : fallback)
  const manifest = json<{ format?: string; version?: number }>('manifest.json', {})
  if (manifest.format !== BACKUP_FORMAT) throw new Error('This is not a CrankHog backup')
  if ((manifest.version ?? 0) > BACKUP_VERSION) throw new Error('This backup was made by a newer CrankHog')

  const d = db()
  const rides = json<unknown[]>('rides.json', [])
  const workouts = json<unknown[]>('workouts.json', [])
  const ftpHistory = json<unknown[]>('ftpHistory.json', [])
  const profile = json<unknown[]>('profile.json', [])
  const kv = json<unknown[]>('kv.json', [])
  const routes = typedJson<unknown[]>('routes.json', [])
  const routeRides = typedJson<unknown[]>('routeRides.json', [])
  const journeys = json<unknown[]>('journeys.json', [])
  // backups from before the schedule have none
  const schedule = json<unknown[]>('schedule.json', [])
  const plans = json<unknown[]>('plans.json', [])
  // activities from a version 2 backup get the source and group the v6 upgrade gives them
  // Garmin Connect's rows stay out: they come from the rider's Garmin connection (read again from the account while
  // it's connected), and a restore must never bring back what a disconnect deleted
  const activities = json<OtherActivity[]>('activities.json', []).map(completeActivity).filter((a) => a.source !== 'garmin')
  const dayMarks = json<unknown[]>('dayMarks.json', [])
  // backups from before multisport have no session workouts
  const sessionWorkouts = json<unknown[]>('sessionWorkouts.json', [])
  const streams = Object.keys(files)
    .filter((n) => n.startsWith('streams/') && n.endsWith('.json'))
    .map((n) => decodeStreams(JSON.parse(strFromU8(files[n]!)) as Record<string, unknown>))

  await d.transaction('rw', [d.rides, d.rideStreams, d.workouts, d.ftpHistory, d.profile, d.kv, d.routes, d.routeRides, d.journeys, d.schedule, d.plans, d.activities, d.dayMarks, d.sessionWorkouts, d.rideScores], async () => {
    await d.rides.bulkPut(rides as never[])
    // restored rides are scored again from their streams (the scores are never backed up)
    await d.rideScores.bulkDelete((rides as { id: string }[]).map((r) => r.id))
    await d.rideStreams.bulkPut(streams)
    await d.workouts.bulkPut(workouts as never[])
    await d.ftpHistory.bulkPut(ftpHistory as never[])
    await d.profile.bulkPut(profile as never[])
    await d.kv.bulkPut(kv as never[])
    await d.routes.bulkPut(routes as never[])
    await d.routeRides.bulkPut(routeRides as never[])
    await d.journeys.bulkPut(journeys as never[])
    await d.schedule.bulkPut(schedule as never[])
    await d.plans.bulkPut(plans as never[])
    await d.activities.bulkPut(activities)
    await d.dayMarks.bulkPut(dayMarks as never[])
    await d.sessionWorkouts.bulkPut(sessionWorkouts as never[])
    // a 0.6.4 backup brings back the old Training plan folder
    await adoptLegacyPlanWorkouts(d.workouts, d.plans)
  })
  return { rides: rides.length, workouts: workouts.length, ftpEntries: ftpHistory.length, routes: routes.length }
}
