// Strava through the rider's CrankHog account: how the web and iPhone apps
// connect to Strava and upload rides, having no main process to keep a token
// safe in (the Mac app keeps its own: src/main/integrations/strava.ts). The
// connection lives on CrankHog's server (supabase/functions/strava-oauth,
// supabase/migrations/*_strava_account.sql): the app asks it for Strava's
// consent page, finishes the sign-in with the claim Strava's landing page
// gave, sends each ride's FIT file through it, and asks it to disconnect. No
// token ever reaches the app. CrankHog only ever uploads to Strava.
import type { SupabaseClient } from '@supabase/supabase-js'

export interface StravaAccountStatus {
  connected: boolean
  /** The name Strava gave, for "Connected as …". */
  athleteName: string | null
  connectedAt: number | null
}

/** Strava's upload status, as the server passes it on (core/ride/strava-upload.ts reads it). */
export interface StravaUploadState {
  id: string | null
  status: string | null
  error: string | null
  activityId: string | null
}

/** What Disconnect did at Strava's end: removed there too, couldn't reach Strava (finish on Strava), or nothing was connected. */
export type StravaDisconnect = 'removed' | 'not-reached' | 'none'

/** A refusal from CrankHog's Strava server, with what the upload queue needs to decide: wait and try again, or stop. */
export class StravaAccountError extends Error {
  constructor(
    message: string,
    /** The server's status; 0 when it couldn't be reached at all. */
    readonly status: number,
    readonly retryAfterS: number | null = null,
    /** The connection is gone (taken off on Strava, never made): connecting again is the only fix. */
    readonly gone = false,
  ) {
    super(message)
    this.name = 'StravaAccountError'
  }

  /** Worth trying again later: no answer, Strava or the server busy or down. */
  get retryable(): boolean {
    return !this.gone && (this.status === 0 || this.status === 429 || this.status >= 500)
  }
}

export interface StravaFitUpload {
  /** The FIT file. */
  fit: Uint8Array
  fileName: string
  name: string
  description?: string
  /** `freegaz-<rideId>`: what keeps Strava from taking a ride twice. */
  externalId: string
}

const FUNCTION = 'strava-oauth'

export class StravaAccountApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  async status(): Promise<StravaAccountStatus> {
    const rows = (await this.check(this.client.rpc('strava_status'))) as { connected: boolean; athlete_name: string | null; connected_at: string | null }[] | null
    const r = rows?.[0]
    return r ? { connected: r.connected === true, athleteName: r.athlete_name ?? null, connectedAt: r.connected_at ? Date.parse(r.connected_at) : null } : { connected: false, athleteName: null, connectedAt: null }
  }

  /** Strava's consent page, for the rider to open. `client` tells the landing page where to hand the claim. */
  async start(client: 'web' | 'ios'): Promise<string> {
    const r = await this.call<{ url?: unknown }>({ op: 'start', client })
    if (typeof r.url !== 'string' || !r.url.startsWith('https://')) throw new StravaAccountError('CrankHog’s server didn’t give a Strava page to open.', 502)
    return r.url
  }

  /** Finishes a sign-in with the claim Strava's landing page gave the browser: it connects for this rider only if they started it. */
  async finish(claim: string): Promise<{ athleteName: string | null }> {
    const r = await this.call<{ connected?: unknown; athleteName?: unknown }>({ op: 'finish', claim })
    if (r.connected !== true) throw new StravaAccountError('CrankHog’s server didn’t finish connecting Strava.', 502)
    return { athleteName: typeof r.athleteName === 'string' ? r.athleteName : null }
  }

  async disconnect(): Promise<StravaDisconnect> {
    const r = await this.call<{ strava?: unknown }>({ op: 'disconnect' })
    return r.strava === 'removed' || r.strava === 'not-reached' ? r.strava : 'none'
  }

  /** Sends a ride's FIT file to the rider's Strava (POST /upload, the file as itself); Strava's first word on it comes back. */
  async upload(u: StravaFitUpload): Promise<StravaUploadState> {
    const form = new FormData()
    form.set('file', new Blob([u.fit.slice()], { type: 'application/octet-stream' }), 'ride.fit')
    form.set('fileName', u.fileName)
    form.set('name', u.name)
    if (u.description) form.set('description', u.description)
    form.set('externalId', u.externalId)
    const { data, error } = await this.client.functions.invoke(`${FUNCTION}/upload`, { body: form })
    if (error) throw await refusal(error)
    return uploadState(data)
  }

  async uploadStatus(id: string): Promise<StravaUploadState> {
    return uploadState(await this.call({ op: 'uploadStatus', id }))
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body })
    if (error) throw await refusal(error)
    return (data ?? {}) as T
  }
}

function uploadState(r: unknown): StravaUploadState {
  const u = (r ?? {}) as Record<string, unknown>
  const s = (v: unknown) => (typeof v === 'string' ? v : null)
  return { id: s(u.id), status: s(u.status), error: s(u.error), activityId: s(u.activityId) }
}

/** The server's own words and status, when it answered at all (supabase-js puts its Response in `context`). */
async function refusal(error: unknown): Promise<StravaAccountError> {
  const res = (error as { context?: unknown }).context
  if (!(res instanceof Response)) return new StravaAccountError('CrankHog’s server couldn’t be reached. Try again in a minute.', 0)
  const body = (await res.json().catch(() => null)) as { message?: unknown; gone?: unknown } | null
  const message = typeof body?.message === 'string' ? `${body.message.replace(/\.$/, '')}.` : 'CrankHog’s server couldn’t reach Strava. Try again in a minute.'
  const after = Number(res.headers.get('retry-after'))
  return new StravaAccountError(message, res.status, Number.isFinite(after) && after > 0 ? after : null, body?.gone === true)
}
