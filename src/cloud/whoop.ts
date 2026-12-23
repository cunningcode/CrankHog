// WHOOP, through the rider's CrankHog account. WHOOP's API needs a client
// secret, so the connection lives on CrankHog's server
// (supabase/functions/whoop-oauth, supabase/migrations/*_whoop.sql): the app
// asks it for WHOOP's consent page, reads whether the rider is connected, asks
// it to look at WHOOP again, reads the few numbers a day it keeps, and asks it
// to disconnect. No token ever reaches the app.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WhoopOp } from '@shared/ipc/contract'

export interface WhoopStatus {
  connected: boolean
  /** WHOOP stopped taking the connection (removed in the WHOOP app, or run out): the rider must connect again. */
  refused: boolean
  connectedAt: number | null
  /** The max heart rate WHOOP has for them; null when they don't share it, or connected before CrankHog asked for it. */
  maxHr: number | null
}

/** The morning check-in (supabase/migrations/*_whoop_morning.sql): what's on, and where it could go. */
export interface WhoopMorning {
  notify: boolean
  text: boolean
  /** The rider's devices that take notifications. */
  devices: number
  hasNumber: boolean
}

/** What Disconnect did at WHOOP's end: removed there too, couldn't reach WHOOP (finish in the WHOOP app), or nothing was connected. */
export type WhoopDisconnect = 'removed' | 'not-reached' | 'none'

const FUNCTION = 'whoop-oauth'
const NOT_CONNECTED: WhoopStatus = { connected: false, refused: false, connectedAt: null, maxHr: null }

export class WhoopApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  /** Whether the rider is connected now. Signed out, nobody is, and the database isn't asked (as Garmin's). */
  async status(): Promise<WhoopStatus> {
    const { data: auth } = await this.client.auth.getSession()
    if (!auth.session) return NOT_CONNECTED
    const rows = (await this.check(this.client.rpc('whoop_status'))) as { connected: boolean; refused: boolean; connected_at: string | null; max_hr?: number | null }[] | null
    const r = rows?.[0]
    return r ? { connected: r.connected === true, refused: r.refused === true, connectedAt: r.connected_at ? Date.parse(r.connected_at) : null, maxHr: r.max_hr ?? null } : NOT_CONNECTED
  }

  /** WHOOP's consent page, for the rider to open in their browser. `port`: the Mac's loopback for the claim. */
  async start(port?: number): Promise<string> {
    const r = await this.call<{ url?: unknown }>({ op: 'start', ...(port ? { port } : {}) })
    if (typeof r.url !== 'string' || !r.url.startsWith('https://')) throw new Error('CrankHog’s server didn’t give a WHOOP page to open.')
    return r.url
  }

  /** Finishes a sign-in with the claim WHOOP's landing page gave the browser: links only if this rider started it. */
  async finish(claim: string): Promise<{ connected: true }> {
    const r = await this.call<{ connected?: unknown }>({ op: 'finish', claim })
    if (r.connected !== true) throw new Error('CrankHog’s server didn’t finish connecting WHOOP.')
    return { connected: true }
  }

  async disconnect(): Promise<WhoopDisconnect> {
    const r = await this.call<{ whoop?: unknown }>({ op: 'disconnect' })
    return r.whoop === 'removed' || r.whoop === 'not-reached' ? r.whoop : 'none'
  }

  /** Has the server read the last few days from WHOOP again (at most every 15 minutes: false when it had already). */
  async sync(): Promise<boolean> {
    return (await this.call<{ read?: unknown }>({ op: 'sync' })).read === true
  }

  async morning(): Promise<WhoopMorning> {
    const r = ((await this.check(this.client.rpc('whoop_morning'))) as { notify: boolean; by_text: boolean; devices: number; has_number: boolean }[] | null)?.[0]
    return { notify: r?.notify === true, text: r?.by_text === true, devices: r?.devices ?? 0, hasNumber: r?.has_number === true }
  }

  /** The notification and the text on or off; null leaves one as it is. */
  async setMorning(notify: boolean | null, text: boolean | null, zone: string | null): Promise<WhoopMorning> {
    await this.check(this.client.rpc('whoop_set_morning', { p_notify: notify, p_text: text, p_zone: zone }))
    return this.morning()
  }

  /** The rider's days from `from` ('YYYY-MM-DD') on, oldest first (core/health/readiness.ts reads `data`). */
  async health(from: string): Promise<{ day: string; data: unknown }[]> {
    const data = await this.check(this.client.from('whoop_health').select('day,data').gte('day', from).order('day', { ascending: true }).limit(400))
    return ((data ?? []) as { day: string; data: unknown }[]).map((r) => ({ day: r.day, data: r.data }))
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body })
    if (error) {
      // the function's own words, when it answered at all
      const res = (error as { context?: unknown }).context
      let message: string | null = null
      if (res instanceof Response) message = await res.json().then((b: { message?: unknown }) => (typeof b.message === 'string' ? b.message : null)).catch(() => null)
      throw new Error(message ? `${message}.` : 'CrankHog’s server couldn’t reach WHOOP. Try again in a minute.')
    }
    return (data ?? {}) as T
  }
}

/** One op from the 'whoop' channel, for main (the Mac) and the page's own client (web and iPhone) alike. */
export async function runWhoopOp(api: WhoopApi, op: WhoopOp): Promise<unknown> {
  switch (op.op) {
    case 'status':
      return api.status()
    case 'start':
      return { url: await api.start(op.port) }
    case 'finish':
      return api.finish(op.claim)
    case 'disconnect':
      return { whoop: await api.disconnect() }
    case 'sync':
      return { read: await api.sync() }
    case 'morning':
      return api.morning()
    case 'setMorning':
      return api.setMorning(op.notify, op.text, op.zone)
    case 'health':
      return api.health(op.from)
  }
}
