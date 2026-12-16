// The texts function (see handler.ts): a text when a friend starts riding.
// Deploy with JWT checks off, as the other functions are (the handler checks
// the rider's session itself, and the trigger's call carries none):
//   npx supabase functions deploy texts --no-verify-jwt
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   TWILIO_ACCOUNT_SID  the Twilio account (AC…)
//   TWILIO_AUTH_TOKEN   its auth token
//   TWILIO_FROM         the verified toll-free number (+1…) or a Messaging Service (MG…) holding it
//   TEXTS_SECRET        a long random string; Vault's `texts.ride_url` ends /ride/<it>
// Push notifications (free; each works on its own, texts or not):
//   VAPID_PUBLIC_KEY    the web app's: base64url of the 65-byte public key (`npx web-push generate-vapid-keys`)
//   VAPID_PRIVATE_KEY   its private key, base64url
//   VAPID_SUBJECT       optional, default mailto:crankhogapp@gmail.com
//   APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY   the iPhone app's: an APNs auth key (.p8, its whole PEM in APNS_KEY)
//   APNS_TOPIC          optional, default the app's bundle id
// Until those are set the app offers no texts or notifications. Setup: docs/CLOUD.md, "Texts when friends ride".
import { handle, type Db, type Twilio } from './handler.ts'
import type { Apns, Vapid } from './push.ts'

/** Supabase's edge runtime: keeps the worker alive for work past the response. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined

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

const sid = Deno.env.get('TWILIO_ACCOUNT_SID') ?? ''
const token = Deno.env.get('TWILIO_AUTH_TOKEN') ?? ''
const from = Deno.env.get('TWILIO_FROM') ?? ''
const twilio: Twilio | null = sid && token && from ? { accountSid: sid, authToken: token, from } : null
const secret = Deno.env.get('TEXTS_SECRET') ?? ''

const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const vapid: Vapid | null =
  vapidPublic && vapidPrivate ? { publicKey: vapidPublic, privateKey: vapidPrivate, subject: Deno.env.get('VAPID_SUBJECT') || 'mailto:crankhogapp@gmail.com' } : null
const apnsKeyId = Deno.env.get('APNS_KEY_ID') ?? ''
const apnsTeam = Deno.env.get('APNS_TEAM_ID') ?? ''
const apnsKey = Deno.env.get('APNS_KEY') ?? ''
const apns: Apns | null =
  apnsKeyId && apnsTeam && apnsKey ? { keyId: apnsKeyId, teamId: apnsTeam, key: apnsKey, topic: Deno.env.get('APNS_TOPIC') || 'io.github.raytfitzgerald.freegaz' } : null
// none of it works unless the trigger can reach this function
const reachable = secret.length >= 24

Deno.serve((req) =>
  handle(req, {
    db,
    twilio: reachable ? twilio : null,
    vapid: reachable ? vapid : null,
    apns: reachable ? apns : null,
    secret,
    ...(typeof EdgeRuntime !== 'undefined' ? { waitUntil: (work: Promise<unknown>) => EdgeRuntime!.waitUntil(work) } : {}),
  }),
)
