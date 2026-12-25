// IndexedDB (via Dexie). The main window is the only connection owner, so
// schema upgrades never block on another open tab/window.
import Dexie, { type EntityTable } from 'dexie'
import type { RideStreams } from '@core/ride/streams'
import type { RideSummary } from '@core/ride/types'
import type { Workout } from '@core/workout/model'
import type { Journey } from '@core/journeys/progress'
import type { ScheduledWorkout } from '@core/workout/schedule'
import type { DayMark, TrainingPlan } from '@core/workout/plan'
import type { StoredRoute, StoredRouteRide } from '../routes/route-codec'
import { adoptLegacyPlanWorkouts } from './legacy-plan'
import type { SessionWorkout } from '@core/multisport/model'
import { groupOfFitSport, type SportGroup } from '@core/sport/group'
import type { Effort } from '@core/sport/load'
import type { GarminExtras } from '@core/sport/garmin-activity'
import type { SyncEntry } from '@core/cloud/plan'
import type { RideScoreRow } from '@core/progression/ride-score'
import { profileDbName } from '../platform/web-profiles'

export interface StoredWorkout {
  id: string
  name: string
  source: Workout['source']
  tags: string[]
  durationS: number
  tss: number | null
  favorite: boolean
  /** Position in the Training plan (1, 2, 3…), for workouts filed there. */
  planOrder?: number
  json: Workout
  createdAt: number
  updatedAt: number
}

export interface FtpEntry {
  id?: number
  /** Epoch ms the FTP became effective. */
  date: number
  ftpW: number
  source: 'test-20min' | 'test-ramp' | 'test-8min' | 'test-kolie' | 'manual' | 'estimate'
  rideId?: string
  basisW?: number
  weightKg?: number
  notes?: string
}

export interface ProfileEntry {
  id?: number
  /** Effective from (epoch ms). The latest entry at or before a date applies. */
  from: number
  /** Unset until the rider enters one (older versions stored the 75 kg default here). */
  weightKg?: number
  lthr?: number
  maxHr?: number
  restHr?: number
  cpW?: number
  wPrimeJ?: number
  /** Threshold run pace, seconds per km: for the time and load of run sessions. */
  runThresholdPaceSPerKm?: number
  /** Critical swim speed as a pace, seconds per 100 m: for swim sessions. */
  swimCssSPer100m?: number
  /** The 200 and 400 time trials CSS was worked out from (seconds, swum in metres or yards), shown beside it while they still give it. */
  swimCssTest?: { t200S: number; t400S: number; unit: 'm' | 'yd' }
  heightCm?: number
  birthYear?: number
  /** YYYY-MM-DD, optional: only sets Hogbucks' starting heart-rate zones (core/hogbucks/zones.ts), with `birthYear` kept in step. */
  birthDate?: string
  /** Which W/kg rider standards the power skills chart ranks against. */
  sex?: 'female' | 'male'
}

/**
 * Where an activity came from: a FIT file imported, intervals.icu, entered by hand, or Garmin Connect
 * (src/core/sport/garmin-activity.ts). Rows from before 1.1 have none and came from a FIT file.
 */
export type ActivitySource = 'fit' | 'intervals' | 'manual' | 'garmin'

/**
 * An activity that isn't a ride in the history: a run, a swim, a squash game,
 * a gym session, or an outdoor ride synced from intervals.icu or Garmin Connect. A summary for
 * the calendar, weekly volume, fitness and the coach chat; never seen by
 * the power curve or FTP.
 */
