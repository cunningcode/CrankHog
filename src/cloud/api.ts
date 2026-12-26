// The one place that talks to Supabase (supabase/migrations/*_cloud_sync.sql).
// On the Mac it runs in main, so the page never holds a token; in the web and
// iPhone builds it runs in the page (platform/web-shim.ts). Callers pass where
// the session is kept and the project's URL and publishable key.

import { createClient, type SupabaseClient, type SupportedStorage } from '@supabase/supabase-js'
import { PUSH_BATCH, PULL_PAGE, type CloudRecord, type CloudScope, type RecordPush } from '@core/cloud/records'
import { AiAccountApi } from './ai'
import { BillingApi } from './billing'
import { ServerClock } from './clock'
import { WatchApi } from './watch'
import { CommunityApi } from './community'
import { GarminApi } from './garmin'
import { WhoopApi } from './whoop'
import { ClaudeAccountApi } from './claude'
import { IntervalsAccountApi } from './intervals'
import { WorkoutLinksApi } from './workout-links'
import { StravaAccountApi } from './strava'

export interface CloudConfig {
  url: string
  /** The project's publishable (anon) key: public by design, row-level security does the guarding. */
  key: string
}

export interface CloudAccount {
  userId: string
  email: string | null
}

export type CloudErrorKind = 'offline' | 'signed-out' | 'code' | 'rate' | 'server'

export class CloudError extends Error {
  constructor(
    message: string,
    readonly kind: CloudErrorKind,
  ) {
    super(message)
    this.name = 'CloudError'
  }
}

const BUCKET = 'crankhog'
/** Where supabase-js keeps the session, and the name of its cross-tab channel and lock. Never rename it: it holds every signed-in session. */
export const CLOUD_AUTH_KEY = 'crankhog-cloud'
const COLUMNS = 'scope,kind,key,data,blob_path,deleted,hash,changed_at,updated_at,device_id,rev'

interface Row {
  scope: CloudScope
  kind: string
  key: string
  data: unknown
  blob_path: string | null
  deleted: boolean
  hash: string | null
  changed_at: string
  /** When it got here, by the server's clock. */
  updated_at: string
  device_id: string
  rev: number | string
}

const fromRow = (r: Row, offset: number): CloudRecord => ({
  scope: r.scope,
  kind: r.kind,
  key: r.key,
  data: r.data ?? null,
  blobPath: r.blob_path,
  deleted: r.deleted,
  hash: r.hash,
  // never later than when it got to the server (a record from before the server held stamps to that), and by this device's clock
  changedAt: Math.min(Date.parse(r.changed_at), Date.parse(r.updated_at)) - offset,
  deviceId: r.device_id,
  rev: Number(r.rev),
})

const iso = (ms: number) => new Date(ms).toISOString()

/** What a refused password sign-in says, whatever the reason: it never tells whether an address has an account. */
export const PASSWORD_REFUSED = 'That email and password didn’t work.'

/** Turns whatever Supabase threw into a CloudError a rider can read. */
export function toCloudError(e: unknown): CloudError {
  if (e instanceof CloudError) return e
  const o = (e ?? {}) as { status?: number; statusCode?: string | number; code?: string; message?: string; name?: string }
  const status = Number(o.status ?? o.statusCode ?? 0)
  const message = String(o.message ?? e)
  if (o.name === 'AuthRetryableFetchError' || (e instanceof TypeError && /fetch|network|load failed/i.test(message)) || /fetch failed|network|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(message)) {
    return new CloudError("Couldn't reach the cloud. Check the connection. If it keeps happening, the Supabase project may be paused.", 'offline')
  }
  if (status === 429 || o.code === 'over_email_send_rate_limit' || o.code === 'over_request_rate_limit') {
    return new CloudError('Too many tries. Wait a minute, then try again.', 'rate')
  }
  if (o.code === 'otp_expired' || o.code === 'invalid_credentials' || /token has expired or is invalid/i.test(message)) {
    return new CloudError("That code didn't work. Codes last an hour; ask for a new one if it's older.", 'code')
  }
  if (status === 401 || o.code === 'PGRST301' || o.code === '42501' || /JWT|not signed in/i.test(message)) {
    return new CloudError('Signed out of the cloud. Sign in again in Settings → Account.', 'signed-out')
  }
  return new CloudError(message || 'The cloud refused that.', 'server')
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown }
  try {
    res = await p
  } catch (e) {
    throw toCloudError(e)
  }
  if (res.error) throw toCloudError(res.error)
  return res.data
}

