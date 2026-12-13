// The garmin-oauth Edge Function (see handler.ts): Garmin Connect's sign-in,
// disconnect and push webhook. Deploy with JWT checks off, since Garmin's
// redirect and pushes carry no CrankHog session (the rider's own calls are
// checked in the handler):
//   npx supabase functions deploy garmin-oauth --no-verify-jwt
// Its secrets (Supabase dashboard → Edge Functions → Secrets):
//   GARMIN_CLIENT_ID, GARMIN_CLIENT_SECRET (Garmin's developer portal, the CrankHog app)
//   GARMIN_WEBHOOK_SECRET: 32 or more random characters, the last part of the webhook's URL; without it Garmin's
//   pushes aren't taken
//   GARMIN_SWEEP_SECRET: another 32 or more, the last part of the hourly sweep's URL (never the webhook's)
//   optional: GARMIN_REDIRECT_URI (default <project>/functions/v1/garmin-oauth/callback, which must match the
//   portal's OAuth redirect URL), GARMIN_DONE_URL (default https://crankhog.app/garmin/)
// In Garmin's API Tools (apis.garmin.com/tools/endpoints), every push this uses points at
// <project>/functions/v1/garmin-oauth/webhook/<GARMIN_WEBHOOK_SECRET>. The hourly sweep (pg_cron, migration
// *_garmin_fixes.sql) calls <project>/functions/v1/garmin-oauth/sweep/<GARMIN_SWEEP_SECRET>, kept in
// Vault as 'garmin.sweep_url'. Setup notes: docs/CLOUD.md, "Garmin Connect".
import { handle, type Db, type FileStore } from './handler.ts'
import type { ParsedFit } from './handler-detail.ts'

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

const clientId = Deno.env.get('GARMIN_CLIENT_ID')
const clientSecret = Deno.env.get('GARMIN_CLIENT_SECRET')
const app =
  clientId && clientSecret && url && key
    ? {
        clientId,
        clientSecret,
        callbackUrl: Deno.env.get('GARMIN_REDIRECT_URI') ?? `${url}/functions/v1/garmin-oauth/callback`,
        doneUrl: Deno.env.get('GARMIN_DONE_URL') ?? 'https://crankhog.app/garmin/',
        webhookSecret: Deno.env.get('GARMIN_WEBHOOK_SECRET') ?? null,
        sweepSecret: Deno.env.get('GARMIN_SWEEP_SECRET') ?? null,
      }
    : null

// the rider's own storage folder, through Storage's API as the service role (garmin/<id>.fit activity files, and
// garmin/detail/ for what's read from them and the samples)
const BUCKET = 'crankhog'
const files: FileStore = {
  async put(path, bytes) {
    const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: { ...serviceHeaders, 'content-type': 'application/octet-stream', 'x-upsert': 'true' }, body: bytes })
    if (!res.ok) throw new Error(`storage put: ${res.status}`)
  },
  // every file directly under the prefix, a page at a time (a rider's activity files run past a thousand)
  async list(prefix) {
    const out: { name: string; createdAt: number }[] = []
    for (let offset = 0; ; ) {
      const res = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, { method: 'POST', headers: { ...serviceHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000, offset }) })
      // never a part of the list: a drop that read half would leave the rest behind for good
      if (!res.ok) throw new Error(`storage list: ${res.status}`)
      const rows = (await res.json()) as { name?: unknown; id?: unknown; created_at?: unknown }[]
      if (!Array.isArray(rows) || rows.length === 0) return out
      for (const r of rows) if (typeof r.name === 'string' && r.id) out.push({ name: r.name, createdAt: typeof r.created_at === 'string' ? Date.parse(r.created_at) : 0 })
      offset += rows.length
    }
  },
  async remove(paths) {
    const res = await fetch(`${url}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: { ...serviceHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) })
    if (!res.ok) throw new Error(`storage remove: ${res.status}`)
  },
}

// Garmin's FIT files, read as the apps read them (fit-file-parser, 'list' mode), for what only the file holds; loaded
// only when a file comes, so sign-ins and status calls never pay for it
const decodeFit = async (bytes: Uint8Array): Promise<ParsedFit> => {
  const { default: FitParser } = await import('npm:fit-file-parser@6.1.2')
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return (await new FitParser({ mode: 'list', force: true }).parseAsync(ab)) as ParsedFit
}

const defer = typeof EdgeRuntime !== 'undefined' ? (p: Promise<unknown>) => EdgeRuntime!.waitUntil(p) : undefined

// not set up: say which setting is missing (its name only), so whoever sets the secrets can tell
const missing = [!clientId && 'GARMIN_CLIENT_ID', !clientSecret && 'GARMIN_CLIENT_SECRET', !url && 'SUPABASE_URL', !key && 'a service role key'].filter(Boolean).join(', ')
const notSetUp = () => new Response(JSON.stringify({ message: `Garmin Connect isn’t set up on this server (missing ${missing})` }), { status: 503, headers: { 'content-type': 'application/json' } })

Deno.serve((req) => (app ? handle(req, { app, db, files, defer, decodeFit }) : notSetUp()))