export interface OtherActivity {
  id: string
  startedAt: number
  /** FIT sport: "running", "swimming", "racket"… (an intervals.icu activity keeps its type, "TrailRun"). */
  sport: string
  subSport: string | null
  name: string
  movingS: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  /** hrTSS (src/core/metrics/hr-load.ts), so it adds up with ride TSS. */
  hrLoad: number | null
  /** Garmin's Training Effect, when the file carries it. */
  trainingEffect: { aerobic: number; anaerobic: number | null } | null
  /** Garmin's own training load, when the file carries it. */
  garminLoad: number | null
  device: string | null
  /** The FIT file it came from (FIT imports only). */
  fileName?: string
  /** Missing on rows from before 1.1: those came from FIT files. */
  source?: ActivitySource
  /** Ride, Run, Swim or Other. Missing on rows from before 1.1: worked out from the sport (activityGroup). */
  group?: SportGroup
  /** What the rider called it: "Squash", "Long run". */
  label?: string
  /** intervals.icu's training load. */
  icuLoad?: number | null
  /** The rider's own load, typed in or from the effort they picked. */
  manualLoad?: number | null
  effort?: Effort
  notes?: string
  /** The calendar entry it was typed in for, marking it done (plan/session-done.ts): a recording of the same session takes its place. */
  confirms?: string
  /** The intervals.icu activity id, once matched to one. */
  externalId?: string
  /** Garmin Connect's activity id, on a row Garmin Connect brought in (source 'garmin'). */
  garminId?: string
  /** A multisport leg's parent activity at Garmin, whose file holds the whole race. */
  garminParentId?: string
  /** Metres climbed, from intervals.icu (a past race's climbing tunes the crew race line; the year in review counts it). */
  climbM?: number | null
  /** Seconds start to finish, stops and all, from intervals.icu. */
  elapsedS?: number | null
  /**
   * From intervals.icu, on rows synced since CrankHog kept them: average and normalized watts, its eFTP as of a ride,
   * and whether it was ridden on a trainer.
   */
  avgW?: number | null
  npW?: number | null
  eftpW?: number | null
  indoor?: boolean
  /**
   * From intervals.icu, on rows synced since Hogbucks: its time in each of its heart-rate zones with each zone's top in
   * bpm (`{ s, bpm }`, core/hogbucks/earn.ts readIcuZones), and the LTHR and max heart rate it used for this activity's
   * sport. What the activity's Hogbucks are paid by, and where the rider's zones can come from.
   */
  icuZones?: { s: number[]; bpm: number[] } | null
  icuLthr?: number | null
  icuMaxHr?: number | null
  /** Where intervals.icu got it ("GARMIN_CONNECT", "UPLOAD"…), on rows synced since December 2026 (core/sport/intervals-sources.ts). */
  icuSource?: string | null
  /**
   * The rest of what Garmin Connect sent (source 'garmin' only; core/sport/garmin-activity.ts GarminExtras): calories,
   * speed, cadence, steps, running dynamics, swim strokes, the seconds at each heart rate, and which detail files the
   * server keeps (never a position: the track stays in the rider's own storage).
   */
  garmin?: GarminExtras
}

export interface KvEntry {
  key: string
  value: unknown
}

/**
 * Cloud sync's memory of each record as it last synced (src/core/cloud/plan.ts),
 * plus a few '#'-kinded rows of its own (the pull cursor, the account). Never
 * synced and never in a backup: it describes this device's copy only.
 */
export type SyncStateRow = SyncEntry & {
  /** Files only (the iPhone's Documents): size and modified time, so unchanged files aren't read again. */
  size?: number
  mtimeMs?: number
}

/** A picture sent in the coach chat: a small JPEG, base64. The message names it by its id. */
export interface ChatPhotoRow {
  id: string
  data: string
}