/** The project URL as Supabase's client wants it: no stray spaces, no trailing slash, and not the REST endpoint (`…/rest/v1/`), which the dashboard also offers to copy. */
export const projectUrl = (url: string) => url.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')

export class CloudApi {
  private readonly client: SupabaseClient
  /** Friends, the feed, kudos, comments and challenges. */
  readonly community: CommunityApi
  /** Watching a friend ride, live (watch.ts). */
  readonly watch: WatchApi
  /** Garmin Connect, through CrankHog's server (garmin.ts). */
  readonly garmin: GarminApi
  /** WHOOP, through CrankHog's server (whoop.ts). */
  readonly whoop: WhoopApi
  /** Claude on the web and phone, signed in to the account (claude.ts). */
  readonly claude: ClaudeAccountApi
  /** intervals.icu through the account, for the web and iPhone apps (intervals.ts). */
  readonly intervals: IntervalsAccountApi
  /** Links other workout apps send through (workout-links.ts). */
  readonly workoutLinks: WorkoutLinksApi
  /** Strava through the account, for the web and iPhone apps (strava.ts). */
  readonly strava: StravaAccountApi
  /** The rider's AI provider through the account, for the web and iPhone apps (ai.ts), and AI set up for you on the Mac too. */
  readonly ai: AiAccountApi
  /** Paying for AI set up for you, through Paddle (billing.ts): the web and Mac apps only. */
  readonly billing: BillingApi

  /** `storageKey`: a profile in the web app gets its own (web-profiles.ts), so tabs on two profiles never hear each other's sign-ins. */
  constructor(config: CloudConfig, storage: SupportedStorage, storageKey = CLOUD_AUTH_KEY) {
    this.client = createClient(projectUrl(config.url), config.key.trim(), {
      auth: { storage, storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      global: { headers: { 'x-client-info': 'crankhog' } },
    })
    this.community = new CommunityApi(this.client, () => this.userId(), check)
    this.watch = new WatchApi(this.client, check)
    this.garmin = new GarminApi(this.client, check)
    this.whoop = new WhoopApi(this.client, check)
    this.claude = new ClaudeAccountApi(this.client, check, projectUrl(config.url))
    this.intervals = new IntervalsAccountApi(this.client, check)
    this.workoutLinks = new WorkoutLinksApi(this.client, check, projectUrl(config.url))
    this.strava = new StravaAccountApi(this.client, check)
    this.ai = new AiAccountApi(this.client)
    this.billing = new BillingApi(this.client)
  }

  /** The signed-in rider, or null. */
  async account(): Promise<CloudAccount | null> {
    const { data } = await this.client.auth.getSession()
    const user = data.session?.user
    return user ? { userId: user.id, email: user.email ?? null } : null
  }

  /** Called on sign-in, sign-out and token refresh. Returns the unsubscribe. */
  onAccountChange(cb: (account: CloudAccount | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      const user = session?.user
      cb(user ? { userId: user.id, email: user.email ?? null } : null)
    })
    return () => data.subscription.unsubscribe()
  }

