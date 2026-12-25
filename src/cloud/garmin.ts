// Garmin Connect, through the rider's CrankHog account. Garmin only talks to a
// server, so the connection lives on CrankHog's (supabase/functions/garmin-oauth,
// supabase/migrations/*_garmin.sql): the app asks it for Garmin's consent page,
// reads whether the rider is connected, reads the activities Garmin pushed, and
// asks it to disconnect. No token ever reaches the app.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { GarminOp } from '@shared/ipc/contract'

export interface GarminStatus {
  connected: boolean
  /** What the rider let CrankHog have on Garmin's consent page (ACTIVITY_EXPORT, WORKOUT_IMPORT…). */
  permissions: string[]
  connectedAt: number | null
}

/** One row of `garmin_activities`: Garmin's activity summary as the server keeps it (read with core/sport/garmin-activity.ts). */
export interface GarminActivityRow {
  activityId: string
  data: unknown
  /** The server's change counter: the next read asks for rows after the highest seen. */
  seq: number
}

/** What Disconnect did at Garmin's end: removed there too, couldn't reach Garmin (finish in Garmin Connect), or nothing was connected. */
export type GarminDisconnect = 'removed' | 'not-reached' | 'none'

const FUNCTION = 'garmin-oauth'
const PAGE = 500

