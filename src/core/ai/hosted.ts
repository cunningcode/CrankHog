// AI set up for you (supabase/functions/ai's `crankhog` provider): the words the web and Mac apps use for its plans.
// The prices themselves are Paddle's (supabase/functions/billing reads them, each tagged with its plan and cycle, and
// the app asks it), set as tax added on top, so nothing here names a price. Every plan is at cost: what the AI costs,
// CrankHog keeping only what a rider leaves unused. The iPhone app never shows a price (App Review 3.1.1).

export const HOSTED_PLANS = ['standard', 'plus', 'max'] as const
export type HostedPlan = (typeof HOSTED_PLANS)[number]
export type HostedCycle = 'month' | 'year'

/** One plan's prices in US cents, before tax: by the month, by the year, and an extra month; null where not sold. */
export interface HostedPlanPrice {
  plan: HostedPlan
  month: number | null
  year: number | null
  extra: number | null
}

export const HOSTED_PLAN_NAME: Record<HostedPlan, string> = { standard: 'Standard', plus: 'Plus', max: 'Max' }
/** How much each is for, in words: a rough guide, since a month's AI is a sum of money, not a count of chats. */
export const HOSTED_PLAN_FOR: Record<HostedPlan, string> = {
  standard: 'A few coach chats a week',
  plus: 'Coach chats most days',
  max: 'Heavy use: long plans and lots of chats',
}

export const isHostedPlan = (v: unknown): v is HostedPlan => (HOSTED_PLANS as readonly unknown[]).includes(v)

/** "$2.99". */
export const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** What a year saves over twelve months, in whole percent (5 for $33.99 against $2.99 a month), or 0. */
export function yearSaving(month: number | null, year: number | null): number {
  if (!month || !year || month <= 0) return 0
  return Math.max(0, Math.round((1 - year / (12 * month)) * 100))
}

/** "$2.99 a month", "$33.99 a year". */
export const priceWords = (cents: number, cycle: HostedCycle): string => `${dollars(cents)} a ${cycle}`

/** Extra months bought and not used yet, in words: "about half a month", "about 1.5 months"; null with none to speak of. */
export function extraWords(months: number): string | null {
  if (!(months >= 0.05)) return null
  if (months < 0.95) return months >= 0.45 && months <= 0.55 ? 'about half a month' : `about ${Math.round(months * 100)}% of a month`
  const n = Math.round(months * 10) / 10
  return n === 1 ? 'about a month' : `about ${n} months`
}
