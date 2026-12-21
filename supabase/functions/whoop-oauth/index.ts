// The whoop-oauth Edge Function (see handler.ts): WHOOP's sign-in, reads,
// disconnect and webhook. Deploy with JWT checks off, since WHOOP's redirect
// and webhooks carry no CrankHog session (the rider's own calls are checked in
// the handler):
//   npx supabase functions deploy whoop-oauth --no-verify-jwt
// Its secrets (Supabase dashboard → Edge Functions → Secrets):
//   WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET (developer-dashboard.whoop.com, the CrankHog app)
//   optional: WHOOP_REDIRECT_URI (default <project>/functions/v1/whoop-oauth/callback, which must match a redirect
//   URL in the dashboard), WHOOP_DONE_URL (default https://crankhog.app/whoop/)
// In the dashboard, the webhook URL is <project>/functions/v1/whoop-oauth/webhook, model version v2.
// Setup notes: docs/CLOUD.md, "WHOOP".
import { handle, type Db } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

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

const db: Db = {
  async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...serviceHeaders, 'content-type': 'application/json' }, body: JSON.stringify(args) })
    if (!res.ok) throw new Error(`${fn}: ${res.status}`)
    const text = await res.text()
    return (text ? JSON.parse(text) : null) as T
  },
  async user(jwt: string): Promise<string | null> {
    const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, authorization: `Bearer ${jwt}` } })
    if (!res.ok) return null
    const u = (await res.json()) as { id?: unknown }
    return typeof u.id === 'string' ? u.id : null
  },
}

const clientId = Deno.env.get('WHOOP_CLIENT_ID')
const clientSecret = Deno.env.get('WHOOP_CLIENT_SECRET')
const app =
  clientId && clientSecret && url && key
    ? {
        clientId,
        clientSecret,
        callbackUrl: Deno.env.get('WHOOP_REDIRECT_URI') ?? `${url}/functions/v1/whoop-oauth/callback`,
        doneUrl: Deno.env.get('WHOOP_DONE_URL') ?? 'https://crankhog.app/whoop/',
      }
    : null

const defer = typeof EdgeRuntime !== 'undefined' ? (p: Promise<unknown>) => EdgeRuntime!.waitUntil(p) : undefined

Deno.serve((req) => handle(req, { app, db, defer }))
