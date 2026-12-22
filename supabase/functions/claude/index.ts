// The claude Edge Function (see handler.ts): CrankHog as a connector in Claude,
// on the web and phone. Build the tools into it, then deploy with JWT checks
// off, since Claude comes with a token of its own (checked in the handler):
//   npm run build:claude
//   npx supabase functions deploy claude --no-verify-jwt
// Optional secrets (Supabase dashboard → Edge Functions → Secrets):
//   CLAUDE_APP_URL  the web app, where riders say yes, default https://raytfitzgerald.github.io/CrankHog/
//   CLAUDE_ISSUER   an address whose /.well-known/oauth-authorization-server is a copy of this function's, for a client
//                   that won't look for it here
//   CLAUDE_GARMIN_VIA_INTERVALS  'true' lets Claude read activities intervals.icu had from Garmin. Off: Garmin's
//                   agreement says its data goes on only to services Garmin has approved
// Setup notes: docs/CLOUD.md, "Claude on the web and phone".
import { handle, type Db } from './handler.ts'
import { toolsOver, type Bundle, type Store } from './runner.ts'
// @ts-expect-error made by npm run build:claude, and never committed
import * as bundle from './tools.gen.js'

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

const db: Db & Store = {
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
  async getBlob(path: string): Promise<Uint8Array> {
    const res = await fetch(`${url}/storage/v1/object/crankhog/${path}`, { headers: serviceHeaders })
    if (!res.ok) throw new Error(`storage: ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  },
  async putBlob(path: string, bytes: Uint8Array): Promise<void> {
    const res = await fetch(`${url}/storage/v1/object/crankhog/${path}`, { method: 'POST', headers: { ...serviceHeaders, 'content-type': 'application/octet-stream', 'x-upsert': 'true' }, body: bytes.slice() })
    if (!res.ok) throw new Error(`storage: ${res.status}`)
  },
}

const deps = {
  db,
  tools: toolsOver(bundle as unknown as Bundle, db, { garminViaIntervals: Deno.env.get('CLAUDE_GARMIN_VIA_INTERVALS') === 'true' }),
  base: `${url}/functions/v1/claude`,
  issuer: Deno.env.get('CLAUDE_ISSUER')?.replace(/\/+$/, '') || undefined,
  app: Deno.env.get('CLAUDE_APP_URL') ?? 'https://raytfitzgerald.github.io/CrankHog/',
}

Deno.serve((req) => handle(req, deps))
