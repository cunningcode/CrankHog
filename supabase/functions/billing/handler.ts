// CrankHog's billing server: paying for AI set up for you (the `ai` function's `crankhog` provider), through Paddle,
// which sells it as the merchant of record (it charges the tax wherever the rider is). CrankHog itself stays free:
// this only pays for the AI, at what it costs (../_shared/ai-plans.ts: three plans, by the month or the year, and
// extra months; Paddle's own catalogue says which price is which, read here and kept ten minutes).
//
// From the app, with the rider's CrankHog session in Authorization (CORS open), POST JSON { op }:
//   prices    the plans and what each costs, answered { plans: [{ plan, month, year, extra }] } in cents
//   checkout  { plan, cycle }: a Paddle checkout for the rider (a transaction carrying their user id), answered { url }:
//             the site's checkout page (Paddle's default payment link) opens it. Refused while they have a plan that
//             isn't cancelled (paid up, past due or paused), while Paddle has a live subscription of theirs it hasn't
//             told this server of yet, or while their last checkout is paid and on its way; and (code `update`) for an
//             app from before plans, which asks with neither.
//   extra     a checkout for an extra month of their plan's AI (a one-time price), answered { url }: it goes in their
//             bank, which keeps from month to month and is used once a month's own AI is. Only with a plan paid up
//             and not set to end (an extra month bought then would never be used).
//   portal    Paddle's customer portal for the rider's subscription, answered { url }: cancel, or change the card.
//   cancel    ends the rider's subscription at once: their account is being deleted (src/cloud/api.ts deleteMe).
// A checkout's custom_data carries the rider's user id signed by this server, so a checkout opened any other way (the
// site's Paddle.js token is public) can never name a rider. A plan's checkout from the last half hour, for the same
// price, is handed out again, so two tabs never make two subscriptions; one for another price is cancelled first.
// From Paddle, POST /webhook, signed with the notification destination's secret (`Paddle-Signature: ts=…;h1=…`, an
// HMAC-SHA256 of "ts:body"), each kept once (supabase/migrations/*_ai_hosted.sql and *_ai_hosted_plans.sql):
//   subscription.*        the rider's plan as its price names it, and when a cancellation or pause set ends it
//                         (ai_plan_set), never undoing a newer one; a new subscription to a price that isn't one of
//                         CrankHog's plans turns nothing on, and a second one while another's paid up is cancelled
//                         and its payments refunded in full (refundAll)
//   transaction.completed what the payment brought in (Paddle's earnings, net of its fee and the tax, in US dollars):
//                         a subscription's for its billing period (ai_hosted_paid_add: no month's AI is more than
//                         that, whatever a discount or a country's price did), an extra month's into the rider's bank
//                         (ai_hosted_extra_add), never more than its price less the fee
//   adjustment.*          a refund or chargeback, once approved, takes its share back (ai_hosted_refund)
// A paid transaction this can't use is logged (console.error) with its id, for Ray to look into in Paddle. A rider can
// open a second checkout with their own signed id (from the first one's page): that only charges them twice, and
// Manage or cancel ends either.
//
// The iPhone app never comes here: Apple's rules leave buying to the web and Mac apps (Settings → AI hides it).
// Plain web APIs only (Request, Response, fetch, crypto.subtle), so the tests run it under Node; index.ts serves it.

import { PLANS, monthsOf, netMicro, planMicro, priceInfo, type Cycle, type PlanId, type PriceInfo } from '../_shared/ai-plans.ts'

export interface Db {
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>
  /** The CrankHog rider a session token belongs to, or null. */
  user(jwt: string): Promise<string | null>
}

/** CrankHog's Paddle account: its API key and the webhook destination's secret. */
export interface Paddle {
  apiKey: string
  webhookSecret: string
  /** This server's own, for signing a checkout's rider (never Paddle's: rotating that mustn't orphan a checkout). */
  signingSecret: string
  /** Paddle's sandbox (test cards, nothing charged) rather than live. */
  sandbox: boolean
}

export interface Deps {
  db: Db | null
  /** Null where the server isn't set up to sell AI: then nothing here works and it says so. */
  paddle: Paddle | null
  fetch?: typeof fetch
  now?: () => number
  /** A wait (tests pass one that doesn't). */
  sleep?: (ms: number) => Promise<void>
}

const API = { live: 'https://api.paddle.com', sandbox: 'https://sandbox-api.paddle.com' }
/** An event is a few kilobytes; anything far past that isn't Paddle's. */
const MAX_WEBHOOK = 512_000
const MAX_OP = 10_000
/** How far a signature's time may be from now. Each event is kept once, so a replay inside it changes nothing. */
const SIGNATURE_WINDOW_S = 300
const PADDLE_MS = 15_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUSES = ['active', 'trialing', 'past_due', 'paused', 'canceled'] as const
/** How long Paddle's price list is kept before it's read again. */
const PRICES_MS = 10 * 60_000
/** Pages of Paddle's price list read at most (200 a page). */
const PRICE_PAGES = 5

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, '')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  if (!deps.db || !deps.paddle) return json(503, { message: 'CrankHog doesn’t sell AI on this server' })
  if (path.endsWith('/webhook')) return webhook(req, deps.db, deps.paddle, deps)
  return op(req, deps.db, deps.paddle, deps)
}

// The rider's app ----------------------------------------------------------------------------------------------

