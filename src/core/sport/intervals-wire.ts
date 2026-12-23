// What intervals.icu's API sends, read and trimmed to what CrankHog uses:
// malformed rows dropped, every value bounded. The Mac app asks intervals.icu
// itself (src/main/integrations/intervals.ts); the web and iPhone apps ask
// through the rider's CrankHog account (src/cloud/intervals.ts). Both read the
// answers here, so an activity comes out the same whichever fetched it.

/** A planned ride from the athlete's intervals.icu calendar, trimmed to what CrankHog uses. */
export interface PlannedWorkoutEvent {
  id: string
  /** "2026-11-18T00:00:00", local to the athlete. */
  start_date_local: string
  name: string
  type: string | null
  /** The workout in intervals.icu's text format. */
  description: string | null
  /** The workout as a Zwift file, when intervals.icu could make one. */
  zwo: string | null
  /** The id the creator gave it; sessions CrankHog sent are "freegaz-plan-…". */
  external_id: string | null
  /** Planned seconds, as intervals.icu works it out. */
  moving_time: number | null
  icu_training_load: number | null
}

/** A completed activity from intervals.icu, trimmed to what the calendar uses. */
export interface IntervalsActivity {
  id: string
  /** "2026-11-18T07:12:00", local to the athlete. */
  start_date_local: string
  /** The same instant in UTC ("2026-11-18T15:12:00Z"), when given. */
  start_date: string | null
  /** "Run", "Swim", "Squash", "VirtualRide"… */
  type: string | null
  name: string
  /** Seconds. */
  moving_time: number
  /** Metres. */
  distance: number | null
  average_heartrate: number | null
  max_heartrate: number | null
  /** intervals.icu's training load: TSS from power, else from heart rate or pace. */
  icu_training_load: number | null
  /** Where intervals.icu got it: "GARMIN_CONNECT", "UPLOAD", "OAUTH_CLIENT"… */
  source: string | null
  /** The id the uploader gave it; CrankHog's own uploads are "freegaz-…". */
  external_id: string | null
  /** Metres climbed. */
  total_elevation_gain: number | null
  /** Seconds start to finish, stops and all. */
  elapsed_time: number | null
  /** Average watts, and intervals.icu's normalized power (its "weighted average"). */
  icu_average_watts: number | null
  icu_weighted_avg_watts: number | null
  /** intervals.icu's estimated FTP (eFTP) as of this activity: its power model over the rider's recent riding. */
  icu_rolling_ftp: number | null
  /** Ridden on a trainer (a virtual ride, say). */
  trainer: boolean
  /** Seconds in each of intervals.icu's heart-rate zones, and each zone's top in bpm (Hogbucks pays by them). */
  icu_hr_zone_times?: number[] | null
  icu_hr_zones?: number[] | null
  /** The LTHR and max heart rate intervals.icu used for this activity's sport. */
  lthr?: number | null
  athlete_max_hr?: number | null
}

/** A planned workout CrankHog sends to intervals.icu. */
export interface PlannedWorkoutOut {
  /** The local day, "2026-12-02". */
  date: string
  /** "Run", "Swim", "Ride", "Workout". */
  type: string
  name: string
  /** The steps in intervals.icu's workout text (without CrankHog's header lines). */
  description: string
  /** "freegaz-plan-<entry id>": CrankHog's mark, so an import from intervals.icu skips it. */
  externalId: string
  movingTimeS?: number | null
  load?: number | null
}

/** Longest calendar range one import may ask for. */
export const MAX_PLANNED_RANGE_DAYS = 92
export const DATE = /^\d{4}-\d{2}-\d{2}$/
/** Bounds on what is passed on from a third party. */
export const MAX_EVENTS = 400
export const MAX_ACTIVITIES = 1000
const MAX_TEXT = 20_000
const MAX_ZWO = 200_000

/** Throws unless both are dates, in order, and no further apart than one request may ask. */
export function checkRange(oldest: string, newest: string): void {
  if (!DATE.test(oldest) || !DATE.test(newest) || newest < oldest) throw new Error('Not a date range')
  if ((Date.parse(newest) - Date.parse(oldest)) / 86_400_000 > MAX_PLANNED_RANGE_DAYS) throw new Error(`The range is limited to ${MAX_PLANNED_RANGE_DAYS} days`)
}

/** The planned workouts in an answer from its calendar. `decode`: base64 as text, which main and the page each do their own way. */
export function readPlanned(res: unknown, decode: (b64: string) => string): PlannedWorkoutEvent[] {
  if (!Array.isArray(res)) throw new Error('intervals.icu returned something other than a list of events')
  return res.flatMap((e) => toPlanned(e, decode)).slice(0, MAX_EVENTS)
}

