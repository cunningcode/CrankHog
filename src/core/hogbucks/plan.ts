// Hogbucks: which workouts the earn pass asks the database to pay. Every ride
// recorded or imported here (never a simulated one) and every activity (a run,
// swim, gym session, an outdoor ride synced from intervals.icu…) dated on or
// after the rider's start (a Garmin Connect activity too, under its own record
// kind), not paid yet, and already in the cloud (the
// database pays only for a record it can see). Oldest first, a few at a time,
// leaving out what this device knows needn't be asked: paid, refused for good,
// a twin whose other copy still stands, or waiting out a back-off.

export type WorkoutKind = 'db:rides' | 'db:activities' | 'db:garminActivities'

/**
 * The cloud record kind an activity syncs as: Garmin's rows go up as `db:garminActivities` (cloud/data-sync.ts
 * PARTITIONS), and the database pays them from what Garmin pushed to the server, never the rider's copy.
 */
export const activityKind = (a: { source?: string | null }): WorkoutKind => (a.source === 'garmin' ? 'db:garminActivities' : 'db:activities')

export interface PayCandidate {
  kind: WorkoutKind
  key: string
  startedAt: number
}

/** The ledger's base ref for a workout (a restored one is paid as `<ref>#2`, and so on). */
export const workoutRef = (kind: WorkoutKind, key: string) => `workout:${kind}:${key}`

