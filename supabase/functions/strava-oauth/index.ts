// The strava-oauth Edge Function (see handler.ts). Deploy with JWT checks off,
// since riders who never made a CrankHog account connect Strava too:
//   npx supabase functions deploy strava-oauth --no-verify-jwt
// and give it the app's secret (Supabase dashboard → Edge Functions → Secrets):
//   STRAVA_CLIENT_SECRET, and STRAVA_CLIENT_ID if it isn't CrankHog's 283634.
import { handle } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (req: Request) => Response | Promise<Response>): unknown
}

const clientId = Deno.env.get('STRAVA_CLIENT_ID') ?? '283634'
const clientSecret = Deno.env.get('STRAVA_CLIENT_SECRET')

Deno.serve((req) => handle(req, clientSecret ? { clientId, clientSecret } : null))
