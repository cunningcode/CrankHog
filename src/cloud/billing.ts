// Paying for AI set up for you (the `ai` function's `crankhog` provider), through CrankHog's billing function
// (supabase/functions/billing), which sells it through Paddle. The app only ever gets a Paddle page to open: the
// checkout, or the page for managing the subscription. The web and Mac apps ask; the iPhone app never does.
import type { SupabaseClient } from '@supabase/supabase-js'

const FUNCTION = 'billing'
const QUICK_MS = 20_000

export interface BillingLink {
  url: string | null
  error?: string
  /** `active`: AI is set up already. `none`: nothing to manage yet. */
  code?: string
}

export class BillingApi {
  constructor(private readonly client: SupabaseClient) {}

  /** A Paddle checkout for the signed-in rider. */
  checkout(): Promise<BillingLink> {
    return this.link('checkout')
  }

  /** Paddle's page for the rider's subscription: cancel, or change the card. */
  portal(): Promise<BillingLink> {
    return this.link('portal')
  }

  /** Ends the rider's subscription at once: their account is being deleted. Throws when the server can't. */
  async cancel(): Promise<void> {
    const { error } = await this.client.functions.invoke(FUNCTION, { body: { op: 'cancel' }, timeout: QUICK_MS })
    if (error) throw error instanceof Error ? error : new Error('cancel')
  }

  private async link(op: 'checkout' | 'portal'): Promise<BillingLink> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body: { op }, timeout: QUICK_MS })
    if (!error) {
      const url = data && typeof data === 'object' && typeof (data as { url?: unknown }).url === 'string' ? (data as { url: string }).url : null
      return url?.startsWith('https://') ? { url } : { url: null, error: 'CrankHog’s server answered in a way this version doesn’t understand.' }
    }
    const res = (error as { context?: unknown }).context
    if (!(res instanceof Response)) return { url: null, error: 'CrankHog’s server couldn’t be reached. Check the connection and try again.' }
    const body = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null
    return {
      url: null,
      error: typeof body?.message === 'string' ? body.message : 'CrankHog’s server couldn’t do that just now. Try again in a minute.',
      ...(typeof body?.code === 'string' ? { code: body.code } : {}),
    }
  }
}