export class GarminApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  /**
   * Whether the rider is connected now. Signed out, nobody is, and the database isn't asked: Home, Fitness and the
   * weight switch ask on every look, and garmin_status is only for a signed-in rider (anyone else is refused).
   */
  async status(): Promise<GarminStatus> {
    const { data: auth } = await this.client.auth.getSession()
    if (!auth.session) return { connected: false, permissions: [], connectedAt: null }
    const rows = (await this.check(this.client.rpc('garmin_status'))) as { connected: boolean; permissions: string[] | null; connected_at: string | null }[] | null
    const r = rows?.[0]
    return r ? { connected: r.connected === true, permissions: r.permissions ?? [], connectedAt: r.connected_at ? Date.parse(r.connected_at) : null } : { connected: false, permissions: [], connectedAt: null }
  }

  /** Garmin's consent page, for the rider to open in their browser. `port`: the Mac's loopback for the claim. */
  async start(port?: number): Promise<string> {
    const r = await this.call<{ url?: unknown }>({ op: 'start', ...(port ? { port } : {}) })
    if (typeof r.url !== 'string' || !r.url.startsWith('https://')) throw new Error('CrankHog’s server didn’t give a Garmin page to open.')
    return r.url
  }

  /**
   * Finishes a sign-in with the claim Garmin's landing page gave the browser: the account links to this rider only if
   * they started it. Throws the server's words otherwise (another account started it, the Garmin account is taken…).
   */
  async finish(claim: string): Promise<{ connected: true; switched: boolean }> {
    const r = await this.call<{ connected?: unknown; switched?: unknown }>({ op: 'finish', claim })
    if (r.connected !== true) throw new Error('CrankHog’s server didn’t finish connecting Garmin.')
    return { connected: true, switched: r.switched === true }
  }

  /** Asks Garmin what the rider allows now, rather than what it said when they connected. */
  async checkNow(): Promise<{ permissions: string[] }> {
    const r = await this.call<{ permissions?: unknown }>({ op: 'check' })
    return { permissions: Array.isArray(r.permissions) ? r.permissions.filter((x): x is string => typeof x === 'string') : [] }
  }

  async disconnect(): Promise<GarminDisconnect> {
    const r = await this.call<{ garmin?: unknown }>({ op: 'disconnect' })
    return r.garmin === 'removed' || r.garmin === 'not-reached' ? r.garmin : 'none'
  }

  /**
   * A workout onto a day in the rider's Garmin Connect (Training API, through the server), or with no day into their
   * Garmin workouts, in place of the copy sent before.
   */
  async sendWorkout(workout: Record<string, unknown>, date: string | undefined, replace?: number, key?: string): Promise<{ workoutId: number; scheduleId: number | null }> {
    const r = await this.call<{ workoutId?: unknown; scheduleId?: unknown }>({ op: 'sendWorkout', workout, ...(date ? { date } : {}), ...(replace ? { replace } : {}), ...(key ? { key } : {}) })
    if (typeof r.workoutId !== 'number') throw new Error('Garmin didn’t say which workout it made.')
    return { workoutId: r.workoutId, scheduleId: typeof r.scheduleId === 'number' ? r.scheduleId : null }
  }

  /** Takes a workout sent before out of the rider's Garmin Connect. */
  async removeWorkout(workoutId: number, key?: string): Promise<void> {
    await this.call({ op: 'removeWorkout', workoutId, ...(key ? { key } : {}) })
  }

  /** A route to the rider's Garmin Connect courses (Courses API, through the server), in place of the copy sent before. */
  async sendCourse(course: Record<string, unknown>, replace?: number): Promise<{ courseId: number }> {
    const r = await this.call<{ courseId?: unknown }>({ op: 'sendCourse', course, ...(replace ? { replace } : {}) })
    if (typeof r.courseId !== 'number') throw new Error('Garmin didn’t say which course it made.')
    return { courseId: r.courseId }
  }

  async removeCourse(courseId: number): Promise<void> {
    await this.call({ op: 'removeCourse', courseId })
  }

  /** The rider's sleep and recovery days from `from` ('YYYY-MM-DD') on, oldest first (core/health/readiness.ts reads `data`). */
  async health(from: string): Promise<{ day: string; data: unknown }[]> {
    const data = await this.check(this.client.from('garmin_health').select('day,data').gte('day', from).order('day', { ascending: true }).limit(400))
    return ((data ?? []) as { day: string; data: unknown }[]).map((r) => ({ day: r.day, data: r.data }))
  }

  /** Activities new or changed since `since` (a `seq`), oldest first. */
  async activities(since: number): Promise<GarminActivityRow[]> {
    const data = await this.check(this.client.from('garmin_activities').select('activity_id,data,seq').gt('seq', since).order('seq', { ascending: true }).limit(PAGE))
    return ((data ?? []) as { activity_id: string; data: unknown; seq: number | string }[]).map((r) => ({ activityId: r.activity_id, data: r.data, seq: Number(r.seq) }))
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body })
    if (error) {
      // the function's own words, when it answered at all
      const res = (error as { context?: unknown }).context
      let message: string | null = null
      if (res instanceof Response) message = await res.json().then((b: { message?: unknown }) => (typeof b.message === 'string' ? b.message : null)).catch(() => null)
      // a plain Error: the IPC layer's toCloudError turns it into a CloudError with these words
      throw new Error(message ? `${message}.` : 'CrankHog’s server couldn’t reach Garmin. Try again in a minute.')
    }
    return (data ?? {}) as T
  }
}

/** One op from the 'garmin' channel, for main (the Mac) and the page's own client (web and iPhone) alike. */
export async function runGarminOp(api: GarminApi, op: GarminOp): Promise<unknown> {
  switch (op.op) {
    case 'status':
      return api.status()
    case 'start':
      return { url: await api.start(op.port) }
    case 'finish':
      return api.finish(op.claim)
    case 'disconnect':
      return { garmin: await api.disconnect() }
    case 'check':
      return api.checkNow()
    case 'activities':
      return api.activities(op.since)
    case 'sendWorkout':
      return api.sendWorkout(op.workout, op.date, op.replace, op.key)
    case 'removeWorkout':
      return api.removeWorkout(op.workoutId, op.key).then(() => ({ removed: true }))
    case 'sendCourse':
      return api.sendCourse(op.course, op.replace)
    case 'removeCourse':
      return api.removeCourse(op.courseId).then(() => ({ removed: true }))
    case 'health':
      return api.health(op.from)
  }
}