export class CrankHogDb extends Dexie {
  rides!: EntityTable<RideSummary, 'id'>
  rideStreams!: EntityTable<RideStreams, 'rideId'>
  workouts!: EntityTable<StoredWorkout, 'id'>
  ftpHistory!: EntityTable<FtpEntry, 'id'>
  profile!: EntityTable<ProfileEntry, 'id'>
  kv!: EntityTable<KvEntry, 'key'>
  routes!: EntityTable<StoredRoute, 'id'>
  routeRides!: EntityTable<StoredRouteRide, 'rideId'>
  journeys!: EntityTable<Journey, 'id'>
  schedule!: EntityTable<ScheduledWorkout, 'id'>
  plans!: EntityTable<TrainingPlan, 'id'>
  activities!: EntityTable<OtherActivity, 'id'>
  dayMarks!: EntityTable<DayMark, 'id'>
  sessionWorkouts!: EntityTable<SessionWorkout, 'id'>
  syncState!: EntityTable<SyncStateRow, 'id'>
  rideScores!: EntityTable<RideScoreRow, 'rideId'>
  chatPhotos!: EntityTable<ChatPhotoRow, 'id'>

  // The database name keeps the old brand for the same reason the app://
  // origin does (app-protocol.ts): renaming it would orphan every ride ever
  // recorded. Users never see it. Do not 'tidy' this.
  constructor(name = 'freegaz') {
    super(name)
    this.version(1).stores({
      rides: 'id, startedAt, kind, simulated, workoutId',
      rideStreams: 'rideId',
      workouts: 'id, name, source, updatedAt, favorite, *tags',
      ftpHistory: '++id, date, source',
      profile: '++id, from',
      kv: 'key',
    })
    // v2: the route library (points packed, see routes/route-codec.ts) and
    // the rides on each route, for Challenge ghosts.
    this.version(2).stores({
      routes: 'id, name, importedAt',
      routeRides: 'rideId, routeId, startedAt',
    })
    // v3: journeys in progress (grand journeys and imported routes; drops are one-offs)
    this.version(3).stores({
      journeys: 'id, courseId, updatedAt',
    })
    // v4: workouts scheduled on calendar days (src/core/workout/schedule.ts)
    this.version(4).stores({
      schedule: 'id, date, source',
    })
    // v5: named training plans, other sports from FIT files, and events and days off.
    // The old Training plan folder becomes a plan, in the same transaction.
    this.version(5)
      .stores({
        plans: 'id, updatedAt',
        activities: 'id, startedAt, sport',
        dayMarks: 'id, date, kind',
      })
      .upgrade(async (tx) => {
        await adoptLegacyPlanWorkouts(tx.table('workouts'), tx.table('plans'))
      })
    // v6: multisport. Activities say where they came from and which sport
    // group they count in; run, swim and other sessions get a library.
    this.version(6)
      .stores({
        activities: 'id, startedAt, sport, source, externalId',
        sessionWorkouts: 'id, sport, name, updatedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table<OtherActivity, string>('activities')
          .toCollection()
          .modify((a) => {
            Object.assign(a, completeActivity(a))
          })
      })
    // v7: cloud sync's state (src/renderer/src/cloud). Added alongside; nothing else changes.
    this.version(7).stores({
      syncState: 'id, kind',
    })
    // v8: each ride's progression score (src/core/progression/ride-score.ts).
    // A derived cache, rebuilt from rideStreams when missing or stale, so it
    // is never backed up or synced, and needs no upgrade.
    this.version(8).stores({
      rideScores: 'rideId',
    })
    // v9: pictures sent in the coach chat (ai/chat-photos.ts). On this device
    // only: never synced and never in a backup.
    this.version(9).stores({
      chatPhotos: 'id',
    })
  }
}

/** Fills in what a pre-1.1 activity lacks: it came from a FIT file, and its group follows its sport. Used by the upgrade and by restoring an older backup. */
export function completeActivity<T extends OtherActivity>(a: T): T {
  return { ...a, source: a.source ?? 'fit', group: a.group ?? groupOfFitSport(a.sport, a.subSport) }
}

let instance: CrankHogDb | null = null

/** The open profile's database: `freegaz` but for a second profile in the web or iPhone app (platform/web-profiles.ts). */
export function db(): CrankHogDb {
  instance ??= new CrankHogDb(profileDbName())
  return instance
}

/** Ask Chromium not to evict our data under storage pressure. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
