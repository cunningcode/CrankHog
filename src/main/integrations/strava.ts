// Strava: OAuth (loopback redirect) + FIT upload.
//
// Two ways in. By default a rider connects to CrankHog's own Strava API app
// (CRANKHOG_STRAVA_CLIENT_ID), so they need neither an API app nor a Strava
// subscription of their own. Its secret never ships: Strava's API Policy
// (§5.16) won't have it handed to users, so the code swap, refreshes and
// revokes go through CrankHog's token server (supabase/functions/strava-oauth).
// Tokens from it are marked `via: 'crankhog'`. Or, as it always was, the rider
// makes their own API app (which needs a Strava subscription since June 2026)
// and pastes its Client ID and Secret; tokens without `via` are theirs.
// CrankHog only ever UPLOADS; it never reads Strava data, which keeps it clear
// of the API agreement's AI/analytics restrictions.
import { randomBytes } from 'node:crypto'
import type { SecretStore } from '../secrets/secret-store'
import { HttpError, requestJson, requestText } from './http'
import { listenForCode } from './oauth-loopback'

export interface StravaEndpoints {
  /** Where the user's browser is sent to authorize. */
  authorize: string
  token: string
  /** Strava's recommended way to disconnect since June 2026 (Basic auth with the app's ID and secret). */
  revoke: string
  api: string
}

export const STRAVA_ENDPOINTS: StravaEndpoints = {
  authorize: 'https://www.strava.com/oauth/authorize',
  token: 'https://www.strava.com/oauth/token',
  revoke: 'https://www.strava.com/oauth/revoke',
  api: 'https://www.strava.com/api/v3',
}

/**
 * CrankHog's own Strava API app, which riders connect to by default. Client
 * IDs are public (every authorize link carries one); its secret lives only on
 * the token server. Strava lets it take a set number of riders (10 until
 * Strava reviews it): see strava.com/settings/api on the app owner's account.
 */
export const CRANKHOG_STRAVA_CLIENT_ID = '283634'

/** Which app a connection belongs to: CrankHog's own, or the rider's own API app. */
export type StravaVia = 'crankhog' | 'own'

export interface StravaAppCredentials {
  clientId: string
  clientSecret: string
}

export interface StravaTokens {
  accessToken: string
  refreshToken: string
  /** epoch seconds */
  expiresAt: number
  athleteName?: string
  athleteId?: number
  scope?: string
  /** 'crankhog': CrankHog's own app, refreshed through the token server. Missing: the rider's own app (every connection made before CrankHog had one). */
  via?: 'crankhog'
}

/** What the Mac needs from CrankHog's token server; the server holds CrankHog's Strava app secret. */
export interface StravaTokenServer {
  exchange(code: string): Promise<TokenResponse>
  refresh(refreshToken: string): Promise<TokenResponse>
  revoke(token: string): Promise<void>
}

/**
 * The strava-oauth Edge Function on CrankHog's cloud project. It needs no
 * CrankHog account: the project's publishable key goes along as Supabase asks,
 * and the function checks nothing else. Null in a build without a cloud project.
 */
export function tokenServer(cloud: { url: string; key: string } | null): StravaTokenServer | null {
  if (!cloud) return null
  const url = `${cloud.url.replace(/\/+$/, '')}/functions/v1/strava-oauth`
  const call = <T>(body: Record<string, string>) =>
    requestJson<T>(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: cloud.key, authorization: `Bearer ${cloud.key}` },
      body: JSON.stringify(body),
    })
  return {
    exchange: (code) => call<TokenResponse>({ op: 'exchange', code }),
    refresh: (refreshToken) => call<TokenResponse>({ op: 'refresh', refreshToken }),
    revoke: async (token) => {
      await call<unknown>({ op: 'revoke', token })
    },
  }
}

const SECRET_APP = 'strava.app'
const SECRET_TOKENS = 'strava.tokens'

export interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_at: number
  athlete?: { id: number; firstname?: string; lastname?: string }
}

export class StravaClient {
  constructor(
    private readonly secrets: SecretStore,
    private readonly endpoints: StravaEndpoints = STRAVA_ENDPOINTS,
    private readonly nowS: () => number = () => Math.floor(Date.now() / 1000),
    /** CrankHog's token server; without one (a build with no cloud project) only the rider's own app works. */
    private readonly server: StravaTokenServer | null = null,
  ) {}