async function op(req: Request, db: Db, paddle: Paddle, deps: Deps): Promise<Response> {
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const user = jwt ? await db.user(jwt).catch(() => null) : null
  if (!user) return json(401, { message: 'Sign in to CrankHog first', code: 'signed-out' })
  const raw = await readCapped(req, MAX_OP)
  if (raw === null) return json(413, { message: 'Too big' })
  let body: unknown
  try {
    body = JSON.parse(new TextDecoder().decode(raw))
  } catch {
    return json(400, { message: 'Bad request' })
  }
  if (!isPlain(body)) return json(400, { message: 'Bad request' })
  let plan: Plan
  try {
    plan = await planOf(user, db)
  } catch {
    return json(503, { message: 'CrankHog’s server couldn’t check your account just now. Try again in a minute.' })
  }
  try {
    if (body.op === 'prices') {
      const list = await pricesOf(paddle, deps)
      const cents = (plan: PlanId, cycle: Cycle) => list.find((p) => p.plan === plan && p.cycle === cycle)?.cents ?? null
      // a plan is offered once it has a monthly price
      const plans = PLANS.filter((p) => cents(p, 'month') !== null).map((p) => ({ plan: p, month: cents(p, 'month'), year: cents(p, 'year'), extra: cents(p, 'extra') }))
      return json(200, { plans })
    }
    if (body.op === 'checkout') {
      // an app from before plans asks for a checkout with neither: it would show a price that isn't on sale
      if (body.plan === undefined && body.cycle === undefined) return json(409, { message: 'Update CrankHog to set this up.', code: 'update' })
      // one plan at a time: a second subscription would charge for AI the rider never gets
      if (plan.active || plan.status === 'active') return json(409, { message: 'AI is already set up for you.', code: 'active' })
      if (plan.status === 'past_due' || plan.status === 'trialing') return json(409, { message: 'The last payment didn’t go through. Sort it out under Manage.', code: 'active' })
      if (plan.status === 'paused') return json(409, { message: 'Your AI is paused. Resume it under Manage.', code: 'active' })
      const want = (PLANS as readonly unknown[]).includes(body.plan) ? (body.plan as PlanId) : null
      const cycle = body.cycle === 'month' || body.cycle === 'year' ? body.cycle : null
      if (!want || !cycle) return json(400, { message: 'Bad request' })
      const price = (await pricesOf(paddle, deps)).find((p) => p.plan === want && p.cycle === cycle)
      if (!price) return json(409, { message: 'That plan isn’t on sale just now.', code: 'none' })
      // Paddle may know of a subscription this server hasn't heard of yet (its event on the way)
      if (plan.customer && (await ridersSubscriptions(paddle, deps, db, plan.customer, user)).length > 0) {
        return json(409, { message: 'AI is already set up for you. It shows here in a moment.', code: 'active' })
      }
      const recent = await db.rpc<unknown>('billing_checkout_recent', { p_user: user })
      const r = Array.isArray(recent) && isPlain(recent[0]) ? recent[0] : null
      if (r && typeof r.txn === 'string') {
        // the last checkout paid and on its way (two tabs, or back before the webhook): never a second
        const was = await checkoutStatus(paddle, deps, r.txn)
        if (PAID.has(was)) return json(409, { message: 'Your payment went through. AI shows here in a moment.', code: 'active' })
        const open = was !== 'canceled' && was !== 'gone'
        if (open && r.price_id === price.id && typeof r.url === 'string' && r.url.startsWith('https://')) return json(200, { url: r.url })
        // another plan's checkout still open: it goes, so the rider can't end up paying for two
        if (open) await cancelCheckout(paddle, deps, r.txn)
      }
      const url = await checkoutFor(paddle, deps, price, user, plan.customer)
      if (!url) return json(502, { message: 'Paddle has no checkout page set up for CrankHog yet.' })
      await db.rpc('billing_checkout_put', { p_user: user, p_txn: url.txn, p_url: url.url, p_price: price.id })
      return json(200, { url: url.url })
    }
    if (body.op === 'extra') {
      if (!plan.active || plan.status !== 'active') return json(409, { message: plan.active ? 'Sort out the last payment first: see Manage.' : 'Set up AI first.', code: 'none' })
      // set to end: an extra month bought now would be left unused once it does
      if (plan.endsAt) return json(409, { message: 'Your AI is set to end, so an extra month wouldn’t get used. Keep it going under Manage first.', code: 'ending' })
      const price = (await pricesOf(paddle, deps)).find((p) => p.plan === (plan.plan ?? 'standard') && p.cycle === 'extra')
      if (!price) return json(409, { message: 'Extra months aren’t on sale just now.', code: 'none' })
      const url = await checkoutFor(paddle, deps, price, user, plan.customer)
      if (!url) return json(502, { message: 'Paddle has no checkout page set up for CrankHog yet.' })
      return json(200, { url: url.url })
    }
    if (body.op === 'cancel') {
      // the one the plan names first, so a failure listing the rest never keeps it charging
      if (plan.subscription && plan.status !== 'canceled') await cancelSubscription(paddle, deps, plan.subscription)
      // then any other of this rider's: a Paddle customer is an email, which two CrankHog accounts (a parent paying for
      // two, profiles on a shared Mac) can share, so only ones for this price that this server signed for this rider, or
      // that are kept as theirs
      if (plan.customer) {
        let others: string[] = []
        try {
          others = await ridersSubscriptions(paddle, deps, db, plan.customer, user)
        } catch {
          // the plan's own is cancelled; any other ends when its next event finds no rider
        }
        for (const id of others) if (id !== plan.subscription) await cancelSubscription(paddle, deps, id)
      }
      return json(200, { ok: true })
    }
    if (body.op === 'portal') {
      if (!plan.customer) return json(409, { message: 'There’s nothing to manage yet.', code: 'none' })
      const s = await paddleApi(paddle, deps, `/customers/${encodeURIComponent(plan.customer)}/portal-sessions`, plan.subscription ? { subscription_ids: [plan.subscription] } : {})
      const urls = isPlain(s.urls) ? s.urls : {}
      const general = isPlain(urls.general) ? urls.general : {}
      const url = typeof general.overview === 'string' ? general.overview : null
      if (!url || !url.startsWith('https://')) return json(502, { message: 'Paddle didn’t answer. Try again in a minute.' })
      return json(200, { url })
    }
  } catch {
    return json(502, { message: 'Paddle didn’t answer. Try again in a minute.' })
  }
  return json(400, { message: 'Bad request' })
}

