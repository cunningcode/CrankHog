// The billing Edge Function (see handler.ts): paying for AI set up for you, through Paddle. Deploy with JWT checks
// off, as the ai, Strava and Garmin functions are (the handler checks the rider's session itself, and Paddle's
// events carry none: they're checked by their signature):
//   npx supabase functions deploy billing --no-verify-jwt
// Secrets (Supabase dashboard → Edge Functions → Secrets); with any missing, the function says it isn't set up:
//   PADDLE_API_KEY         a Paddle API key that may write transactions, customer portal sessions, subscriptions
//                          (cancelling one for a deleted account, or a second one) and adjustments (refunding a second
//                          subscription), and read subscriptions, prices and adjustments
//   PADDLE_WEBHOOK_SECRET  the secret of the notification destination pointed at …/functions/v1/billing/webhook, sent
//                          transaction.completed and every subscription event
// The prices are found in Paddle by their custom data (../_shared/ai-plans.ts), each set as tax added on top, so tax
// never comes out of them.
//   PADDLE_ENV             sandbox (Paddle's test mode) or live; sandbox unless it says live
//   BILLING_SIGNING_SECRET this server's own random secret (32+ characters) for signing a checkout's rider: never
//                          change it while checkouts are open, or their riders' events name no one
// Setup notes: docs/CLOUD.md, "AI set up for you".
import { handle, type Db, type Paddle } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}

const url = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')

/** The first of a JSON map of keys Supabase gives functions (SUPABASE_SECRET_KEYS). */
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

const apiKey = Deno.env.get('PADDLE_API_KEY') ?? ''
const webhookSecret = Deno.env.get('PADDLE_WEBHOOK_SECRET') ?? ''
const signingSecret = Deno.env.get('BILLING_SIGNING_SECRET') ?? ''
const paddle: Paddle | null =
  apiKey && webhookSecret && signingSecret.length >= 32 ? { apiKey, webhookSecret, signingSecret, sandbox: Deno.env.get('PADDLE_ENV') !== 'live' } : null

Deno.serve((req) => handle(req, { db, paddle }))