/** The activities in an answer, and how many it got from Strava, which it can't pass on. */
export function readActivities(res: unknown): { activities: IntervalsActivity[]; fromStrava: number } {
  if (!Array.isArray(res)) throw new Error('intervals.icu returned something other than a list of activities')
  let fromStrava = 0
  const activities: IntervalsActivity[] = []
  for (const raw of res.slice(0, MAX_ACTIVITIES)) {
    const a = toActivity(raw)
    if (a === 'strava') fromStrava++
    else if (a) activities.push(a)
  }
  return { activities, fromStrava }
}

/** A planned workout as intervals.icu takes it. */
export const plannedBody = (w: PlannedWorkoutOut) => ({
  category: 'WORKOUT',
  start_date_local: `${w.date}T00:00:00`,
  type: w.type,
  name: w.name,
  description: w.description,
  external_id: w.externalId,
  ...(w.movingTimeS ? { moving_time: Math.round(w.movingTimeS) } : {}),
  ...(w.load !== undefined && w.load !== null ? { icu_training_load: Math.round(w.load) } : {}),
})

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null)

/** One event from the API, if it is a planned workout CrankHog can use; malformed ones are dropped. */
function toPlanned(raw: unknown, decode: (b64: string) => string): PlannedWorkoutEvent[] {
  if (raw === null || typeof raw !== 'object') return []
  const e = raw as Record<string, unknown>
  if (e.category !== 'WORKOUT') return []
  const id = typeof e.id === 'number' || typeof e.id === 'string' ? String(e.id).slice(0, 40) : null
  const start = str(e.start_date_local, 40)
  if (!id || !start || !DATE.test(start.slice(0, 10))) return []
  let zwo: string | null = null
  const file = str(e.workout_file_base64, (MAX_ZWO * 4) / 3 + 4)
  if (file) {
    const text = decode(file)
    zwo = text && text.length <= MAX_ZWO ? text : null
  }
  return [{ id, start_date_local: start, name: (str(e.name, 300) ?? '').trim(), type: str(e.type, 40), description: str(e.description, MAX_TEXT), zwo, external_id: str(e.external_id, 200), moving_time: num(e.moving_time, 86_400), icu_training_load: num(e.icu_training_load, 2000) }]
}

const num = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null)
/** A short list of numbers (zone times, zone tops), or null. */
const nums = (v: unknown, max: number): number[] | null =>
  Array.isArray(v) && v.length >= 1 && v.length <= 12 && v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max) ? (v as number[]).map((x) => Math.round(x)) : null

/** One activity from the API: its summary, 'strava' for one intervals.icu may not pass on, or nothing when malformed. */
function toActivity(raw: unknown): IntervalsActivity | 'strava' | null {
  if (raw === null || typeof raw !== 'object') return null
  const a = raw as Record<string, unknown>
  const id = typeof a.id === 'number' || typeof a.id === 'string' ? String(a.id).slice(0, 40) : null
  const start = str(a.start_date_local, 40)
  if (!id || !start || !DATE.test(start.slice(0, 10))) return null
  const source = str(a.source, 40)
  // only what intervals.icu says came from Strava is Strava's; anything else without a usable moving time is malformed
  if (source === 'STRAVA') return 'strava'
  const moving = num(a.moving_time, 7 * 86_400)
  if (moving === null) return null
  return {
    id,
    start_date_local: start,
    start_date: str(a.start_date, 40),
    type: str(a.type, 40),
    name: (str(a.name, 300) ?? '').trim(),
    moving_time: moving,
    distance: num(a.distance, 2_000_000),
    average_heartrate: num(a.average_heartrate, 260),
    max_heartrate: num(a.max_heartrate, 260),
    icu_training_load: num(a.icu_training_load, 2000),
    source,
    external_id: str(a.external_id, 200),
    total_elevation_gain: num(a.total_elevation_gain, 50_000),
    elapsed_time: num(a.elapsed_time, 7 * 86_400),
    icu_average_watts: num(a.icu_average_watts, 3000),
    icu_weighted_avg_watts: num(a.icu_weighted_avg_watts, 3000),
    icu_rolling_ftp: num(a.icu_rolling_ftp, 1000),
    trainer: a.trainer === true,
    icu_hr_zone_times: nums(a.icu_hr_zone_times, 7 * 86_400),
    icu_hr_zones: nums(a.icu_hr_zones, 260),
    lthr: num(a.lthr, 260),
    athlete_max_hr: num(a.athlete_max_hr, 260),
  }
}
