// Persistent ride types (stored in IndexedDB by the renderer).
import type { RideExtras } from '../community/extras'

export type RideKind = 'free' | 'workout' | 'route' | 'ftp-test'

/** Athlete values snapshotted at ride start so history never gets rewritten. */
export interface AthleteSnapshot {
  ftpW: number
  /** The FTP is the app's stand-in (the rider has set none): nothing a friend sends is paced by it as if it were theirs. */
  ftpDefault?: boolean
  weightKg: number
  lthr?: number
  maxHr?: number
  restHr?: number
  cpW?: number
  wPrimeJ?: number
}

export interface LapRow {
  index: number
  startIndex: number
  endIndex: number
  durationS: number
  label?: string
  avgPower: number | null
  maxPower: number | null
  np: number | null
  avgHr: number | null
  maxHr: number | null
  avgCadence: number | null
  maxCadence: number | null
  distanceM: number
  kj: number
  targetW: number | null
}

export interface RideSummary {
  id: string
  name: string
  kind: RideKind
  /** Simulator / time-warp rides never reach Strava, PMC or FTP auto-save. */
  simulated: boolean
  startedAt: number
  endedAt: number
  elapsedS: number
  movingS: number
  distanceM: number
  elevationGainM: number | null
  avgPower: number | null
  maxPower: number | null
  np: number | null
  intensityFactor: number | null
  tss: number | null
  kj: number
  vi: number | null
  wkg: number | null
  avgHr: number | null
  maxHr: number | null
  avgCadence: number | null
  maxCadence: number | null
  avgSpeed: number | null
  maxSpeed: number | null
  ef: number | null
  decouplingPct: number | null
  powerZonesS: number[]
  hrZonesS: number[]
  mmp: { durationS: number; watts: number }[]
  laps: LapRow[]
  athlete: AthleteSnapshot
  workoutId?: string
  workoutName?: string
  /** Copy of the workout as ridden (JSON), so history survives edits. */
  workoutJson?: string
  ftpTest?: { protocol: string; ftpW: number; basisW: number; valid: boolean; problems: string[]; applied: boolean }
  rpe?: number
  feel?: 1 | 2 | 3 | 4 | 5
  notes?: string
  /** Imported from a FIT file (Garmin, Wahoo, another app): not re-exported or uploaded. */
  imported?: { fileName: string; device?: string }
  /**
   * intervals.icu's training load for a ride with no power (so no TSS), from the same ride synced there (heart rate,
   * say): fitness counts it in place of the TSS it doesn't have (core/sport/daily-load.ts).
   */
  icuLoad?: number | null
  /** AI post-ride debrief (markdown), cached once generated. */
  debrief?: string
  /** What only the ride could see: its journey, Sir Loin's race, bridges, climbs, the coach's shout-out (core/community/extras.ts). */
  extras?: RideExtras
  fit?: { fileName: string; path?: string; bytes: number }
  uploads?: {
    strava?: { status: 'queued' | 'uploading' | 'done' | 'error' | 'skipped'; activityId?: string; error?: string; at?: number }
    intervals?: { status: 'queued' | 'uploading' | 'done' | 'error' | 'skipped'; activityId?: string; error?: string; at?: number }
  }
  recovered?: boolean
  createdAt: number
  updatedAt: number
}