/** The workout a ledger ref names, or null for anything else. */
export function refWorkout(ref: string): { kind: WorkoutKind; key: string } | null {
  const m = /^(?:workout|clawback:workout|floor:workout|repay:workout):(db:rides|db:activities|db:garminActivities):([^#]+)(?:#\d+)?$/.exec(ref)
  return m ? { kind: m[1] as WorkoutKind, key: m[2] as string } : null
}

/** The workout a ledger row is for: a payment moved to another copy of the same workout (`detail.moved`) is that copy's. */
export function ledgerWorkout(r: { ref: string; detail?: Record<string, unknown> | null }): { kind: WorkoutKind; key: string } | null {
  return refWorkout(typeof r.detail?.moved === 'string' ? r.detail.moved : r.ref)
}

/** The database's answers that mean asking again won't help: paid already, or never payable. */
export const FINAL_REASONS: ReadonlySet<string> = new Set(['paid', 'before', 'simulated', 'empty', 'short', 'long'])

/** How long to wait before asking again after an answer that may change (or a failure). */
export const RETRY_MS = { early: 3_600_000, gone: 6 * 3_600_000, error: 30 * 60_000 } as const

/** A ride whose streams haven't come down from the cloud yet waits this long for them before paying from its summary. */
export const STREAMS_WAIT_MS = 7 * 86_400_000
/**
 * A Garmin activity waits this long after it ends for its samples (Garmin sends them a minute or two after the summary),
 * so it's paid by the second at each heart rate rather than its average; past that (an entry made by hand, a device that
 * sends none) its summary has to do.
 */
export const GARMIN_DETAILS_WAIT_MS = 6 * 3_600_000

/** What this device remembers between passes (never synced: each device asks for itself). */
export interface PassMemory {
  /** Base refs known paid, or refused for good. */
  done: string[]
  /** A twin waits while the workout it twins stands: ref → the other's ref. */
  twins: Record<string, string>
  /** Not to be asked again before: ref → epoch ms. */
  later: Record<string, number>
  /** FTP tests already put to the jackpot (their cloud keys). */
  ftp: string[]
}

export const EMPTY_MEMORY: PassMemory = { done: [], twins: {}, later: {}, ftp: [] }

/**
 * Kept with the memory (`v`). Until 2, Garmin activities whose moving time came as 0 (every strength session, spin bikes
 * with no speed sensor) were refused as empty for good; they have their time now, so what an older memory says of
 * Garmin's activities is forgotten once and they're asked again (the database never pays one twice).
 */
export const MEMORY_VERSION = 2

/** Reads remembered pass state back, dropping anything malformed. */
export function readMemory(v: unknown): PassMemory {
  if (!v || typeof v !== 'object') return { ...EMPTY_MEMORY }
  const o = v as Partial<PassMemory> & { v?: unknown }
  const older = typeof o.v !== 'number' || o.v < MEMORY_VERSION
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string').slice(-5000) : [])
  const rec = <T>(r: unknown, ok: (x: unknown) => x is T): Record<string, T> =>
    r && typeof r === 'object' ? Object.fromEntries(Object.entries(r as Record<string, unknown>).filter((e): e is [string, T] => ok(e[1]))) : {}
  return {
    done: strs(o.done).filter((ref) => !older || refWorkout(ref)?.kind !== 'db:garminActivities'),
    twins: rec(o.twins, (x): x is string => typeof x === 'string'),
    later: rec(o.later, (x): x is number => typeof x === 'number' && Number.isFinite(x)),
    ftp: strs(o.ftp),
  }
}

export interface PlanInput {
  rides: readonly { id: string; startedAt: number; simulated: boolean }[]
  activities: readonly { id: string; startedAt: number; source?: string | null; movingS?: number; garmin?: { hrHist?: unknown; files?: { streams?: number } } }[]
  /** When the rider began earning, ms. */
  startedAt: number
  memory: PassMemory
  /** Whether a workout's record is in the cloud. */
  synced: (kind: WorkoutKind, key: string) => boolean
  /** Rides whose streams are here (one without waits a while for them, STREAMS_WAIT_MS). */
  hasStreams?: (rideId: string) => boolean
  now: number
  /** At most this many. */
  limit?: number
}

/**
 * Memory kept to what still exists: a workout deleted here drops out of `done` (so a restored one is asked again,
 * and paid under its next ref), and twins and back-offs of workouts that are gone go too.
 */
export function pruneMemory(m: PassMemory, existing: ReadonlySet<string>, now: number): PassMemory {
  return {
    done: m.done.filter((r) => existing.has(r)),
    twins: Object.fromEntries(Object.entries(m.twins).filter(([r]) => existing.has(r))),
    later: Object.fromEntries(Object.entries(m.later).filter(([r, t]) => existing.has(r) && t > now)),
    ftp: m.ftp,
  }
}

/** The base refs of every workout here that could be paid (not simulated rides). */
export function existingRefs(rides: PlanInput['rides'], activities: PlanInput['activities']): Set<string> {
  return new Set([...rides.filter((r) => !r.simulated).map((r) => workoutRef('db:rides', r.id)), ...activities.map((a) => workoutRef(activityKind(a), a.id))])
}

export function workoutsToPay(i: PlanInput): PayCandidate[] {
  const done = new Set(i.memory.done)
  const existing = existingRefs(i.rides, i.activities)
  const out: PayCandidate[] = []
  const add = (kind: WorkoutKind, key: string, startedAt: number) => {
    const ref = workoutRef(kind, key)
    if (startedAt < i.startedAt || done.has(ref) || !i.synced(kind, key)) return
    if ((i.memory.later[ref] ?? 0) > i.now) return
    // a twin waits while its other copy stands (still here, and paid)
    const twin = i.memory.twins[ref]
    if (twin && existing.has(twin) && done.has(twin)) return
    out.push({ kind, key, startedAt })
  }
  for (const r of i.rides) {
    if (r.simulated) continue
    if (i.hasStreams && !i.hasStreams(r.id) && i.now - r.startedAt < STREAMS_WAIT_MS) continue
    add('db:rides', r.id, r.startedAt)
  }
  for (const a of i.activities) {
    if (a.source === 'garmin' && !a.garmin?.hrHist && !a.garmin?.files?.streams && i.now - a.startedAt - (a.movingS ?? 0) * 1000 < GARMIN_DETAILS_WAIT_MS) continue
    add(activityKind(a), a.id, a.startedAt)
  }
  out.sort((a, b) => a.startedAt - b.startedAt)
  return out.slice(0, i.limit ?? 25)
}

/** What the pass remembers after the database's answer about `ref` (or a failure, `answer` null). */
export function remember(m: PassMemory, ref: string, answer: { reason?: string; twin?: string } | null, now: number): PassMemory {
  const next: PassMemory = { done: m.done, twins: { ...m.twins }, later: { ...m.later }, ftp: m.ftp }
  delete next.twins[ref]
  delete next.later[ref]
  if (answer === null) next.later[ref] = now + RETRY_MS.error
  else if (!answer.reason || FINAL_REASONS.has(answer.reason)) next.done = m.done.includes(ref) ? m.done : [...m.done, ref]
  else if (answer.reason === 'twin' && answer.twin) {
    // it waits while its other copy stands; and, where that copy isn't on this device to watch, a while besides
    next.twins[ref] = answer.twin
    next.later[ref] = now + RETRY_MS.gone
  }
  else if (answer.reason === 'early') next.later[ref] = now + RETRY_MS.early
  else next.later[ref] = now + RETRY_MS.gone
  return next
}