interface Plan {
  active: boolean
  status: string | null
  plan: PlanId | null
  customer: string | null
  subscription: string | null
  /** When a cancellation or pause set in Paddle ends it. */
  endsAt: string | null
}

async function planOf(user: string, db: Db): Promise<Plan> {
  const rows = await db.rpc<unknown>('ai_hosted_state', { p_user: user })
  const r = Array.isArray(rows) && isPlain(rows[0]) ? rows[0] : null
  if (!r) throw new Error('ai_hosted_state')
  return {
    active: r.active === true,
    status: typeof r.status === 'string' ? r.status : null,
    plan: (PLANS as readonly unknown[]).includes(r.plan) ? (r.plan as PlanId) : null,
    customer: typeof r.customer_id === 'string' ? r.customer_id : null,
    subscription: typeof r.subscription_id === 'string' ? r.subscription_id : null,
    endsAt: typeof r.ends_at === 'string' ? r.ends_at : null,
  }
}

/** A checkout for one price, made out to the rider (and to their Paddle customer, when they've been one): its page and id. */
async function checkoutFor(paddle: Paddle, deps: Deps, price: PriceInfo, user: string, customer: string | null): Promise<{ url: string; txn: string } | null> {
  const t = await paddleApi(paddle, deps, '/transactions', {
    items: [{ price_id: price.id, quantity: 1 }],
    ...(customer ? { customer_id: customer } : {}),
    custom_data: { user_id: user, sig: await userSig(paddle.signingSecret, user) },
  })
  const url = isPlain(t.checkout) && typeof t.checkout.url === 'string' ? t.checkout.url : null
  return url && url.startsWith('https://') && typeof t.id === 'string' ? { url, txn: t.id } : null
}

/** A transaction's states once it's paid (Paddle's `billed` is invoiced, which CrankHog's checkouts never are). */
const PAID = new Set(['paid', 'completed', 'billed'])

/** A checkout's state in Paddle (ready, paid, completed, canceled…), or '' when Paddle doesn't say. */
async function checkoutStatus(paddle: Paddle, deps: Deps, txn: string): Promise<string> {
  const f = deps.fetch ?? fetch
  const res = await f(`${paddle.sandbox ? API.sandbox : API.live}/transactions/${encodeURIComponent(txn)}`, { headers: { authorization: `Bearer ${paddle.apiKey}` }, signal: AbortSignal.timeout(PADDLE_MS) })
  // not there (made in the sandbox, say, before going live): nothing paid, nothing to hand out again
  if (res.status === 404) return 'gone'
  if (!res.ok) throw Object.assign(new Error(`paddle ${res.status}`), { status: res.status })
  const out = (await res.json().catch(() => null)) as { data?: { status?: unknown } } | null
  return typeof out?.data?.status === 'string' ? out.data.status : ''
}

/** An unpaid checkout let go of (best effort: one already paid, or gone, is left as it is). */
async function cancelCheckout(paddle: Paddle, deps: Deps, txn: string): Promise<void> {
  await paddleApi(paddle, deps, `/transactions/${encodeURIComponent(txn)}`, { status: 'canceled' }, 'PATCH').catch(() => undefined)
}

const priceCache = new WeakMap<Paddle, { at: number; list: PriceInfo[] }>()

/**
 * CrankHog's AI prices on sale in Paddle (each tagged in its custom data), read again every PRICES_MS: one for each
 * plan and cycle, the newest where two are tagged alike (a price is changed by archiving it and making another).
 */
async function pricesOf(paddle: Paddle, deps: Deps): Promise<PriceInfo[]> {
  const now = (deps.now ?? Date.now)()
  const kept = priceCache.get(paddle)
  if (kept && now - kept.at < PRICES_MS) return kept.list
  const f = deps.fetch ?? fetch
  const base = paddle.sandbox ? API.sandbox : API.live
  const found: { info: PriceInfo; at: string }[] = []
  let next: string | null = `${base}/prices?status=active&per_page=200`
  for (let page = 0; next && page < PRICE_PAGES; page++) {
    const res = await f(next, { headers: { authorization: `Bearer ${paddle.apiKey}` }, signal: AbortSignal.timeout(PADDLE_MS) })
    if (!res.ok) throw Object.assign(new Error(`paddle ${res.status}`), { status: res.status })
    const out = (await res.json().catch(() => null)) as { data?: unknown; meta?: { pagination?: { next?: unknown; has_more?: unknown } } } | null
    for (const p of Array.isArray(out?.data) ? out.data : []) {
      const info = priceInfo(p)
      if (info) found.push({ info, at: isPlain(p) && typeof p.created_at === 'string' ? p.created_at : '' })
    }
    const more = out?.meta?.pagination
    next = more?.has_more === true && typeof more.next === 'string' && more.next.startsWith(`${base}/prices?`) ? more.next : null
  }
  const list: PriceInfo[] = []
  for (const { info } of found.sort((a, b) => b.at.localeCompare(a.at))) if (!list.some((q) => q.plan === info.plan && q.cycle === info.cycle)) list.push(info)
  priceCache.set(paddle, { at: now, list })
  return list
}

