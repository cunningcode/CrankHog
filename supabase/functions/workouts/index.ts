// The workouts Edge Function (see handler.ts): workouts from a rider's other
// apps. Deploy with JWT checks off, since an app comes with a key of its own
// (checked in the handler), never a CrankHog session:
//   npx supabase functions deploy workouts --no-verify-jwt
// It needs no secrets. Setup notes: docs/CLOUD.md, "Other workout apps".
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
const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json', ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }) }

const db: Db = {
  async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) })
    if (!res.ok) throw new Error(`${fn}: ${res.status}`)
    const text = await res.text()
    return (text ? JSON.parse(text) : null) as T
  },
}

Deno.serve((req) => handle(req, { db }))
