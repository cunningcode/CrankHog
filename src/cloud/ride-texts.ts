// Texts when friends ride (core/community/ride-texts.ts): the rider's own row
// through the database (ride_texts_me, _set, _forget) and the texts function
// for anything that sends a text (a code to prove a number). The number goes
// up once, to the function, and never comes back down: only its last four.
import type { SupabaseClient } from '@supabase/supabase-js'
import { NO_ALERTS, readAlertsAvailable, readRideTexts, type AlertsAvailable, type RideTexts } from '@core/community/ride-texts'

const FUNCTION = 'texts'

export class RideTextsApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  /** What this server sends: texts once Twilio is set up, push once its keys are (the function says). */
  async available(): Promise<AlertsAvailable> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body: { op: 'status' } })
    return error ? NO_ALERTS : readAlertsAvailable(data)
  }

  /** This device wants a notification when a friend starts riding: a Web Push subscription or an APNs token. */
  async pushRegister(kind: 'web' | 'apns', endpoint: string, p256dh: string | null, auth: string | null, zone: string | null): Promise<void> {
    await this.check(this.client.rpc('push_register', { p_kind: kind, p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_zone: zone }))
  }

  async pushUnregister(endpoint: string): Promise<void> {
    await this.check(this.client.rpc('push_unregister', { p_endpoint: endpoint }))
  }

  /** The Mac app's own notes: which of the riders it saw start the rider may hear about now (and recorded). */
  async alertClaim(riders: string[], zone: string | null): Promise<{ userId: string; name: string }[]> {
    const rows = (await this.check(this.client.rpc('ride_alert_claim', { p_riders: riders, p_zone: zone }))) as { rider?: unknown; rider_name?: unknown }[] | null
    return (rows ?? []).flatMap((r) => (typeof r.rider === 'string' ? [{ userId: r.rider, name: typeof r.rider_name === 'string' ? r.rider_name : 'Rider' }] : []))
  }

  async pushRegistered(endpoint: string): Promise<boolean> {
    return (await this.check(this.client.rpc('push_registered', { p_endpoint: endpoint }))) === true
  }

  async me(): Promise<RideTexts> {
    return readRideTexts(await this.check(this.client.rpc('ride_texts_me')))
  }

  /** Texts on or off, and whether friends hear when this rider starts; null leaves one as it is. */
  async set(on: boolean | null, tellFriends: boolean | null, zone: string | null): Promise<RideTexts> {
    await this.check(this.client.rpc('ride_texts_set', { p_on: on, p_tell: tellFriends, p_zone: zone }))
    return this.me()
  }

  async forget(): Promise<RideTexts> {
    await this.check(this.client.rpc('ride_texts_forget'))
    return this.me()
  }

  /** Texts a code to `phone` (E.164). */
  async sendCode(phone: string): Promise<void> {
    await this.call({ op: 'code', phone })
  }

  /** The code the rider typed: right, and the number is proven and texts are on. */
  async verify(code: string, zone: string | null): Promise<RideTexts> {
    await this.call({ op: 'verify', code, zone })
    return this.me()
  }

  private async call(body: Record<string, unknown>): Promise<void> {
    const { error } = await this.client.functions.invoke(FUNCTION, { body })
    if (!error) return
    const res = (error as { context?: unknown }).context
    const said = res instanceof Response ? ((await res.json().catch(() => null)) as { message?: unknown } | null) : null
    throw new Error(typeof said?.message === 'string' ? said.message : 'CrankHog’s server couldn’t be reached. Try again in a minute.')
  }
}