  // ---- configuration ----------------------------------------------------

  setApp(creds: StravaAppCredentials): void {
    this.secrets.setJson(SECRET_APP, creds)
  }

  app(): StravaAppCredentials | null {
    return this.secrets.getJson<StravaAppCredentials>(SECRET_APP)
  }

  tokens(): StravaTokens | null {
    return this.secrets.getJson<StravaTokens>(SECRET_TOKENS)
  }

  status(): { configured: boolean; connected: boolean; athleteName?: string; clientId?: string; via?: StravaVia; shared: boolean } {
    const app = this.app()
    const t = this.tokens()
    return {
      configured: !!app,
      connected: !!t,
      athleteName: t?.athleteName,
      clientId: app?.clientId,
      ...(t ? { via: t.via === 'crankhog' ? ('crankhog' as const) : ('own' as const) } : {}),
      shared: !!this.server,
    }
  }

  /**
   * Forgets the tokens here (and, through cloud sync, on the rider's other
   * Macs), then tells Strava, which takes CrankHog off the rider's Strava apps
   * and frees its place among the riders CrankHog's app may have. Telling
   * Strava is best effort: the rider is disconnected here either way.
   */
  async disconnect(): Promise<void> {
    const t = this.tokens()
    this.secrets.delete(SECRET_TOKENS)
    if (!t) return
    try {
      if (t.via === 'crankhog') {
        await this.server?.revoke(t.refreshToken)
        return
      }
      const app = this.app()
      if (!app) return
      await requestText(this.endpoints.revoke, {
        method: 'POST',
        headers: { authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: t.refreshToken }).toString(),
        timeoutMs: 10_000,
      })
    } catch {
      // Strava keeps the authorization until the rider removes CrankHog under My Apps on Strava.
    }
  }

  // ---- OAuth -------------------------------------------------------------

  /**
   * Runs the OAuth dance: opens the system browser at Strava's consent page
   * and waits for the redirect on a one-shot loopback listener bound to
   * 127.0.0.1 (Strava accepts 127.0.0.1/localhost as callback domains).
   */
  async connect(openExternal: (url: string) => Promise<void>, opts: { via?: StravaVia; timeoutMs?: number } = {}): Promise<StravaTokens> {
    const via = opts.via ?? 'own'
    const timeoutMs = opts.timeoutMs ?? 5 * 60_000
    const own = via === 'own' ? this.app() : null
    if (via === 'own' && !own) throw new Error('Add your Strava API app Client ID and Secret first')
    const viaServer = via === 'crankhog' ? this.server : null
    if (via === 'crankhog' && !viaServer) throw new Error('This build of CrankHog can’t use its own Strava app. Use your own Strava API app instead.')
    const clientId = own?.clientId ?? CRANKHOG_STRAVA_CLIENT_ID
    const state = randomBytes(24).toString('hex')
    const { server, port, code } = await listenForCode({
      path: '/strava/callback',
      expectedState: state,
      timeoutMs,
      provider: 'Strava',
      successMessage: 'Strava connected. You can close this tab and get back on the bike.',
    })
    try {
      const redirect = `http://127.0.0.1:${port}/strava/callback`
      const url = new URL(this.endpoints.authorize)
      url.searchParams.set('client_id', clientId)
      url.searchParams.set('redirect_uri', redirect)
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('approval_prompt', 'auto')
      url.searchParams.set('scope', 'activity:write')
      url.searchParams.set('state', state)
      await openExternal(url.toString())
      const authCode = await code
      const res = viaServer
        ? await viaServer.exchange(authCode)
        : await requestJson<TokenResponse>(this.endpoints.token, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ client_id: own!.clientId, client_secret: own!.clientSecret, code: authCode, grant_type: 'authorization_code' }),
          })
      const tokens: StravaTokens = viaServer ? { ...toTokens(res), via: 'crankhog' } : toTokens(res)
      this.secrets.setJson(SECRET_TOKENS, tokens)
      return tokens
    } finally {
      server.close()
    }
  }

  /**
   * Called when Strava refuses the refresh token. Strava rotates refresh
   * tokens, and with cloud sync another Mac may have rotated this one: the
   * hook fetches the newest tokens, and the refresh is tried once more.
   */
  refreshRefused: (() => Promise<void>) | null = null

  /** A valid access token, refreshing (and persisting the rotated refresh token) when < 1 h is left. */
  async accessToken(): Promise<string> {
    try {
      return await this.accessTokenOnce()
    } catch (e) {
      if (!(e instanceof HttpError) || (e.status !== 400 && e.status !== 401) || !this.refreshRefused) throw e
      const before = this.tokens()?.refreshToken
      await this.refreshRefused().catch(() => undefined)
      if (this.tokens()?.refreshToken === before) throw e
      return this.accessTokenOnce()
    }
  }

  private async accessTokenOnce(): Promise<string> {
    const t = this.tokens()
    if (!t) throw new Error('Strava is not connected')
    if (t.expiresAt - this.nowS() > 3600) return t.accessToken
    const res = await this.refreshed(t)
    const next = { ...t, ...toTokens(res), athleteName: t.athleteName, athleteId: t.athleteId }
    this.secrets.setJson(SECRET_TOKENS, next)
    return next.accessToken
  }

  /** New tokens, from whichever app these came from. */
  private async refreshed(t: StravaTokens): Promise<TokenResponse> {
    if (t.via === 'crankhog') {
      if (!this.server) throw new Error('This build of CrankHog can’t reach its Strava app. Connect Strava again in Settings → Integrations.')
      return this.server.refresh(t.refreshToken)
    }
    const app = this.app()
    if (!app) throw new Error('Strava is not connected')
    return requestJson<TokenResponse>(this.endpoints.token, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, grant_type: 'refresh_token', refresh_token: t.refreshToken }),
    })
  }

  // ---- upload ----------------------------------------------------------------

  /**
   * Uploads a FIT file and waits for processing. Duplicate uploads (same
   * external_id or identical file) resolve to the existing activity.
   */
  async uploadFit(
    upload: { bytes: Uint8Array; fileName: string; name: string; description?: string; externalId: string },
    opts: { pollMs?: number; maxWaitMs?: number; sleep?: (ms: number) => Promise<void> } = {},
  ): Promise<{ activityId: string; duplicate: boolean }> {
    const token = await this.accessToken()
    const form = new FormData()
    form.set('file', new Blob([upload.bytes.slice()], { type: 'application/octet-stream' }), upload.fileName)
    form.set('data_type', 'fit')
    form.set('name', upload.name)
    if (upload.description) form.set('description', upload.description)
    // No trainer flag: Strava hides the map of anything marked as a trainer ride, and a
    // VirtualRide is indoor already (it's how journeys and route rides keep their map).
    form.set('sport_type', 'VirtualRide')
    form.set('external_id', upload.externalId)

    const created = await requestJson<UploadStatus>(`${this.endpoints.api}/uploads`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    })
    const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
    // Each look counts against the app's read limit, which CrankHog's own app shares
    // among all its riders: start at 2 s and back off to 10 s.
    let pollMs = Math.max(1000, opts.pollMs ?? 2000)
    const deadline = Date.now() + (opts.maxWaitMs ?? 120_000)
    let status = created
    for (;;) {
      const done = interpret(status)
      if (done) return done
      if (Date.now() > deadline) throw new Error('Strava is still processing the upload; it will appear shortly')
      await sleep(pollMs)
      pollMs = Math.min(10_000, Math.round(pollMs * 1.5))
      status = await requestJson<UploadStatus>(`${this.endpoints.api}/uploads/${status.id_str ?? status.id}`, {
        headers: { authorization: `Bearer ${await this.accessToken()}` },
      })
    }
  }
}

interface UploadStatus {
  id: number
  id_str?: string
  error: string | null
  status: string
  activity_id: number | null
}

function interpret(s: UploadStatus): { activityId: string; duplicate: boolean } | null {
  if (s.activity_id) return { activityId: String(s.activity_id), duplicate: false }
  if (s.error) {
    const dup = /duplicate of .*?(\d{5,})/i.exec(s.error)
    if (dup) return { activityId: dup[1]!, duplicate: true }
    throw new HttpError(`Strava rejected the upload: ${s.error}`, 400, s.error)
  }
  return null
}

function toTokens(r: TokenResponse): StravaTokens {
  const name = [r.athlete?.firstname, r.athlete?.lastname].filter(Boolean).join(' ') || undefined
  return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: r.expires_at, athleteName: name, athleteId: r.athlete?.id }
}