  /** Emails a 6-digit code. Signs up a new rider the first time, with no approval. */
  async sendCode(email: string): Promise<void> {
    await check(this.client.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }))
  }

  async verifyCode(email: string, code: string): Promise<CloudAccount> {
    const data = await check(this.client.auth.verifyOtp({ email, token: code, type: 'email' }))
    const user = data.user
    if (!user) throw new CloudError("That code didn't work.", 'code')
    return { userId: user.id, email: user.email ?? null }
  }

  /**
   * Signs in with a password: only for accounts CrankHog has given one (App Review's), as riders sign in by code and
   * no build sets a password. Every refusal but the network's and the rate limit's reads the same (`PASSWORD_REFUSED`).
   */
  async signInWithPassword(email: string, password: string): Promise<CloudAccount> {
    let user: { id: string; email?: string } | null
    try {
      user = (await check<{ user: { id: string; email?: string } | null }>(this.client.auth.signInWithPassword({ email, password }))).user
    } catch (e) {
      const err = toCloudError(e)
      if (err.kind === 'offline' || err.kind === 'rate') throw err
      throw new CloudError(PASSWORD_REFUSED, 'code')
    }
    if (!user) throw new CloudError(PASSWORD_REFUSED, 'code')
    return { userId: user.id, email: user.email ?? null }
  }

  /** Signs this device out. Nothing here or in the cloud is deleted. */
  async signOut(): Promise<void> {
    await this.client.auth.signOut({ scope: 'local' })
  }

  private async userId(): Promise<string> {
    const account = await this.account()
    if (!account) throw new CloudError('Signed out of the cloud. Sign in again in Settings → Account.', 'signed-out')
    return account.userId
  }

  /** The server's time; null from one that hasn't *_sync_server_clock.sql yet, which goes by each device's clock. */
  private readonly clock = new ServerClock(async () => {
    const ms = await check(this.client.rpc('sync_clock').then((res) => (res.error?.code === 'PGRST202' ? { data: null, error: null } : res)))
    return ms === null ? null : Number(ms)
  })

  /** Upserts records. Returns the rev of each one the server took; a record skipped for an older change than the server's comes back without one. */
  async push(records: readonly RecordPush[]): Promise<Map<string, number>> {
    const uid = await this.userId()
    const offset = await this.clock.offset()
    const revs = new Map<string, number>()
    for (let i = 0; i < records.length; i += PUSH_BATCH) {
      const rows = records.slice(i, i + PUSH_BATCH).map((r) => ({
        user_id: uid,
        scope: r.scope,
        kind: r.kind,
        key: r.key,
        data: r.data ?? null,
        blob_path: r.blobPath,
        deleted: r.deleted,
        hash: r.hash,
        changed_at: iso(r.changedAt + (offset ?? 0)),
        device_id: r.deviceId,
        // a server without the clock hasn't the column either
        ...(offset === null ? {} : { base_rev: r.baseRev ?? null }),
      }))
      const data = await check(this.client.from('records').upsert(rows, { onConflict: 'user_id,kind,key' }).select('kind,key,rev'))
      for (const row of (data ?? []) as { kind: string; key: string; rev: number | string }[]) revs.set(`${row.kind}|${row.key}`, Number(row.rev))
    }
    return revs
  }

  /** Records of a scope changed after `since`, oldest first. */
  async pull(scope: CloudScope, since: number, limit = PULL_PAGE): Promise<CloudRecord[]> {
    const offset = (await this.clock.offset()) ?? 0
    const data = await check(this.client.from('records').select(COLUMNS).eq('scope', scope).gt('rev', since).order('rev', { ascending: true }).limit(limit))
    return ((data ?? []) as Row[]).map((r) => fromRow(r, offset))
  }

  /** Specific records, current state. */
  async fetch(kind: string, keys: readonly string[]): Promise<CloudRecord[]> {
    const offset = (await this.clock.offset()) ?? 0
    const out: CloudRecord[] = []
    for (let i = 0; i < keys.length; i += 100) {
      const data = await check(this.client.from('records').select(COLUMNS).eq('kind', kind).in('key', keys.slice(i, i + 100)))
      out.push(...((data ?? []) as Row[]).map((r) => fromRow(r, offset)))
    }
    return out
  }

  async putBlob(path: string, bytes: Uint8Array): Promise<void> {
    const uid = await this.userId()
    // a smack board picture goes up once, as a JPEG: the crew may only read it as it was when posted
    const picture = /^crew\/[0-9a-f-]{36}\.jpg$/.test(path)
    // a Garmin activity's copy for friends is never kept in a cache: a route switched off mustn't stay up there an hour
    const fresh = /^community\/garmin-[0-9]{1,16}\.json\.gz$/.test(path)
    await check(this.client.storage.from(BUCKET).upload(`${uid}/${path}`, bytes, { upsert: !picture, contentType: picture ? 'image/jpeg' : 'application/octet-stream', ...(fresh ? { cacheControl: '0' } : {}) }))
  }

  /** Every file under this rider's own folder, at any depth (Storage lists one level at a time). */
  private async allBlobs(): Promise<string[]> {
    const uid = await this.userId()
    const out: string[] = []
    const walk = async (dir: string): Promise<void> => {
      // by what each page held, not what was asked for: a store that pages smaller never skips any
      for (let offset = 0; ; ) {
        const data = await check(this.client.storage.from(BUCKET).list(dir, { limit: 1000, offset }))
        const page = (data ?? []) as { name: string; id: string | null }[]
        if (page.length === 0) break
        for (const f of page) {
          if (f.id) out.push(`${dir}/${f.name}`)
          else await walk(`${dir}/${f.name}`)
        }
        offset += page.length
      }
    }
    await walk(uid)
    return out
  }

  async getBlob(path: string): Promise<Uint8Array<ArrayBuffer>> {
    const uid = await this.userId()
    const blob = await check(this.client.storage.from(BUCKET).download(`${uid}/${path}`))
    if (!blob) throw new CloudError(`Missing in the cloud: ${path}`, 'server')
    return new Uint8Array(await blob.arrayBuffer())
  }

  async removeBlobs(paths: readonly string[]): Promise<void> {
    if (paths.length === 0) return
    const uid = await this.userId()
    for (let i = 0; i < paths.length; i += 1000) {
      await check(this.client.storage.from(BUCKET).remove(paths.slice(i, i + 1000).map((p) => `${uid}/${p}`)))
    }
  }

  /** Stores a key or token in Vault. Returns its record's rev, or null when the cloud already has a newer change. */
  async putSecret(name: string, value: string, changedAt: number, deviceId: string, baseRev?: number): Promise<number | null> {
    const offset = await this.clock.offset()
    const rev = await check(this.client.rpc('put_my_secret', { p_name: name, p_value: value, p_changed_at: iso(changedAt + (offset ?? 0)), p_device_id: deviceId, ...(offset === null ? {} : { p_base_rev: baseRev ?? null }) }))
    return rev === null ? null : Number(rev)
  }

  async getSecrets(names: readonly string[]): Promise<Map<string, string>> {
    if (names.length === 0) return new Map()
    const data = await check(this.client.rpc('get_my_secrets', { p_names: [...names] }))
    return new Map(((data ?? []) as { name: string; value: string }[]).map((r) => [r.name, r.value]))
  }

  async deleteSecret(name: string, changedAt: number, deviceId: string, baseRev?: number): Promise<number | null> {
    const offset = await this.clock.offset()
    const rev = await check(this.client.rpc('delete_my_secret', { p_name: name, p_changed_at: iso(changedAt + (offset ?? 0)), p_device_id: deviceId, ...(offset === null ? {} : { p_base_rev: baseRev ?? null }) }))
    return rev === null ? null : Number(rev)
  }

  /** Deletes the rider's whole cloud copy and account: blobs first (Storage only lets its API delete), then everything else. Devices keep their data. */
  async deleteMe(): Promise<void> {
    // Garmin is told first, as Disconnect does (its rules: deleting the account takes back the consent). Deleting the
    // account deletes the connection and its activities whatever Garmin said (supabase/migrations/*_garmin.sql).
    if ((await this.garmin.status().catch(() => null))?.connected) await this.garmin.disconnect().catch(() => undefined)
    // and WHOOP the same (supabase/migrations/*_whoop.sql)
    if ((await this.whoop.status().catch(() => null))?.connected) await this.whoop.disconnect().catch(() => undefined)
    // Strava through the account too, so the rider doesn't keep a place among CrankHog's Strava app's riders
    if ((await this.strava.status().catch(() => null))?.connected) await this.strava.disconnect().catch(() => undefined)
    // AI set up for you ends with the account, rather than charging for nothing (should this fail, Paddle's next event
    // about it finds no rider and the billing function cancels it then)
    await this.billing.cancel().catch(() => undefined)
    const paths: string[] = []
    for (let from = 0; ; from += 1000) {
      const data = await check(this.client.from('records').select('blob_path').not('blob_path', 'is', null).order('kind').order('key').range(from, from + 999))
      const page = ((data ?? []) as { blob_path: string }[]).map((r) => r.blob_path)
      paths.push(...page)
      if (page.length < 1000) break
    }
    await this.removeBlobs(paths)
    // and everything else in the rider's folder: the charts friends read, smack board pictures, anything not in a record
    const uid = await this.userId()
    const rest = (await this.allBlobs()).map((p) => p.slice(uid.length + 1))
    await this.removeBlobs(rest)
    await check(this.client.rpc('delete_my_cloud_data'))
    await this.client.auth.signOut({ scope: 'local' }).catch(() => undefined)
  }
}