/** Which of CrankHog's prices a Paddle item (a subscription's or a transaction's) is for, by its own tags, else the list's. */
async function itemPrice(paddle: Paddle, deps: Deps, item: unknown): Promise<PriceInfo | null> {
  if (!isPlain(item)) return null
  const own = priceInfo(item.price)
  if (own) return own
  const id = isPlain(item.price) && typeof item.price.id === 'string' ? item.price.id : typeof item.price_id === 'string' ? item.price_id : null
  return id ? ((await pricesOf(paddle, deps)).find((p) => p.id === id) ?? null) : null
}

/** Paddle's refusals that mean there's nothing left to cancel: cancelled already, not found, locked, not cancellable. */
const NOTHING_TO_CANCEL = new Set([400, 404, 409, 422])

/**
 * Ends a subscription at once (an account deleted, or one no rider is left for). Paddle saying there's nothing to
 * cancel is done; anything else (no permission, rate limited, Paddle down) is thrown, to be tried again.
 */
async function cancelSubscription(paddle: Paddle, deps: Deps, subscription: string): Promise<'cancelled' | number> {
  try {
    await paddleApi(paddle, deps, `/subscriptions/${encodeURIComponent(subscription)}/cancel`, { effective_from: 'immediately' })
    return 'cancelled'
  } catch (e) {
    const status = (e as { status?: unknown }).status
    // Paddle's word for why there was nothing to cancel, for whoever needs to know it wasn't this call that did
    if (typeof status === 'number' && NOTHING_TO_CANCEL.has(status)) return status
    throw e
  }
}

/** A GET of one of Paddle's lists, answering its `data`; throws on anything else. */
async function paddleList(paddle: Paddle, deps: Deps, path: string): Promise<Record<string, unknown>[]> {
  const f = deps.fetch ?? fetch
  const res = await f(`${paddle.sandbox ? API.sandbox : API.live}${path}`, { headers: { authorization: `Bearer ${paddle.apiKey}` }, signal: AbortSignal.timeout(PADDLE_MS) })
  if (!res.ok) throw Object.assign(new Error(`paddle ${res.status}`), { status: res.status })
  const out = (await res.json().catch(() => null)) as { data?: unknown } | null
  return (Array.isArray(out?.data) ? out.data : []).filter(isPlain)
}

/** How long a refund's claim holds before another delivery may take it afresh (its worker stopped part way). */
const CLAIM_STALE_S = 10 * 60
const REFUND_REASON = 'A second subscription to CrankHog AI while another was paid up: cancelled and refunded.'

/**
 * One completed payment refunded in full, once however many deliveries ask at once: left be where a refund's already
 * asked for, and claimed (`refund:<txn>`, *_billing_claims.sql) before asking. What it comes to:
 *   'refunded'  asked for now, or before
 *   'held'      another delivery holds the claim and no refund is asked for yet: under way, or its worker stopped part
 *               way, so this delivery is to be sent again (its claim goes stale in CLAIM_STALE_S, and a later one
 *               takes it)
 *   a number    Paddle's refusal (a 4xx: no permission, say), no refund asked for after all, the claim let go of
 * Paddle not answering (a timeout, a network error, a 5xx) is thrown, the claim kept: the refund may have gone through,
 * so only once the claim's stale does a later delivery look again (and finds it, or asks).
 */
async function refundOne(paddle: Paddle, deps: Deps, db: Db, txn: string): Promise<'refunded' | 'held' | number> {
  const asked = async () => (await paddleList(paddle, deps, `/adjustments?transaction_id=${encodeURIComponent(txn)}&action=refund`)).some((a) => a.status !== 'rejected')
  if (await asked()) return 'refunded'
  const key = `refund:${txn}`
  const made = await db.rpc<unknown>('billing_claim', { p_key: key, p_stale_seconds: CLAIM_STALE_S })
  if (typeof made !== 'string') return (await asked()) ? 'refunded' : 'held'
  try {
    await paddleApi(paddle, deps, '/adjustments', { action: 'refund', type: 'full', transaction_id: txn, reason: REFUND_REASON })
    return 'refunded'
  } catch (e) {
    const status = (e as { status?: unknown }).status
    if (typeof status !== 'number' || status < 400 || status >= 500) throw e
    await db.rpc('billing_release', { p_key: key, p_made: made }).catch(() => undefined)
    // refused because one's been asked for meanwhile (a delivery before the claims, or by hand): then it's done
    if (await asked().catch(() => false)) return 'refunded'
    return status
  }
}

