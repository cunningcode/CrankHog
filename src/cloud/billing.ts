// Paying for AI set up for you (the `ai` function's `crankhog` provider), through CrankHog's billing function
// (supabase/functions/billing), which sells it through Paddle: the plans' prices, and a Paddle page to open (a plan's
// checkout, an extra month's, or the page for managing the subscription). The web and Mac apps ask; the iPhone app
// never does.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isHostedPlan, type HostedCycle, type HostedPlan, type HostedPlanPrice } from '@core/ai/hosted'

const FUNCTION = 'billing'
const QUICK_MS = 20_000

export interface BillingLink {
  url: string | null
  error?: string
  /** `active`: AI is set up already. `none`: nothing to manage, or that isn't on sale. */
  code?: string
}

export interface BillingPrices {
  plans: HostedPlanPrice[]
  error?: string
}

const UNREACHABLE = 'CrankHog’s server couldn’t be reached. Check the connection and try again.'
const ODD = 'CrankHog’s server answered in a way this version doesn’t understand.'

export class BillingApi {
  constructor(private readonly client: SupabaseClient) {}

  /** The plans on sale, with their prices in cents (Paddle's). */
  async prices(): Promise<BillingPrices> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body: { op: 'prices' }, timeout: QUICK_MS })
    if (error) return { plans: [], error: (await refusal(error)).error }
    const plans = data && typeof data === 'object' && Array.isArray((data as { plans?: unknown }).plans) ? (data as { plans: unknown[] }).plans : null
    if (!plans) return { plans: [], error: ODD }
    const cents = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 1_000_000 ? v : null)
    return {
      plans: plans.flatMap((p): HostedPlanPrice[] => {
        if (!p || typeof p !== 'object') return []
        const r = p as Record<string, unknown>
        return isHostedPlan(r.plan) && cents(r.month) ? [{ plan: r.plan, month: cents(r.month), year: cents(r.year), extra: cents(r.extra) }] : []
      }),
    }
  }

  /** A Paddle checkout of a plan for the signed-in rider. */
  checkout(plan: HostedPlan, cycle: HostedCycle): Promise<BillingLink> {
    return this.link({ op: 'checkout', plan, cycle })
  }

  /** A Paddle checkout of an extra month of the rider's plan's AI. */
  extra(): Promise<BillingLink> {
    return this.link({ op: 'extra' })
  }

  /** Paddle's page for the rider's subscription: cancel, or change the card. */
  portal(): Promise<BillingLink> {
    return this.link({ op: 'portal' })
  }

  /** Ends the rider's subscription at once: their account is being deleted. Throws when the server can't. */
  async cancel(): Promise<void> {
    const { error } = await this.client.functions.invoke(FUNCTION, { body: { op: 'cancel' }, timeout: QUICK_MS })
    if (error) throw error instanceof Error ? error : new Error('cancel')
  }

  private async link(body: Record<string, string>): Promise<BillingLink> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body, timeout: QUICK_MS })
    if (!error) {
      const url = data && typeof data === 'object' && typeof (data as { url?: unknown }).url === 'string' ? (data as { url: string }).url : null
      return url?.startsWith('https://') ? { url } : { url: null, error: ODD }
    }
    return { url: null, ...(await refusal(error)) }
  }
}

/** What the server said when it refused, or that it couldn't be reached. */
async function refusal(error: unknown): Promise<{ error: string; code?: string }> {
  const res = (error as { context?: unknown }).context
  if (!(res instanceof Response)) return { error: UNREACHABLE }
  const body = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null
  return {
    error: typeof body?.message === 'string' ? body.message : 'CrankHog’s server couldn’t do that just now. Try again in a minute.',
    ...(typeof body?.code === 'string' ? { code: body.code } : {}),
  }
}
