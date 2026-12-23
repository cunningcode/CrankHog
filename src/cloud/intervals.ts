// intervals.icu through the rider's CrankHog account: how the web and iPhone
// apps reach it, having nowhere safe for the API key the Mac app uses
// (src/main/integrations/intervals.ts). The sign-in lives on CrankHog's server
// (supabase/functions/intervals-oauth, supabase/migrations/*_intervals_account.sql):
// the app asks it for intervals.icu's consent page, finishes with the claim the
// landing page gave, and reads and writes through it. No token ever reaches the
// app. The answers are read by the code the Mac uses (core/sport/intervals-wire.ts).
import type { SupabaseClient } from '@supabase/supabase-js'
import { checkRange, plannedBody, readActivities, readPlanned, type IntervalsActivity, type PlannedWorkoutEvent, type PlannedWorkoutOut } from '@core/sport/intervals-wire'

export interface IntervalsStatus {
  connected: boolean
  /** intervals.icu stopped taking the sign-in (CrankHog was removed there): the rider must connect again. */
  refused: boolean
}

/** What Disconnect did at intervals.icu's end: removed there too, couldn't reach it, or nothing was connected. */
export type IntervalsDisconnect = 'removed' | 'not-reached' | 'none'

const FUNCTION = 'intervals-oauth'

const decode = (b64: string): string => {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
  } catch {
    return ''
  }
}

export class IntervalsAccountApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  async status(): Promise<IntervalsStatus> {
    const r = ((await this.check(this.client.rpc('intervals_status'))) as { connected: boolean; refused: boolean }[] | null)?.[0]
    return { connected: r?.connected === true, refused: r?.refused === true }
  }

  /** intervals.icu's consent page, for the rider to open. */
  async start(): Promise<string> {
    const r = await this.call<{ url?: unknown }>({ op: 'start' })
    if (typeof r.url !== 'string' || !r.url.startsWith('https://')) throw new Error('CrankHog’s server didn’t give an intervals.icu page to open.')
    return r.url
  }

  /** Finishes a sign-in with the claim the landing page gave the browser: links only if this rider started it. */
  async finish(claim: string): Promise<void> {
    const r = await this.call<{ connected?: unknown }>({ op: 'finish', claim })
    if (r.connected !== true) throw new Error('CrankHog’s server didn’t finish connecting intervals.icu.')
  }

  async disconnect(): Promise<IntervalsDisconnect> {
    const r = await this.call<{ intervals?: unknown }>({ op: 'disconnect' })
    return r.intervals === 'removed' || r.intervals === 'not-reached' ? r.intervals : 'none'
  }

  async activities(oldest: string, newest: string): Promise<{ activities: IntervalsActivity[]; fromStrava: number }> {
    checkRange(oldest, newest)
    return readActivities((await this.call<{ rows?: unknown }>({ op: 'activities', oldest, newest })).rows)
  }

  async planned(oldest: string, newest: string): Promise<PlannedWorkoutEvent[]> {
    checkRange(oldest, newest)
    return readPlanned((await this.call<{ rows?: unknown }>({ op: 'planned', oldest, newest })).rows, decode)
  }

  /** Puts a planned session on intervals.icu, or updates the one sent before. */
  async putWorkout(workout: PlannedWorkoutOut, eventId?: string): Promise<{ eventId: string }> {
    const r = await this.call<{ eventId?: unknown }>({ op: 'putWorkout', workout: plannedBody(workout), ...(eventId ? { eventId } : {}) })
    if (typeof r.eventId !== 'string') throw new Error('intervals.icu did not return an event id')
    return { eventId: r.eventId }
  }

  async deleteWorkout(eventId: string): Promise<void> {
    await this.call({ op: 'deleteWorkout', eventId })
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body })
    if (error) {
      // the function's own words, when it answered at all
      const res = (error as { context?: unknown }).context
      const message = res instanceof Response ? await res.json().then((b: { message?: unknown }) => (typeof b.message === 'string' ? b.message : null)).catch(() => null) : null
      throw new Error(message ? `${message}.` : 'CrankHog’s server couldn’t reach intervals.icu. Try again in a minute.')
    }
    return (data ?? {}) as T
  }
}