/**
 * Every payment a subscription took, refunded in full (a second subscription's: Paddle approves the refund, and its
 * adjustment comes back as an event), each once (refundOne). A payment Paddle hasn't completed yet can't be refunded
 * yet (`waiting`): its transaction.completed refunds it (paymentDone). Paddle refusing stops it there (`refused`, its
 * status, and `left`, what's still to refund).
 */
async function refundAll(paddle: Paddle, deps: Deps, db: Db, subscription: string): Promise<{ refunded: string[]; waiting: string[]; held: string[]; left: string[]; refused: number | null }> {
  const out = { refunded: [] as string[], waiting: [] as string[], held: [] as string[], left: [] as string[], refused: null as number | null }
  let paid: Record<string, unknown>[]
  try {
    paid = await paddleList(paddle, deps, `/transactions?subscription_id=${encodeURIComponent(subscription)}&status=paid,completed`)
  } catch (e) {
    const status = (e as { status?: unknown }).status
    if (typeof status === 'number' && status >= 400 && status < 500) return { ...out, refused: status, left: ['its payments'] }
    throw e
  }
  for (const t of paid) {
    const id = typeof t.id === 'string' ? t.id : null
    if (!id) continue
    if (t.status !== 'completed') {
      out.waiting.push(id)
      continue
    }
    const r = await refundOne(paddle, deps, db, id)
    if (r === 'refunded') out.refunded.push(id)
    else if (r === 'held') out.held.push(id)
    else {
      out.refused ??= r
      out.left.push(id)
    }
  }
  return out
}

/** A subscription's state in Paddle (active, canceled…), or '' when Paddle doesn't say. */
async function subscriptionStatus(paddle: Paddle, deps: Deps, subscription: string): Promise<string> {
  const f = deps.fetch ?? fetch
  const res = await f(`${paddle.sandbox ? API.sandbox : API.live}/subscriptions/${encodeURIComponent(subscription)}`, { headers: { authorization: `Bearer ${paddle.apiKey}` }, signal: AbortSignal.timeout(PADDLE_MS) }).catch(() => null)
  const out = res?.ok ? ((await res.json().catch(() => null)) as { data?: { status?: unknown } } | null) : null
  return typeof out?.data?.status === 'string' ? out.data.status : ''
}

/** How long to wait before looking again at a subscription Paddle was busy changing (409). */
const BUSY_LOOK_MS = 1_000

/**
 * A second subscription's end, in words for the log: cancelled now, cancelled already, or Paddle's refusal. Paddle
 * answers 409 while another delivery's cancel of the same subscription is going through (subscription.created and
 * .activated come close together), so a 409 looks again a second later before asking for it to be done by hand.
 */
async function endWords(paddle: Paddle, deps: Deps, subscription: string): Promise<string> {
  const done = await cancelSubscription(paddle, deps, subscription)
  if (done === 'cancelled') return 'cancelled'
  if ((await subscriptionStatus(paddle, deps, subscription)) === 'canceled') return 'cancelled already'
  if (done !== 409) return `Paddle wouldn't cancel it (${done}): cancel it in Paddle`
  await (deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(BUSY_LOOK_MS)
  if ((await subscriptionStatus(paddle, deps, subscription)) === 'canceled') return 'cancelled already'
  return `Paddle was busy with it (409), likely being cancelled by another delivery: check it's cancelled in Paddle`
}

/**
 * The customer's subscriptions to CrankHog's AI that still charge (or may again) and are this rider's: for one of its
 * prices, and signed by this server for them at checkout, or kept as theirs.
 */
async function ridersSubscriptions(paddle: Paddle, deps: Deps, db: Db, customer: string, user: string): Promise<string[]> {
  const f = deps.fetch ?? fetch
  const res = await f(`${paddle.sandbox ? API.sandbox : API.live}/subscriptions?customer_id=${encodeURIComponent(customer)}&status=active,past_due,paused,trialing`, {
    headers: { authorization: `Bearer ${paddle.apiKey}` },
    signal: AbortSignal.timeout(PADDLE_MS),
  })
  if (!res.ok) throw Object.assign(new Error(`paddle ${res.status}`), { status: res.status })
  const out = (await res.json().catch(() => null)) as { data?: unknown } | null
  const mine: string[] = []
  const sig = await userSig(paddle.signingSecret, user)
  for (const sub of Array.isArray(out?.data) ? out.data : []) {
    if (!isPlain(sub) || typeof sub.id !== 'string') continue
    let ours = false
    for (const it of Array.isArray(sub.items) ? sub.items : []) if (await itemPrice(paddle, deps, it)) ours = true
    if (!ours) continue
    const c = isPlain(sub.custom_data) ? sub.custom_data : {}
    const signed = c.user_id === user && typeof c.sig === 'string' && sameText(c.sig, sig)
    if (signed || (await db.rpc<unknown>('ai_plan_owner', { p_subscription: sub.id })) === user) mine.push(sub.id)
  }
  return mine
}

/** The rider's user id, signed by this server for a checkout's custom_data: only a checkout made here names a rider. */
export async function userSig(secret: string, user: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`crankhog-user:${user}`))))
}

