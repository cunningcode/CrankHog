// The strava-oauth Edge Function (see handler.ts). Deploy with JWT checks off,
// since riders who never made a CrankHog account connect Strava from the Mac
// too, and Strava's redirect carries no CrankHog session (the web and iPhone
// apps' own calls are checked in the handler):
//   npx supabase functions deploy strava-oauth --no-verify-jwt
// Its secrets (Supabase dashboard → Edge Functions → Secrets):
//   STRAVA_CLIENT_SECRET, and STRAVA_CLIENT_ID if it isn't CrankHog's 283634
//   optional: STRAVA_REDIRECT_URI (default <project>/functions/v1/strava-oauth/callback; its host must be the
//   app's Authorization Callback Domain on strava.com/settings/api), STRAVA_DONE_URL (default
//   https://crankhog.app/strava/)
// Setup notes: docs/CLOUD.md, "Strava".
import { handle, type Db } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}

const url = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')

/** The service role's key: the legacy JWT, or the first of the new secret keys. */
function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
    return Object.values(keys)[0] ?? ''
  } catch {
    return ''
  }
}

const key = serviceKey()
// a new-style secret key goes in apikey alone; the legacy one is a JWT that also goes as the bearer
const serviceHeaders: Record<string, string> = key.startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` }

const db: Db | null =
  url && key
    ? {
        async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
          const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...serviceHeaders, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(10_000) })
          if (!res.ok) throw new Error(`${fn}: ${res.status}`)
          const text = await res.text()
          return (text ? JSON.parse(text) : null) as T
        },
        async user(jwt: string): Promise<string | null> {
          const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(10_000) })
          if (!res.ok) return null
          const u = (await res.json()) as { id?: unknown }
          return typeof u.id === 'string' ? u.id : null
        },
      }
    : null

const clientId = Deno.env.get('STRAVA_CLIENT_ID') ?? '283634'
const clientSecret = Deno.env.get('STRAVA_CLIENT_SECRET')
const app = clientSecret
  ? {
      clientId,
      clientSecret,
      callbackUrl: Deno.env.get('STRAVA_REDIRECT_URI') ?? (url ? `${url}/functions/v1/strava-oauth/callback` : undefined),
      doneUrl: Deno.env.get('STRAVA_DONE_URL') ?? 'https://crankhog.app/strava/',
    }
  : null

Deno.serve((req) => handle(req, { app, db }))
