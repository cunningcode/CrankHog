// Usage stats in the cloud (supabase/migrations/*_usage_stats.sql, core/usage/usage-events.ts): the rider's own events
// in batches, and their switch, which every device and the database's own triggers obey.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { UsageEvent, UsagePlatform } from '@core/usage/usage-events'
import { readReport, type UsageReport } from '@core/usage/report'

export class UsageApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  /** Sends a batch (at most 50); returns how many the database kept (none while the rider has it off). */
  async track(platform: UsagePlatform, version: string, session: string, events: readonly UsageEvent[]): Promise<number> {
    const kept = await this.check(
      this.client.rpc('usage_track', {
        p_platform: platform,
        p_version: version,
        p_session: session,
        p_events: events.map((e) => ({ name: e.name, at: Math.round(e.at), props: e.props })),
      }),
    )
    return typeof kept === 'number' ? kept : 0
  }

  /** Whether the rider shares usage stats (on until they turn it off). */
  async on(): Promise<boolean> {
    return (await this.check(this.client.rpc('usage_on'))) !== false
  }

  /** Turns the rider's usage stats on or off, for every device. */
  async set(on: boolean): Promise<boolean> {
    return (await this.check(this.client.rpc('usage_set', { p_on: on }))) !== false
  }

  /** Whether the signed-in account may read the admin page's report (*_usage_admin.sql). */
  async isAdmin(): Promise<boolean> {
    return (await this.check(this.client.rpc('usage_is_admin'))) === true
  }

  /** The admin page's report; null for anyone who isn't an admin. */
  async report(): Promise<UsageReport | null> {
    return readReport(await this.check(this.client.rpc('usage_report')))
  }
}
