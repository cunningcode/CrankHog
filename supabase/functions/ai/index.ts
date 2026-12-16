// The ai Edge Function (see handler.ts): the web and iPhone apps' way to the
// rider's own AI provider, with the key kept in their account. Deploy with JWT
// checks off, as the Strava and Garmin functions are (the handler checks the
// rider's session itself, and the browser's CORS check carries none):
//   npx supabase functions deploy ai --no-verify-jwt
// Optional secrets (Supabase dashboard → Edge Functions → Secrets):
//   AI_MAX_SECONDS  the longest one call may run, default 140 (the free plan's wall clock is 150 s; on a paid plan,
//                   whose is 400 s, 390 lets long plan imports finish)
//   AI_DAILY_CALLS  calls a rider may make a UTC day, default 300
// AI set up for riders, on CrankHog's own key (offered only once its key is set):
//   CRANKHOG_ANTHROPIC_KEY   CrankHog's Claude key: make it in a workspace of its own with a monthly spend limit
//   AI_HOSTED_ALLOWANCE_USD  a rider's month of AI on the main models, default 2.75; past it, the small model
//   AI_HOSTED_CEILING_USD    a rider's month of AI in all, default 3.24; past it, nothing until the paid month ends
// Setup notes: docs/CLOUD.md, "AI on the web and iPhone" and "AI set up for you".
import { DAILY_CALLS, HOSTED_ALLOWANCE_USD, HOSTED_CEILING_USD, MAX_CALL_MS, handle, type Db, type Hosted } from './handler.ts'

/** Supabase's edge runtime: keeps the worker alive for work past the response. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}

const url = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')

/** The first of a JSON map of keys Supabase gives functions (SUPABASE_SECRET_KEYS, SUPABASE_PUBLISHABLE_KEYS). */
function firstOf(name: string): string {
  try {
    const keys = JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>
    return Object.values(keys)[0] ?? ''
  } catch {
    return ''
  }
}

/** The service role's key: the legacy JWT, or the first of the new secret keys. */
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || firstOf('SUPABASE_SECRET_KEYS')
/** The project's publishable key, which calls made as the rider go with: the legacy anon key, or the first new one. */
const publishable = Deno.env.get('SUPABASE_ANON_KEY') || firstOf('SUPABASE_PUBLISHABLE_KEYS')
// a new-style secret key goes in apikey alone; the legacy one is a JWT that also goes as the bearer
const serviceHeaders: Record<string, string> = key.startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` }

/** An HTTP failure from the database, with its status (401: the rider's session was refused). */
const failed = (fn: string, status: number) => Object.assign(new Error(`${fn}: ${status}`), { status })

const db: Db | null =
  url && key
    ? {
        async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
          const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...serviceHeaders, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(10_000) })
          if (!res.ok) throw failed(fn, res.status)
          const text = await res.text()
          return (text ? JSON.parse(text) : null) as T
        },
        async user(jwt: string): Promise<string | null> {
          const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(10_000) })
          if (!res.ok) return null
          const u = (await res.json()) as { id?: unknown }
          return typeof u.id === 'string' ? u.id : null
        },
        // Vault through the Mac's own functions, under the rider's session: auth.uid() is theirs, so only their secrets
        async asRider<T>(jwt: string, fn: string, args: Record<string, unknown>, apikey?: string | null): Promise<T> {
          const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
            method: 'POST',
            headers: { apikey: publishable || apikey || '', authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
            body: JSON.stringify(args),
            signal: AbortSignal.timeout(10_000),
          })
          if (!res.ok) throw failed(fn, res.status)
          const text = await res.text()
          return (text ? JSON.parse(text) : null) as T
        },
      }
    : null

const seconds = Number(Deno.env.get('AI_MAX_SECONDS'))
const daily = Number(Deno.env.get('AI_DAILY_CALLS'))

/** Dollars from a secret, as millionths of a dollar, or the default. */
const micro = (name: string, fallback: number) => {
  const usd = Number(Deno.env.get(name))
  return Math.round((Number.isFinite(usd) && usd > 0 ? usd : fallback) * 1_000_000)
}
const hostedKey = Deno.env.get('CRANKHOG_ANTHROPIC_KEY') ?? ''
const hosted: Hosted | undefined = hostedKey
  ? { key: hostedKey, allowanceMicro: micro('AI_HOSTED_ALLOWANCE_USD', HOSTED_ALLOWANCE_USD), ceilingMicro: micro('AI_HOSTED_CEILING_USD', HOSTED_CEILING_USD) }
  : undefined

Deno.serve((req) =>
  handle(req, {
    db,
    maxCallMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : MAX_CALL_MS,
    dailyCalls: Number.isInteger(daily) && daily > 0 ? daily : DAILY_CALLS,
    ...(hosted ? { hosted } : {}),
    ...(typeof EdgeRuntime !== 'undefined' ? { waitUntil: (work: Promise<unknown>) => EdgeRuntime!.waitUntil(work) } : {}),
  }),
)