/** A POST (or PATCH) to Paddle's API, answering its `data`; throws on anything else. */
async function paddleApi(paddle: Paddle, deps: Deps, path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST'): Promise<Record<string, unknown>> {
  const f = deps.fetch ?? fetch
  const res = await f(`${paddle.sandbox ? API.sandbox : API.live}${path}`, {
    method,
    headers: { authorization: `Bearer ${paddle.apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(PADDLE_MS),
  })
  if (!res.ok) throw Object.assign(new Error(`paddle ${res.status}`), { status: res.status })
  const out = (await res.json().catch(() => null)) as unknown
  if (!isPlain(out) || !isPlain(out.data)) throw new Error('paddle')
  return out.data
}

// Paddle's events ------------------------------------------------------------------------------------------------

async function webhook(req: Request, db: Db, paddle: Paddle, deps: Deps): Promise<Response> {
  const raw = await readCapped(req, MAX_WEBHOOK)
  if (raw === null) return json(413, { message: 'Too big' })
  const now = (deps.now ?? Date.now)()
  if (!(await signedByPaddle(raw, req.headers.get('paddle-signature'), paddle.webhookSecret, now))) return json(401, { message: 'Bad signature' })
  let ev: unknown
  try {
    ev = JSON.parse(new TextDecoder().decode(raw))
  } catch {
    return json(400, { message: 'Bad request' })
  }
  if (!isPlain(ev) || typeof ev.event_id !== 'string' || typeof ev.event_type !== 'string' || typeof ev.occurred_at !== 'string' || !isPlain(ev.data)) return json(400, { message: 'Bad request' })
  if (ev.event_type === 'transaction.completed') return paymentDone(ev.data, db, paddle, deps)
  if (ev.event_type === 'adjustment.created' || ev.event_type === 'adjustment.updated') return adjusted(ev.data, db, now)
  // only a subscription's events change a plan; Paddle may send others to the same destination
  if (!ev.event_type.startsWith('subscription.')) return json(200, { ok: true, ignored: true })
  const d = ev.data
  const status = typeof d.status === 'string' && (STATUSES as readonly string[]).includes(d.status) ? d.status : null
  const subscription = typeof d.id === 'string' ? d.id : null
  if (!status || !subscription) return json(400, { message: 'Bad request' })
  const named = await signedRider(d.custom_data, paddle)
  const bp = isPlain(d.current_billing_period) ? d.current_billing_period : {}
  const sc = isPlain(d.scheduled_change) ? d.scheduled_change : {}
  const endsAt = (sc.action === 'cancel' || sc.action === 'pause') && typeof sc.effective_at === 'string' ? sc.effective_at : null
  try {
    // the plan its price names (a subscription has the one)
    let price: PriceInfo | null = null
    for (const it of Array.isArray(d.items) ? d.items : []) price ??= await itemPrice(paddle, deps, it)
    const user = named ?? (await db.rpc<unknown>('ai_plan_owner', { p_subscription: subscription }))
    // a subscription no rider is known for (made outside CrankHog's checkout): nothing to do, and nothing to retry
    if (typeof user !== 'string' || !UUID.test(user)) return json(200, { ok: true, ignored: true })
    const kept = await db.rpc<unknown>('ai_plan_set', {
      p_user: user,
      p_status: status,
      p_period_start: typeof bp.starts_at === 'string' ? bp.starts_at : null,
      p_period_end: typeof bp.ends_at === 'string' ? bp.ends_at : null,
      p_customer: typeof d.customer_id === 'string' ? d.customer_id : null,
      p_subscription: subscription,
      p_event: ev.event_id,
      p_event_at: ev.occurred_at,
      p_plan: price && price.cycle !== 'extra' ? price.plan : null,
      p_cycle: price && price.cycle !== 'extra' ? price.cycle : null,
      p_price_cents: price && price.cycle !== 'extra' ? price.cents : null,
      p_ends_at: endsAt,
    })
    // the rider deleted their account: their subscription ends with it, rather than charging for nothing
    if (kept === 'no-user' && status !== 'canceled') await cancelSubscription(paddle, deps, subscription)
    // paid for something that isn't one of CrankHog's plans (an untagged price, another currency): nothing turned on
    if (kept === 'unknown-price') console.error(`billing: subscription ${subscription} is for a price that isn't one of the plans; nothing turned on`)
    // a second subscription while another's paid up: it would charge for AI never given, so it ends now
    // a second subscription while another's paid up (Ray's call: refunded automatically): it ends now, and what it
    // charged goes back; a payment Paddle hasn't completed yet has the event sent again a little later
    if (kept === 'second-subscription' && status !== 'canceled') {
      const ended = await endWords(paddle, deps, subscription)
      const back = await refundAll(paddle, deps, db, subscription)
      const paid = [
        back.refunded.length ? `refunded ${back.refunded.join(', ')}` : '',
        back.held.length ? `the refund of ${back.held.join(', ')} is under way elsewhere or stalled: Paddle sends this again` : '',
        back.refused !== null ? `Paddle wouldn't refund it (${back.refused}): refund ${back.left.join(', ')} in Paddle` : '',
        back.waiting.length ? `its payment ${back.waiting.join(', ')} isn't complete yet: it's refunded when it is` : '',
      ].filter(Boolean)
      console.error(`billing: subscription ${subscription} was a second one while another is paid up; ${ended}; ${paid.join('; ') || 'no payment of it found yet: it\'s refunded when one completes'}`)
      // a refund another delivery holds the claim on and hasn't asked for yet: this one comes again
      if (back.held.length) return json(503, { message: 'Refund under way' })
    }
  } catch {
    // Paddle tries again later
    return json(500, { message: 'Not kept' })
  }
  return json(200, { ok: true })
}

/** The rider a checkout's custom_data names, only if this server signed it for them. */
async function signedRider(data: unknown, paddle: Paddle): Promise<string | null> {
  const c = isPlain(data) ? data : {}
  if (typeof c.user_id !== 'string' || !UUID.test(c.user_id) || typeof c.sig !== 'string') return null
  return sameText(c.sig, await userSig(paddle.signingSecret, c.user_id)) ? c.user_id : null
}

/** A money amount Paddle sends (a string in the currency's smallest unit), or null. */
const cents = (v: unknown): number | null => (typeof v === 'string' && /^-?\d{1,12}$/.test(v) ? Number(v) : typeof v === 'number' && Number.isInteger(v) ? v : null)

/** What a transaction brought in once Paddle's fee and the tax are taken, in US cents (its payout totals', else its own), or null until Paddle says. */
function earningsOf(d: Record<string, unknown>): number | null {
  const details = isPlain(d.details) ? d.details : {}
  for (const t of [details.payout_totals, details.totals]) {
    if (isPlain(t) && t.currency_code === 'USD') {
      const e = cents(t.earnings)
      if (e !== null) return Math.max(0, e)
    }
  }
  return null
}

/** What the rider paid, tax and all, in the transaction's currency: a partial refund's share is reckoned against it. */
function totalOf(d: Record<string, unknown>): { cents: number | null; currency: string | null } {
  const details = isPlain(d.details) ? d.details : {}
  const t = isPlain(details.totals) ? details.totals : {}
  return { cents: cents(t.grand_total) ?? cents(t.total), currency: typeof t.currency_code === 'string' ? t.currency_code : null }
}

/** Each line's share of the transaction (by its subtotal), by price id: what's paid is split between them so. */
function sharesOf(d: Record<string, unknown>, items: unknown[]): (priceId: string) => number {
  const details = isPlain(d.details) ? d.details : {}
  const lines = (Array.isArray(details.line_items) ? details.line_items : []).filter(isPlain)
  const sub = new Map<string, number>()
  for (const l of lines) if (typeof l.price_id === 'string' && isPlain(l.totals)) sub.set(l.price_id, (sub.get(l.price_id) ?? 0) + Math.max(0, cents(l.totals.subtotal) ?? 0))
  const all = [...sub.values()].reduce((a, b) => a + b, 0)
  return (id) => (all > 0 ? (sub.get(id) ?? 0) / all : 1 / Math.max(1, items.length))
}

/**
 * A payment done (transaction.completed). Each of CrankHog's prices in it gets its share of what the payment brought
 * in (Paddle's earnings), never more than its price less the fee:
 *   a subscription's month or year  kept for its billing period (no month's AI is more than that)
 *   an extra month                  into the bank of the rider this server signed the checkout for
 * A payment whose earnings Paddle hasn't given is taken at its price only where nothing was knocked off it; a paid
 * transaction this can't use (no rider, no plan of CrankHog's in it) is logged for Ray.
 */
async function paymentDone(d: Record<string, unknown>, db: Db, paddle: Paddle, deps: Deps): Promise<Response> {
  const txn = typeof d.id === 'string' ? d.id : null
  if (!txn) return json(400, { message: 'Bad request' })
  const items = Array.isArray(d.items) ? d.items : []
  const subscription = typeof d.subscription_id === 'string' ? d.subscription_id : null
  const earned = earningsOf(d)
  const total = totalOf(d)
  const shareOf = sharesOf(d, items)
  const details = isPlain(d.details) ? d.details : {}
  const knocked = isPlain(details.totals) && ((cents(details.totals.discount) ?? 0) > 0 || cents(details.totals.grand_total) === 0)
  try {
    let extra = 0
    let unit = 0
    let extraSeen = false
    let used = false
    // a subscription's payment: refunded here if it's a second subscription's (below)
    let second = false
    for (const it of items) {
      const price = await itemPrice(paddle, deps, it)
      if (!price) continue
      const n = isPlain(it) && Number.isInteger(it.quantity) && (it.quantity as number) > 0 ? (it.quantity as number) : 1
      const most = n * netMicro(price.cents)
      // a token of what came in: Paddle's earnings, else (none knocked off) the price less the fee
      const came = earned !== null ? Math.floor(earned * shareOf(price.id) * 10_000) : knocked ? 0 : most
      const micro = Math.min(most, came)
      used = true
      if (price.cycle === 'extra') {
        extra += micro
        unit = planMicro(price.cents, 'month')
        extraSeen = true
      } else if (subscription) {
        // a subscription's month or year: kept for its billing period (where Paddle has said what it brought in; a
        // first payment that comes without its subscription's id is taken at its price)
        const bp = isPlain(d.billing_period) ? d.billing_period : {}
        if (typeof bp.starts_at === 'string' && earned !== null) {
          await db.rpc('ai_hosted_paid_add', { p_subscription: subscription, p_txn: txn, p_period_start: bp.starts_at, p_micro: Math.min(micro, monthsOf(price.cycle) * planMicro(price.cents, price.cycle)), p_total_cents: total.cents, p_currency: total.currency })
        }
        second = true
      }
    }
    // a second subscription's payment, refundable now it's completed (its subscription's event may have come before,
    // when it wasn't, or may never come again): the rider's kept subscription is another, and paid up
    if (second && subscription) {
      const rider = await signedRider(d.custom_data, paddle)
      const kept = rider ? await planOf(rider, db) : null
      if (kept?.subscription && kept.subscription !== subscription && (kept.status === 'active' || kept.status === 'past_due')) {
        const ended = await endWords(paddle, deps, subscription)
        const r = await refundOne(paddle, deps, db, txn)
        const words = r === 'refunded' ? `refunded ${txn}` : r === 'held' ? `the refund of ${txn} is under way elsewhere or stalled: Paddle sends this again` : `Paddle wouldn't refund it (${r}): refund ${txn} in Paddle`
        console.error(`billing: transaction ${txn} paid for subscription ${subscription}, a second one while another is paid up; ${ended}; ${words}`)
        if (r === 'held') return json(503, { message: 'Refund under way' })
      }
    }
    if (extra > 0) {
      const user = await signedRider(d.custom_data, paddle)
      const kept = user ? await db.rpc<unknown>('ai_hosted_extra_add', { p_user: user, p_txn: txn, p_micro: extra, p_unit: unit, p_total_cents: total.cents, p_currency: total.currency }) : null
      if (!user) console.error(`billing: transaction ${txn} paid for an extra month on a checkout this server didn't sign; nothing added`)
      else if (kept === 'no-user') console.error(`billing: transaction ${txn} paid for an extra month for an account since deleted; nothing added`)
    } else if (extraSeen) {
      console.error(`billing: transaction ${txn} paid for an extra month that brought in nothing (a discount?); nothing added`)
    } else if (!used && (subscription || (await signedRider(d.custom_data, paddle)))) {
      console.error(`billing: transaction ${txn} was paid on CrankHog's checkout for nothing that's one of its prices`)
    }
  } catch {
    // Paddle tries again later
    return json(500, { message: 'Not kept' })
  }
  return json(200, { ok: true })
}

/** How long a refund that finds nothing kept is sent again for: its payment's own event is never this late. */
const REFUND_WAIT_MS = 60 * 60_000

/** A refund or chargeback (adjustment.created or .updated), once Paddle approves it: its share of the AI comes back off. */
async function adjusted(d: Record<string, unknown>, db: Db, now: number): Promise<Response> {
  if ((d.action !== 'refund' && d.action !== 'chargeback') || d.status !== 'approved') return json(200, { ok: true, ignored: true })
  const id = typeof d.id === 'string' ? d.id : null
  const txn = typeof d.transaction_id === 'string' ? d.transaction_id : null
  const t = isPlain(d.totals) ? d.totals : {}
  const amount = cents(t.total)
  if (!id || !txn || amount === null) return json(400, { message: 'Bad request' })
  try {
    const took = await db.rpc<unknown>('ai_hosted_refund', { p_txn: txn, p_adjustment: id, p_cents: Math.abs(amount), p_currency: typeof t.currency_code === 'string' ? t.currency_code : null })
    // nothing kept for that transaction yet (its payment's event may be on the way): the adjustment isn't taken up,
    // and Paddle sends it again for a while; past that, it can be sent again from Paddle by hand
    if (took === 'none') {
      // for a while its payment's event may still be on the way, so Paddle's asked to send it again; past that, it's
      // for something CrankHog never kept AI for (another product, a payment in another currency)
      const made = typeof d.created_at === 'string' ? Date.parse(d.created_at) : NaN
      const recent = Number.isFinite(made) && now - made < REFUND_WAIT_MS
      console.error(`billing: ${d.action} ${id} is for transaction ${txn}, which has no AI kept for it; nothing taken back${recent ? ' yet (Paddle tries again)' : ''}`)
      if (recent) return json(503, { message: 'Not here yet' })
    }
  } catch {
    return json(500, { message: 'Not kept' })
  }
  return json(200, { ok: true })
}

/**
 * Whether `body` came from Paddle: `Paddle-Signature` is `ts=<unix seconds>;h1=<hex>` (more than one h1 while a
 * secret is being rotated), h1 being the HMAC-SHA256 of the timestamp, a colon and the body exactly as sent.
 */
export async function signedByPaddle(body: Uint8Array, header: string | null, secret: string, nowMs: number): Promise<boolean> {
  if (!header || !secret) return false
  let ts = ''
  const h1: string[] = []
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at < 0) continue
    const k = part.slice(0, at).trim()
    const v = part.slice(at + 1).trim()
    if (k === 'ts') ts = v
    else if (k === 'h1') h1.push(v.toLowerCase())
  }
  if (!/^\d{1,12}$/.test(ts) || h1.length === 0) return false
  if (Math.abs(nowMs / 1000 - Number(ts)) > SIGNATURE_WINDOW_S) return false
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const prefix = enc.encode(`${ts}:`)
  const signed = new Uint8Array(prefix.byteLength + body.byteLength)
  signed.set(prefix, 0)
  signed.set(body, prefix.byteLength)
  const mac = hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, signed)))
  return h1.some((h) => sameText(h, mac))
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

/** Equal text, in time that doesn't depend on where they differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// Helpers --------------------------------------------------------------------------------------------------------

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '86400',
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } })
}

/** The body, or null past `max` bytes (by its length, and as it comes: never read whole first). */
async function readCapped(r: Request, max: number): Promise<Uint8Array | null> {
  const length = Number(r.headers.get('content-length') ?? NaN)
  if (Number.isFinite(length) && length > max) return null
  if (!r.body) return new Uint8Array(0)
  const reader = r.body.getReader()
  const chunks: Uint8Array[] = []
  let n = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (n + value.byteLength > max) return null
      chunks.push(value)
      n += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const all = new Uint8Array(n)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return all
}
