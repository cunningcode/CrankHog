// The intervals-oauth Edge Function (see handler.ts): the web and iPhone apps'
// way to intervals.icu, with the sign-in kept in the rider's account. Deploy
// with JWT checks off, since intervals.icu's redirect carries no CrankHog
// session (the rider's own calls are checked in the handler):
//   npx supabase functions deploy intervals-oauth --no-verify-jwt
// Its secrets (Supabase dashboard → Edge Functions → Secrets):
//   INTERVALS_CLIENT_ID, INTERVALS_CLIENT_SECRET (intervals.icu → Settings → Apps, the CrankHog app)
//   optional: INTERVALS_REDIRECT_URI (default <project>/functions/v1/intervals-oauth/callback, which must match a
//   redirect URL on the app), INTERVALS_DONE_URL (default https://crankhog.app/intervals/)
// Setup notes: docs/CLOUD.md, "intervals.icu on the web and iPhone".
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

const clientId = Deno.env.get('INTERVALS_CLIENT_ID')
const clientSecret = Deno.env.get('INTERVALS_CLIENT_SECRET')
const app =
  clientId && clientSecret && url && key
    ? {
        clientId,
        clientSecret,
        callbackUrl: Deno.env.get('INTERVALS_REDIRECT_URI') ?? `${url}/functions/v1/intervals-oauth/callback`,
        doneUrl: Deno.env.get('INTERVALS_DONE_URL') ?? 'https://crankhog.app/intervals/',
      }
    : null

Deno.serve((req) => handle(req, { app, db }))
