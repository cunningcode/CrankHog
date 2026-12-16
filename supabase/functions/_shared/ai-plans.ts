// The plans of AI set up for you, shared by the ai function (what a rider's month of AI comes to) and the billing
// function (which Paddle price is which). Every plan is sold at cost: a month's AI is what its price brings in once
// Paddle's fee is taken, and CrankHog keeps only what a rider leaves unused. CrankHog itself stays free.
//
// The prices live in Paddle, each tagged in its custom data: `crankhog` the plan (standard, plus or max) and `cycle`
// month, year (a recurring price billed that often) or extra (a one-time price: an extra month of the plan's AI, at
// its monthly price). Nothing here names a price id, so the sandbox and live catalogues work alike, and a price can
// change in Paddle without a release. Plain TypeScript, no imports: Deno serves it, Node tests it.

export const PLANS = ['standard', 'plus', 'max'] as const
export type PlanId = (typeof PLANS)[number]
export type Cycle = 'month' | 'year' | 'extra'

/** Paddle's fee on each payment: 5 % and 50 cents. */
export const PADDLE_FEE = { percent: 5, cents: 50 }
/** A plan kept before plans had prices (none was sold): taken as the cheapest, $2.99 a month. */
const FALLBACK = { cents: 299, cycle: 'month' }

/**
 * A plan's month of AI, in millionths of a dollar: its price (cents, before tax, which Paddle adds on top) less
 * Paddle's fee, a twelfth of that for a yearly plan, whose AI runs a month at a time. An extra month is its price's
 * worth the same way (cycle month). Paddle takes its fee on the total with tax, so a taxed sale leaves a few cents less.
 */
export function planMicro(cents: number | null, cycle: string | null): number {
  const known = typeof cents === 'number' && Number.isInteger(cents) && cents > 0
  return Math.floor(netMicro(known ? cents : FALLBACK.cents) / ((known ? cycle : FALLBACK.cycle) === 'year' ? 12 : 1))
}

/** What a payment of `cents` (before tax) brings in once Paddle's fee is taken, in millionths of a dollar. */
export function netMicro(cents: number): number {
  // 10,000 millionths a cent, whole numbers throughout
  return Math.max(0, Math.round(cents) * (100 - PADDLE_FEE.percent) * 100 - PADDLE_FEE.cents * 10_000)
}

/** Months a cycle's payment covers. */
export const monthsOf = (cycle: string | null): number => (cycle === 'year' ? 12 : 1)

/** One of CrankHog's AI prices in Paddle. */
export interface PriceInfo {
  id: string
  plan: PlanId
  cycle: Cycle
  /** US cents, before tax. */
  cents: number
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * A Paddle price entity read as one of CrankHog's AI prices, or null: tagged with a plan and cycle, in US dollars, and
 * billed as its cycle says (every month, every year, or once), where it says how it's billed.
 */
export function priceInfo(p: unknown): PriceInfo | null {
  if (!isPlain(p) || typeof p.id !== 'string' || !p.id.startsWith('pri_')) return null
  const c = isPlain(p.custom_data) ? p.custom_data : {}
  const plan = (PLANS as readonly unknown[]).includes(c.crankhog) ? (c.crankhog as PlanId) : null
  const cycle = c.cycle === 'month' || c.cycle === 'year' || c.cycle === 'extra' ? c.cycle : null
  const u = isPlain(p.unit_price) ? p.unit_price : {}
  const cents = typeof u.amount === 'string' && /^\d{1,7}$/.test(u.amount) ? Number(u.amount) : NaN
  if (!plan || !cycle || u.currency_code !== 'USD' || !(cents > 0)) return null
  if ('billing_cycle' in p) {
    const b = isPlain(p.billing_cycle) ? p.billing_cycle : null
    const ok = cycle === 'extra' ? b === null : b !== null && b.interval === cycle && b.frequency === 1
    if (!ok) return null
  }
  return { id: p.id, plan, cycle, cents }
}
