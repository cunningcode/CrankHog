import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { netMicro, planMicro } from '../_shared/ai-plans'
import { handle, signedByPaddle, userSig, type Db, type Deps, type Paddle } from './handler'

const RIDER = '0b9f1c52-6a3e-4c1f-9d2a-1f6e8a7b9c01'
const SECRET = 'pdl_ntfset_secret_for_tests'
const SIGNING = 'crankhog-own-signing-secret-for-tests-0123456789'
const paddle: Paddle = { apiKey: 'pdl_sdbx_apikey_test', webhookSecret: SECRET, signingSecret: SIGNING, sandbox: true }
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0)

/** A Paddle price entity, tagged as CrankHog's are. */
const price = (id: string, plan: string, cycle: string, amount: number) => ({
  id,
  status: 'active',
  custom_data: { crankhog: plan, cycle },
  unit_price: { amount: String(amount), currency_code: 'USD' },
  billing_cycle: cycle === 'extra' ? null : { interval: cycle, frequency: 1 },
})
const STD_M = price('pri_std_m', 'standard', 'month', 299)
const PLUS_M = price('pri_plus_m', 'plus', 'month', 499)
const PLUS_Y = price('pri_plus_y', 'plus', 'year', 5599)
const PLUS_X = price('pri_plus_x', 'plus', 'extra', 499)
const CATALOG = [
  STD_M,
  price('pri_std_y', 'standard', 'year', 3399),
  PLUS_M,
  PLUS_Y,
  price('pri_max_m', 'max', 'month', 999),
  price('pri_max_y', 'max', 'year', 10799),
  price('pri_std_x', 'standard', 'extra', 299),
  PLUS_X,
  price('pri_max_x', 'max', 'extra', 999),
  // something else sold through the same Paddle account, one day
  { id: 'pri_mug', status: 'active', custom_data: null, unit_price: { amount: '1500', currency_code: 'USD' }, billing_cycle: null },
]

interface Plan {
  active?: boolean
  status?: string | null
  plan?: string | null
  ends_at?: string | null
  customer_id?: string | null
  subscription_id?: string | null
}

function fakeDb(opts: { plan?: Plan; owner?: string | null; fail?: string; kept?: string; recent?: { txn: string; url: string; price_id: string }; claimed?: string[] } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  // billing_claim's keys and when each was made, as the database keeps them (claimed once until let go of by its maker)
  const claims = new Map((opts.claimed ?? []).map((k) => [k, '2026-12-16T11:00:00.000000+00:00']))
  let tick = 0
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      if (opts.fail === fn) throw new Error('down')
      if (fn === 'billing_claim') {
        if (claims.has(args.p_key as string)) return null as T
        const made = `2026-12-16T12:00:${String(++tick).padStart(2, '0')}.000000+00:00`
        claims.set(args.p_key as string, made)
        return made as T
      }
      if (fn === 'billing_release') {
        if (claims.get(args.p_key as string) === args.p_made) claims.delete(args.p_key as string)
        return null as T
      }
      if (fn === 'ai_hosted_state') return [{ active: false, status: null, period_end: null, customer_id: null, subscription_id: null, micro_usd: 0, small_usd: 0, ...opts.plan }] as T
      if (fn === 'ai_plan_owner') return (opts.owner ?? null) as T
      if (fn === 'ai_plan_set') return (opts.kept ?? 'kept') as T
      if (fn === 'billing_checkout_recent') return (opts.recent ? [opts.recent] : []) as T
      return null as T
    },
    async user(jwt: string) {
      return jwt === 'jwt-ray' ? RIDER : null
    },
  }
  return { db, calls, claims }
}
/** The calls that change something: what the webhook kept, leaving out its reads and claims. */
const writes = (calls: { fn: string; args: Record<string, unknown> }[]) => calls.filter((c) => !['ai_hosted_state', 'billing_claim', 'billing_release'].includes(c.fn))

/** Paddle's API: the price list from `catalog` (or its pages), anything else from `reply`. `calls` leaves out the price list's reads. */
function fakePaddle(reply: (url: string, body: Record<string, unknown>) => unknown, status: number | ((url: string) => number) = 200, catalog: unknown[] | unknown[][] = CATALOG) {
  const calls: { url: string; body: Record<string, unknown>; auth: string | null; method: string }[] = []
  const priceReads: string[] = []
  const pages = (Array.isArray(catalog[0]) ? catalog : [catalog]) as unknown[][]
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const code = typeof status === 'function' ? status(url) : status
    if (url.includes('/prices?')) {
      const page = Number(new URL(url).searchParams.get('after') ?? 0)
      priceReads.push(url)
      const more = page + 1 < pages.length
      const meta = { pagination: { has_more: more, next: more ? `${new URL(url).origin}/prices?status=active&per_page=200&after=${page + 1}` : null } }
      return new Response(JSON.stringify({ data: pages[page], meta }), { status: typeof status === 'function' ? code : 200, headers: { 'content-type': 'application/json' } })
    }
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    calls.push({ url, body, auth: new Headers(init.headers).get('authorization'), method: init.method ?? 'GET' })
    return new Response(JSON.stringify(reply(url, body)), { status: code, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { calls, priceReads, fetchImpl }
}

// a Paddle of its own each time, so the price list is never kept from one test to the next
const deps = (db: Db | null, over: Partial<Deps> = {}): Deps => ({ db, paddle: { ...paddle }, now: () => NOW, ...over })
const op = (body: unknown, jwt = 'jwt-ray') => new Request('https://fn.test/functions/v1/billing', { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' } })

const sign = (body: string, ts = Math.floor(NOW / 1000), secret = SECRET) => `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')}`
const SIG = await userSig(SIGNING, RIDER)
const event = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) =>
  JSON.stringify({
    event_id: 'evt_01',
    event_type: 'subscription.activated',
    occurred_at: '2026-12-16T11:59:00.000Z',
    notification_id: 'ntf_01',
    data: { id: 'sub_01', status: 'active', customer_id: 'ctm_01', custom_data: { user_id: RIDER, sig: SIG }, items: [{ price: STD_M, quantity: 1 }], current_billing_period: { starts_at: '2026-12-16T11:58:00Z', ends_at: '2027-01-16T11:58:00Z' }, ...data },
    ...over,
  })
const hook = (body: string, signature: string | null = sign(body)) =>
  new Request('https://fn.test/functions/v1/billing/webhook', { method: 'POST', body, headers: { 'content-type': 'application/json', ...(signature ? { 'paddle-signature': signature } : {}) } })

describe('billing: who may ask', () => {
  it('answers the browser’s CORS question, and says so when it isn’t set up', async () => {
    expect((await handle(new Request('https://fn.test/functions/v1/billing', { method: 'OPTIONS' }), deps(null))).status).toBe(204)
    expect((await handle(op({ op: 'checkout' }), deps(fakeDb().db, { paddle: null }))).status).toBe(503)
    expect((await handle(op({ op: 'checkout' }), deps(null))).status).toBe(503)
  })

  it('needs a CrankHog session for the app’s ops, and reads nothing for one without', async () => {
    const { db, calls } = fakeDb()
    const res = await handle(op({ op: 'checkout' }, 'jwt-nobody'), deps(db))
    expect(res.status).toBe(401)
    expect(calls).toEqual([])
  })
})

const STANDARD = { op: 'checkout', plan: 'standard', cycle: 'month' }

afterEach(() => vi.restoreAllMocks())

describe('billing: the plans', () => {
  it('lists each plan Paddle sells, by the month, the year and an extra month, from the prices’ own tags', async () => {
    const p = fakePaddle(() => ({}))
    const res = await handle(op({ op: 'prices' }), deps(fakeDb().db, { fetch: p.fetchImpl }))
    expect(await res.json()).toEqual({
      plans: [
        { plan: 'standard', month: 299, year: 3399, extra: 299 },
        { plan: 'plus', month: 499, year: 5599, extra: 499 },
        { plan: 'max', month: 999, year: 10799, extra: 999 },
      ],
    })
    expect(p.priceReads).toEqual(['https://sandbox-api.paddle.com/prices?status=active&per_page=200'])
  })

  it('leaves out a plan with no monthly price, a price in another currency, and one billed otherwise than its tag says', async () => {
    const odd = [STD_M, { ...PLUS_M, unit_price: { amount: '499', currency_code: 'EUR' } }, { ...PLUS_Y, billing_cycle: { interval: 'month', frequency: 12 } }, price('pri_max_y', 'max', 'year', 10799)]
    const res = await handle(op({ op: 'prices' }), deps(fakeDb().db, { fetch: fakePaddle(() => ({}), 200, odd).fetchImpl }))
    expect(await res.json()).toEqual({ plans: [{ plan: 'standard', month: 299, year: null, extra: null }] })
  })

  it('reads every page of Paddle’s price list, and takes the newest where two are tagged alike', async () => {
    const old = { ...PLUS_M, id: 'pri_plus_m_old', unit_price: { amount: '399', currency_code: 'USD' }, created_at: '2026-12-01T00:00:00Z' }
    const now = { ...PLUS_M, created_at: '2026-12-16T00:00:00Z' }
    const p = fakePaddle(() => ({}), 200, [[STD_M, old], [now]])
    const res = await handle(op({ op: 'prices' }), deps(fakeDb().db, { fetch: p.fetchImpl }))
    expect(((await res.json()) as { plans: { plan: string; month: number }[] }).plans.map((x) => [x.plan, x.month])).toEqual([
      ['standard', 299],
      ['plus', 499],
    ])
    expect(p.priceReads).toHaveLength(2)
  })

  it('keeps Paddle’s price list ten minutes', async () => {
    const own = { ...paddle }
    let t = NOW
    const p = fakePaddle(() => ({}))
    const d = deps(fakeDb().db, { paddle: own, fetch: p.fetchImpl, now: () => t })
    await handle(op({ op: 'prices' }), d)
    t += 9 * 60_000
    await handle(op({ op: 'prices' }), d)
    expect(p.priceReads).toHaveLength(1)
    t += 2 * 60_000
    await handle(op({ op: 'prices' }), d)
    expect(p.priceReads).toHaveLength(2)
  })
})

describe('billing: checkout', () => {
  it('makes a Paddle transaction for the plan’s price, carrying the rider’s id signed by this server, and hands back its checkout page', async () => {
    const { db, calls } = fakeDb()
    const p = fakePaddle(() => ({ data: { id: 'txn_01', checkout: { url: 'https://crankhog.app/checkout/?_ptxn=txn_01' } } }))
    const res = await handle(op(STANDARD), deps(db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' })
    expect(p.calls).toEqual([{ url: 'https://sandbox-api.paddle.com/transactions', method: 'POST', body: { items: [{ price_id: 'pri_std_m', quantity: 1 }], custom_data: { user_id: RIDER, sig: SIG } }, auth: 'Bearer pdl_sdbx_apikey_test' }])
    expect(calls.find((c) => c.fn === 'billing_checkout_put')?.args).toEqual({ p_user: RIDER, p_txn: 'txn_01', p_url: 'https://crankhog.app/checkout/?_ptxn=txn_01', p_price: 'pri_std_m' })
  })

  it('checks out Plus by the year, made out to the Paddle customer a returning rider already is', async () => {
    const p = fakePaddle(() => ({ data: { id: 'txn_03', checkout: { url: 'https://crankhog.app/checkout/?_ptxn=txn_03' } } }))
    await handle(op({ op: 'checkout', plan: 'plus', cycle: 'year' }), deps(fakeDb({ plan: { active: false, status: 'canceled', customer_id: 'ctm_01' } }).db, { fetch: p.fetchImpl }))
    // first, whether Paddle has a live subscription of theirs this server hasn't heard of
    expect(p.calls[0]!.url).toBe('https://sandbox-api.paddle.com/subscriptions?customer_id=ctm_01&status=active,past_due,paused,trialing')
    expect(p.calls[1]!.body).toMatchObject({ items: [{ price_id: 'pri_plus_y', quantity: 1 }], customer_id: 'ctm_01' })
  })

  it('asks an app from before plans, which names none, to update rather than sell it a price that isn’t on sale', async () => {
    const p = fakePaddle(() => ({}))
    const res = await handle(op({ op: 'checkout' }), deps(fakeDb().db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ message: 'Update CrankHog to set this up.', code: 'update' })
    expect(p.calls).toEqual([])
  })

  it('refuses a plan or cycle it doesn’t know, and one Paddle isn’t selling', async () => {
    for (const body of [{ op: 'checkout', plan: 'gold', cycle: 'month' }, { op: 'checkout', plan: 'plus', cycle: 'extra' }, { op: 'checkout', plan: 'plus' }]) {
      expect((await handle(op(body), deps(fakeDb().db, { fetch: fakePaddle(() => ({})).fetchImpl }))).status).toBe(400)
    }
    const res = await handle(op({ op: 'checkout', plan: 'max', cycle: 'year' }), deps(fakeDb().db, { fetch: fakePaddle(() => ({}), 200, [STD_M]).fetchImpl }))
    expect(res.status).toBe(409)
  })

  it('hands out the same plan’s checkout from the last half hour again, so two tabs never make two subscriptions', async () => {
    const p = fakePaddle(() => ({}))
    const res = await handle(op(STANDARD), deps(fakeDb({ recent: { txn: 'txn_00', url: 'https://crankhog.app/checkout/?_ptxn=txn_00', price_id: 'pri_std_m' } }).db, { fetch: p.fetchImpl }))
    expect(await res.json()).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_00' })
    // only asked whether it's been paid
    expect(p.calls.map((c) => [c.method, c.url])).toEqual([['GET', 'https://sandbox-api.paddle.com/transactions/txn_00']])
  })

  it('cancels another plan’s open checkout before making this one, so the rider can’t pay for both', async () => {
    const p = fakePaddle((url) => (url.endsWith('/transactions') ? { data: { id: 'txn_04', checkout: { url: 'https://crankhog.app/checkout/?_ptxn=txn_04' } } } : { data: {} }))
    const res = await handle(op({ op: 'checkout', plan: 'plus', cycle: 'month' }), deps(fakeDb({ recent: { txn: 'txn_00', url: 'https://crankhog.app/checkout/?_ptxn=txn_00', price_id: 'pri_std_m' } }).db, { fetch: p.fetchImpl }))
    expect(await res.json()).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_04' })
    expect(p.calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ['GET', 'https://sandbox-api.paddle.com/transactions/txn_00', {}],
      ['PATCH', 'https://sandbox-api.paddle.com/transactions/txn_00', { status: 'canceled' }],
      ['POST', 'https://sandbox-api.paddle.com/transactions', { items: [{ price_id: 'pri_plus_m', quantity: 1 }], custom_data: { user_id: RIDER, sig: SIG } }],
    ])
  })

  it('never sells a second plan: past due or paused, a subscription Paddle has that this server hasn’t heard of, or a checkout already paid', async () => {
    for (const plan of [{ active: false, status: 'past_due' }, { active: false, status: 'paused' }, { active: true, status: 'past_due' }]) {
      const p = fakePaddle(() => ({}))
      expect((await handle(op(STANDARD), deps(fakeDb({ plan }).db, { fetch: p.fetchImpl }))).status).toBe(409)
      expect(p.calls).toEqual([])
    }
    // Paddle has one: its event is on the way
    const live = fakePaddle((url) => (url.includes('?customer_id=') ? { data: [{ id: 'sub_09', items: [{ price: STD_M }], custom_data: { user_id: RIDER, sig: SIG } }] } : {}))
    const res = await handle(op(STANDARD), deps(fakeDb({ plan: { active: false, status: 'canceled', customer_id: 'ctm_01' } }).db, { fetch: live.fetchImpl }))
    expect(res.status).toBe(409)
    expect(live.calls.some((c) => c.method === 'POST')).toBe(false)
    // the last checkout's paid, its webhook not here yet (two tabs)
    const paid = fakePaddle((url) => (url.endsWith('/transactions/txn_00') ? { data: { id: 'txn_00', status: 'completed' } } : {}))
    const twice = await handle(op({ op: 'checkout', plan: 'plus', cycle: 'month' }), deps(fakeDb({ recent: { txn: 'txn_00', url: 'https://crankhog.app/checkout/?_ptxn=txn_00', price_id: 'pri_std_m' } }).db, { fetch: paid.fetchImpl }))
    expect(twice.status).toBe(409)
    expect(((await twice.json()) as { message: string }).message).toMatch(/payment went through/)
    expect(paid.calls.map((c) => c.method)).toEqual(['GET'])
  })

  it('makes a new checkout where the last one is gone from Paddle or was cancelled there, rather than hand it out', async () => {
    for (const [code, body] of [
      [404, { error: { code: 'not_found' } }],
      [200, { data: { id: 'txn_00', status: 'canceled' } }],
    ] as const) {
      const p = fakePaddle(
        (url) => (url.endsWith('/transactions/txn_00') ? body : { data: { id: 'txn_05', checkout: { url: 'https://crankhog.app/checkout/?_ptxn=txn_05' } } }),
        (url) => (url.endsWith('/transactions/txn_00') ? code : 200),
      )
      const res = await handle(op(STANDARD), deps(fakeDb({ recent: { txn: 'txn_00', url: 'https://crankhog.app/checkout/?_ptxn=txn_00', price_id: 'pri_std_m' } }).db, { fetch: p.fetchImpl }))
      expect(await res.json()).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_05' })
      // nothing to cancel: it's gone already
      expect(p.calls.map((c) => c.method)).toEqual(['GET', 'POST'])
    }
  })

  it('goes to Paddle’s live API once set live', async () => {
    const p = fakePaddle(() => ({ data: { checkout: { url: 'https://crankhog.app/checkout/?_ptxn=txn_02' } } }))
    await handle(op(STANDARD), deps(fakeDb().db, { fetch: p.fetchImpl, paddle: { ...paddle, sandbox: false } }))
    expect(p.priceReads[0]).toBe('https://api.paddle.com/prices?status=active&per_page=200')
    expect(p.calls[0]!.url).toBe('https://api.paddle.com/transactions')
  })

  it('sells nothing to a rider already set up', async () => {
    const p = fakePaddle(() => ({}))
    const res = await handle(op(STANDARD), deps(fakeDb({ plan: { active: true } }).db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { code: string }).code).toBe('active')
    expect(p.calls).toEqual([])
  })

  it('says so when Paddle has no checkout page, or doesn’t answer', async () => {
    expect((await handle(op(STANDARD), deps(fakeDb().db, { fetch: fakePaddle(() => ({ data: { checkout: null } })).fetchImpl }))).status).toBe(502)
    expect((await handle(op(STANDARD), deps(fakeDb().db, { fetch: fakePaddle(() => ({ error: {} }), 500).fetchImpl }))).status).toBe(502)
  })
})

describe('billing: an extra month', () => {
  it('checks out the plan’s extra month, made out to the rider and their Paddle customer', async () => {
    const p = fakePaddle(() => ({ data: { id: 'txn_05', checkout: { url: 'https://crankhog.app/checkout/?_ptxn=txn_05' } } }))
    const res = await handle(op({ op: 'extra' }), deps(fakeDb({ plan: { active: true, status: 'active', plan: 'plus', customer_id: 'ctm_01', subscription_id: 'sub_01' } }).db, { fetch: p.fetchImpl }))
    expect(await res.json()).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_05' })
    expect(p.calls[0]!.body).toEqual({ items: [{ price_id: 'pri_plus_x', quantity: 1 }], customer_id: 'ctm_01', custom_data: { user_id: RIDER, sig: SIG } })
  })

  it('sells no extra month without a plan, while the last payment hasn’t gone through, or when it’s set to end', async () => {
    for (const plan of [undefined, { active: false, status: 'canceled' }, { active: true, status: 'past_due' }, { active: true, status: 'active', plan: 'plus', ends_at: '2027-01-16T11:58:00Z' }]) {
      const p = fakePaddle(() => ({}))
      const res = await handle(op({ op: 'extra' }), deps(fakeDb({ plan }).db, { fetch: p.fetchImpl }))
      expect(res.status).toBe(409)
      expect(p.calls).toEqual([])
    }
  })
})

describe('billing: ending it with the account', () => {
  it('cancels the plan’s subscription first, then any other of this rider’s, never another rider’s on the same Paddle customer', async () => {
    const OTHER = '9a1e2b3c-4d5e-4f60-8a7b-6c5d4e3f2a10'
    // one tagged as Paddle sends it, one by its id alone (found in the price list)
    const item = { price: STD_M }
    const byId = { price: { id: 'pri_plus_m' } }
    const p = fakePaddle((url) =>
      url.includes('?customer_id=')
        ? {
            data: [
              { id: 'sub_01', items: [item], custom_data: { user_id: RIDER, sig: SIG } },
              // another of this rider's, signed for them
              { id: 'sub_02', items: [byId], custom_data: { user_id: RIDER, sig: SIG } },
              // another CrankHog account paid with the same email (a parent paying for two)
              { id: 'sub_03', items: [item], custom_data: { user_id: OTHER, sig: '0'.repeat(64) } },
              // something else Paddle sells for CrankHog, one day
              { id: 'sub_04', items: [{ price: { id: 'pri_mug' } }], custom_data: { user_id: RIDER, sig: SIG } },
            ],
          }
        : { data: { status: 'canceled' } },
    )
    const res = await handle(op({ op: 'cancel' }), deps(fakeDb({ plan: { active: true, status: 'active', customer_id: 'ctm_01', subscription_id: 'sub_01' } as Plan }).db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
    expect(p.calls.map((c) => c.url)).toEqual([
      'https://sandbox-api.paddle.com/subscriptions/sub_01/cancel',
      'https://sandbox-api.paddle.com/subscriptions?customer_id=ctm_01&status=active,past_due,paused,trialing',
      'https://sandbox-api.paddle.com/subscriptions/sub_02/cancel',
    ])
    expect(p.calls[0]!.body).toEqual({ effective_from: 'immediately' })
  })

  it('still cancels the plan’s own when listing the rest fails', async () => {
    const p = fakePaddle((url) => (url.includes('?customer_id=') ? {} : { data: { status: 'canceled' } }), (url) => (url.includes('?customer_id=') ? 503 : 200))
    const res = await handle(op({ op: 'cancel' }), deps(fakeDb({ plan: { active: true, status: 'active', customer_id: 'ctm_01', subscription_id: 'sub_01' } as Plan }).db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
    expect(p.calls[0]!.url).toBe('https://sandbox-api.paddle.com/subscriptions/sub_01/cancel')
  })

  it('says so, to be tried again, when Paddle won’t let it cancel (no permission, rate limited)', async () => {
    for (const status of [401, 403, 429]) {
      const p = fakePaddle(() => ({ error: {} }), status)
      const res = await handle(op({ op: 'cancel' }), deps(fakeDb({ plan: { active: true, status: 'active', subscription_id: 'sub_01' } as Plan }).db, { fetch: p.fetchImpl }))
      expect(res.status).toBe(502)
    }
  })

  it('takes a subscription Paddle says it can’t cancel (cancelled already) as cancelled', async () => {
    const p = fakePaddle(() => ({ error: { code: 'subscription_locked_canceled' } }), (url) => (url.includes('?customer_id=') ? 200 : 400))
    const res = await handle(op({ op: 'cancel' }), deps(fakeDb({ plan: { active: true, status: 'active', subscription_id: 'sub_01' } as Plan }).db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
  })

  it('has nothing to cancel without a subscription', async () => {
    const p = fakePaddle(() => ({}))
    expect((await handle(op({ op: 'cancel' }), deps(fakeDb().db, { fetch: p.fetchImpl }))).status).toBe(200)
    expect(p.calls).toEqual([])
  })
})

describe('billing: managing the subscription', () => {
  it('opens Paddle’s customer portal on the rider’s subscription', async () => {
    const p = fakePaddle(() => ({ data: { urls: { general: { overview: 'https://sandbox-customer-portal.paddle.com/cpl_01' } } } }))
    const res = await handle(op({ op: 'portal' }), deps(fakeDb({ plan: { active: true, customer_id: 'ctm_01', subscription_id: 'sub_01' } }).db, { fetch: p.fetchImpl }))
    expect(await res.json()).toEqual({ url: 'https://sandbox-customer-portal.paddle.com/cpl_01' })
    expect(p.calls[0]).toMatchObject({ url: 'https://sandbox-api.paddle.com/customers/ctm_01/portal-sessions', body: { subscription_ids: ['sub_01'] } })
  })

  it('has nothing to manage for a rider who never paid', async () => {
    const res = await handle(op({ op: 'portal' }), deps(fakeDb().db, { fetch: fakePaddle(() => ({})).fetchImpl }))
    expect(res.status).toBe(409)
  })
})

describe('billing: Paddle’s events', () => {
  it('keeps a signed subscription event as the rider’s plan, with the plan its price names', async () => {
    const { db, calls } = fakeDb()
    const body = event()
    const res = await handle(hook(body), deps(db))
    expect(res.status).toBe(200)
    expect(calls).toEqual([
      {
        fn: 'ai_plan_set',
        args: {
          p_user: RIDER,
          p_status: 'active',
          p_period_start: '2026-12-16T11:58:00Z',
          p_period_end: '2027-01-16T11:58:00Z',
          p_customer: 'ctm_01',
          p_subscription: 'sub_01',
          p_event: 'evt_01',
          p_event_at: '2026-12-16T11:59:00.000Z',
          p_plan: 'standard',
          p_cycle: 'month',
          p_price_cents: 299,
          p_ends_at: null,
        },
      },
    ])
  })

  it('keeps when a cancellation or pause set in Paddle ends it, and nothing for a resume', async () => {
    const cancel = fakeDb()
    await handle(hook(event({ event_type: 'subscription.updated', event_id: 'evt_22' }, { scheduled_change: { action: 'cancel', effective_at: '2027-01-16T11:58:00Z', resume_at: null } })), deps(cancel.db))
    expect(cancel.calls.at(-1)!.args).toMatchObject({ p_ends_at: '2027-01-16T11:58:00Z' })
    const resume = fakeDb()
    await handle(hook(event({ event_type: 'subscription.updated', event_id: 'evt_23' }, { scheduled_change: { action: 'resume', effective_at: '2027-02-01T00:00:00Z', resume_at: null } })), deps(resume.db))
    expect(resume.calls.at(-1)!.args).toMatchObject({ p_ends_at: null })
  })

  it('logs a subscription to a price that isn’t one of the plans, which turns nothing on', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await handle(hook(event({ event_id: 'evt_24' }, { items: [{ price: { ...STD_M, custom_data: null }, quantity: 1 }] })), deps(fakeDb({ kept: 'unknown-price' }).db, { fetch: fakePaddle(() => ({})).fetchImpl }))
    expect(res.status).toBe(200)
    expect(said.mock.calls.join(' ')).toMatch(/sub_01 .*isn't one of the plans/)
  })

  it('says so when Paddle won’t cancel a second subscription, rather than that it did, and tries again when Paddle can’t answer', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const waits: number[] = []
    const sleep = async (ms: number) => void waits.push(ms)
    const refused = fakePaddle(() => ({ error: { code: 'not_cancellable' } }), 422)
    expect((await handle(hook(event({ event_id: 'evt_26' }, { id: 'sub_03' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: refused.fetchImpl, sleep }))).status).toBe(200)
    expect(String(said.mock.calls.at(-1)?.[0])).toMatch(/sub_03 .*wouldn't cancel it \(422\): cancel it in Paddle; Paddle wouldn't refund it \(422\)/)
    // only a 409 (busy) is looked at again
    expect(waits).toEqual([])
    const down = fakePaddle(() => ({ error: {} }), 503)
    expect((await handle(hook(event({ event_id: 'evt_27' }, { id: 'sub_04' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: down.fetchImpl }))).status).toBe(500)
  })

  it('looks again a second after Paddle answers a cancel with 409 (another delivery cancelling it), before asking for it by hand', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const waits: number[] = []
    const sleep = async (ms: number) => void waits.push(ms)
    // busy with another delivery's cancel: active at first, cancelled a second later
    let looks = 0
    const busy = fakePaddle(
      (url) => (url.includes('/transactions?') ? { data: [] } : url.endsWith('/cancel') ? { error: { code: 'subscription_locked_processing' } } : { data: { id: 'sub_05', status: looks++ === 0 ? 'active' : 'canceled' } }),
      (url) => (url.endsWith('/cancel') ? 409 : 200),
    )
    expect((await handle(hook(event({ event_id: 'evt_26c' }, { id: 'sub_05' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: busy.fetchImpl, sleep }))).status).toBe(200)
    expect(waits).toEqual([1000])
    expect(String(said.mock.calls.at(-1)?.[0])).toMatch(/sub_05 .*; cancelled already;/)
    // still not cancelled after the second look: says Paddle was busy with it, never that Paddle wouldn't cancel it
    const stuck = fakePaddle(
      (url) => (url.includes('/transactions?') ? { data: [] } : url.endsWith('/cancel') ? { error: { code: 'subscription_locked_processing' } } : { data: { id: 'sub_06', status: 'active' } }),
      (url) => (url.endsWith('/cancel') ? 409 : 200),
    )
    await handle(hook(event({ event_id: 'evt_26d' }, { id: 'sub_06' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: stuck.fetchImpl, sleep }))
    expect(waits).toEqual([1000, 1000])
    const words = String(said.mock.calls.at(-1)?.[0])
    expect(words).toMatch(/sub_06 .*Paddle was busy with it \(409\), likely being cancelled by another delivery: check it's cancelled in Paddle/)
    expect(words).not.toMatch(/wouldn't cancel/)
    // a 409 that's cancelled at the first look waits for nothing
    const done = fakePaddle(
      (url) => (url.includes('/transactions?') ? { data: [] } : url.endsWith('/cancel') ? { error: { code: 'subscription_locked_canceled' } } : { data: { id: 'sub_07', status: 'canceled' } }),
      (url) => (url.endsWith('/cancel') ? 409 : 200),
    )
    await handle(hook(event({ event_id: 'evt_26e' }, { id: 'sub_07' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: done.fetchImpl, sleep }))
    expect(waits).toEqual([1000, 1000])
    expect(String(said.mock.calls.at(-1)?.[0])).toMatch(/sub_07 .*; cancelled already;/)
  })

  /** Paddle for a second subscription: its cancel, its payments, and any refunds already asked for. */
  const secondPaddle = (payments: unknown[], refunds: unknown[] = [], refundStatus = 200) =>
    fakePaddle(
      (url) =>
        url.includes('/transactions?subscription_id=')
          ? { data: payments }
          : url.includes('/adjustments?transaction_id=')
            ? { data: refunds }
            : url.endsWith('/adjustments')
              ? { data: { id: 'adj_20', status: 'pending_approval' } }
              : { data: { id: 'sub_02', status: 'canceled' } },
      (url) => (url.endsWith('/adjustments') ? refundStatus : 200),
    )

  it('cancels a second paid subscription while another is paid up, refunds its payment in full, and logs both', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const p = secondPaddle([{ id: 'txn_20', status: 'completed' }])
    const res = await handle(hook(event({ event_id: 'evt_25' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
    expect(p.calls.map((c) => [c.method, c.url])).toEqual([
      ['POST', 'https://sandbox-api.paddle.com/subscriptions/sub_02/cancel'],
      ['GET', 'https://sandbox-api.paddle.com/transactions?subscription_id=sub_02&status=paid,completed'],
      ['GET', 'https://sandbox-api.paddle.com/adjustments?transaction_id=txn_20&action=refund'],
      ['POST', 'https://sandbox-api.paddle.com/adjustments'],
    ])
    expect(p.calls[3]!.body).toMatchObject({ action: 'refund', type: 'full', transaction_id: 'txn_20' })
    expect(String(said.mock.calls[0]?.[0])).toMatch(/sub_02 .*second one.*cancelled; refunded txn_20/)
  })

  it('never asks for a refund twice: one already asked for, or one another delivery has claimed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const asked = secondPaddle([{ id: 'txn_20', status: 'completed' }], [{ id: 'adj_19', status: 'pending_approval' }])
    expect((await handle(hook(event({ event_id: 'evt_28' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: asked.fetchImpl }))).status).toBe(200)
    expect(asked.calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['https://sandbox-api.paddle.com/subscriptions/sub_02/cancel'])
    // another delivery holds the claim and no refund's asked for yet: never "refunded"; Paddle sends this again
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const claimed = secondPaddle([{ id: 'txn_20', status: 'completed' }])
    const held = await handle(hook(event({ event_id: 'evt_28b' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription', claimed: ['refund:txn_20'] }).db, { fetch: claimed.fetchImpl }))
    expect(held.status).toBe(503)
    expect(claimed.calls.some((c) => c.method === 'POST' && c.url.endsWith('/adjustments'))).toBe(false)
    const last = String(said.mock.calls.at(-1)?.[0])
    expect(last).toMatch(/refund of txn_20 is under way elsewhere or stalled/)
    expect(last).not.toMatch(/refunded txn_20/)
  })

  it('sends one refund when two deliveries come at once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const shared = fakeDb({ kept: 'second-subscription' })
    const p = secondPaddle([{ id: 'txn_20', status: 'completed' }])
    await Promise.all([
      handle(hook(event({ event_type: 'subscription.created', event_id: 'evt_31a' }, { id: 'sub_02' })), deps(shared.db, { fetch: p.fetchImpl })),
      handle(hook(event({ event_type: 'subscription.activated', event_id: 'evt_31b' }, { id: 'sub_02' })), deps(shared.db, { fetch: p.fetchImpl })),
    ])
    expect(p.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/adjustments'))).toHaveLength(1)
  })

  it('keeps its claim where Paddle didn’t say (the refund may have gone), and lets it go where Paddle said no', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const db = fakeDb({ kept: 'second-subscription' })
    const down = secondPaddle([{ id: 'txn_20', status: 'completed' }], [], 503)
    expect((await handle(hook(event({ event_id: 'evt_32a' }, { id: 'sub_02' })), deps(db.db, { fetch: down.fetchImpl }))).status).toBe(500)
    expect([...db.claims.keys()]).toEqual(['refund:txn_20'])
    const refused = fakeDb({ kept: 'second-subscription' })
    const no = secondPaddle([{ id: 'txn_20', status: 'completed' }], [], 403)
    expect((await handle(hook(event({ event_id: 'evt_32c' }, { id: 'sub_02' })), deps(refused.db, { fetch: no.fetchImpl }))).status).toBe(200)
    expect([...refused.claims.keys()]).toEqual([])
  })

  it('takes a refusal Paddle gives because a refund was asked for meanwhile as refunded', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let lists = 0
    const p = fakePaddle(
      (url) =>
        url.includes('/transactions?subscription_id=')
          ? { data: [{ id: 'txn_20', status: 'completed' }] }
          : url.includes('/adjustments?transaction_id=')
            ? { data: lists++ === 0 ? [] : [{ id: 'adj_18', status: 'pending_approval' }] }
            : url.endsWith('/adjustments')
              ? { error: { code: 'transaction_refund_exceeds' } }
              : { data: { id: 'sub_02', status: 'canceled' } },
      (url) => (url.endsWith('/adjustments') ? 400 : 200),
    )
    await handle(hook(event({ event_id: 'evt_32b' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: p.fetchImpl }))
    expect(String(said.mock.calls[0]?.[0])).toMatch(/refunded txn_20/)
  })

  it('waits for a payment Paddle hasn’t completed, which its own event refunds, and says a cancel done before is done', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const early = secondPaddle([{ id: 'txn_21', status: 'paid' }])
    expect((await handle(hook(event({ event_id: 'evt_29' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: early.fetchImpl }))).status).toBe(200)
    expect(early.calls.some((c) => c.method === 'POST' && c.url.endsWith('/adjustments'))).toBe(false)
    expect(String(said.mock.calls[0]?.[0])).toMatch(/txn_21 isn't complete yet: it's refunded when it is/)
    // a cancel Paddle refuses because it's cancelled already (a retry after one that went through)
    const again = fakePaddle(
      (url) => (url.includes('/transactions?') ? { data: [] } : url.endsWith('/cancel') ? { error: { code: 'subscription_locked_canceled' } } : { data: { id: 'sub_02', status: 'canceled' } }),
      (url) => (url.endsWith('/cancel') ? 400 : 200),
    )
    await handle(hook(event({ event_id: 'evt_29b' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: again.fetchImpl }))
    expect(String(said.mock.calls[1]?.[0])).toMatch(/sub_02 .*; cancelled already;/)
  })

  it('refunds a second subscription’s payment as it completes, and never the kept subscription’s', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const paidFor = (sub: string) => event({ event_type: 'transaction.completed', event_id: `evt_33_${sub}` }, { id: 'txn_22', subscription_id: sub, items: [{ price: STD_M, quantity: 1 }] })
    const kept = { active: true, status: 'active', subscription_id: 'sub_01' }
    const p = secondPaddle([])
    expect((await handle(hook(paidFor('sub_02')), deps(fakeDb({ plan: kept }).db, { fetch: p.fetchImpl }))).status).toBe(200)
    expect(p.calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['https://sandbox-api.paddle.com/subscriptions/sub_02/cancel', 'https://sandbox-api.paddle.com/adjustments'])
    expect(p.calls.find((c) => c.url.endsWith('/adjustments'))!.body).toMatchObject({ action: 'refund', type: 'full', transaction_id: 'txn_22' })
    expect(String(said.mock.calls[0]?.[0])).toMatch(/txn_22 paid for subscription sub_02, a second one.*refunded txn_22/)
    // the kept one's own renewal, or a rider with none kept paid up: nothing refunded
    for (const plan of [kept, { active: false, status: 'canceled', subscription_id: 'sub_01' }]) {
      const q = secondPaddle([])
      await handle(hook(paidFor(plan === kept ? 'sub_01' : 'sub_02')), deps(fakeDb({ plan }).db, { fetch: q.fetchImpl }))
      expect(q.calls).toEqual([])
    }
  })

  it('says to refund by hand when Paddle won’t take the refund, and to check when no payment is found', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const denied = secondPaddle([{ id: 'txn_20', status: 'completed' }], [], 403)
    expect((await handle(hook(event({ event_id: 'evt_30b' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: denied.fetchImpl }))).status).toBe(200)
    expect(String(said.mock.calls[0]?.[0])).toMatch(/wouldn't refund it \(403\): refund txn_20 in Paddle/)
    const none = secondPaddle([])
    await handle(hook(event({ event_id: 'evt_30c' }, { id: 'sub_02' })), deps(fakeDb({ kept: 'second-subscription' }).db, { fetch: none.fetchImpl }))
    expect(String(said.mock.calls[1]?.[0])).toMatch(/no payment of it found yet: it's refunded when one completes/)
  })

  it('reads the plan from Paddle’s price list when the event’s price isn’t tagged, and keeps the plan as it was when it can’t tell', async () => {
    const byId = fakeDb()
    await handle(hook(event({ event_id: 'evt_20' }, { items: [{ price: { id: 'pri_plus_y' }, quantity: 1 }] })), deps(byId.db, { fetch: fakePaddle(() => ({})).fetchImpl }))
    expect(byId.calls.at(-1)!.args).toMatchObject({ p_plan: 'plus', p_cycle: 'year', p_price_cents: 5599 })
    const none = fakeDb()
    await handle(hook(event({ event_id: 'evt_21' }, { items: [] })), deps(none.db))
    expect(none.calls.at(-1)!.args).toMatchObject({ p_plan: null, p_cycle: null, p_price_cents: null })
  })

  it('takes nothing unsigned, signed with another secret, signed long ago, or changed after signing, and touches nothing', async () => {
    const { db, calls } = fakeDb()
    const body = event()
    expect((await handle(hook(body, null), deps(db))).status).toBe(401)
    expect((await handle(hook(body, sign(body, undefined, 'another-secret')), deps(db))).status).toBe(401)
    expect((await handle(hook(body, sign(body, Math.floor(NOW / 1000) - 3600)), deps(db))).status).toBe(401)
    expect((await handle(hook(body.replace('active', 'canceled'), sign(body)), deps(db))).status).toBe(401)
    expect((await handle(hook(body, 'garbage'), deps(db))).status).toBe(401)
    expect(calls).toEqual([])
  })

  it('takes a signature while Paddle rotates its secret (two h1)', async () => {
    const body = event()
    const ts = Math.floor(NOW / 1000)
    const ok = createHmac('sha256', SECRET).update(`${ts}:${body}`).digest('hex')
    expect(await signedByPaddle(new TextEncoder().encode(body), `ts=${ts};h1=${'0'.repeat(64)};h1=${ok}`, SECRET, NOW)).toBe(true)
  })

  it('finds whose subscription it is when the event doesn’t say, and lets go of one no rider is known for', async () => {
    const known = fakeDb({ owner: RIDER })
    const body = event({ event_type: 'subscription.updated', event_id: 'evt_02' }, { custom_data: null, status: 'past_due' })
    expect((await handle(hook(body), deps(known.db))).status).toBe(200)
    expect(known.calls.map((c) => c.fn)).toEqual(['ai_plan_owner', 'ai_plan_set'])
    expect(known.calls[1]!.args).toMatchObject({ p_user: RIDER, p_status: 'past_due' })

    const unknown = fakeDb({ owner: null })
    expect((await handle(hook(body), deps(unknown.db))).status).toBe(200)
    expect(unknown.calls.map((c) => c.fn)).toEqual(['ai_plan_owner'])
  })

  it('never takes a rider’s id it didn’t sign: a checkout opened elsewhere can’t name anyone', async () => {
    const forged = fakeDb({ owner: null })
    const body = event({ event_id: 'evt_09' }, { custom_data: { user_id: RIDER } })
    expect((await handle(hook(body), deps(forged.db))).status).toBe(200)
    expect(forged.calls.map((c) => c.fn)).toEqual(['ai_plan_owner'])
    const wrong = fakeDb({ owner: null })
    const body2 = event({ event_id: 'evt_10' }, { custom_data: { user_id: RIDER, sig: '0'.repeat(64) } })
    expect((await handle(hook(body2), deps(wrong.db))).status).toBe(200)
    expect(wrong.calls.map((c) => c.fn)).toEqual(['ai_plan_owner'])
  })

  it('cancels the subscription of a rider who has since deleted their account, and is done when Paddle says it’s cancelled already', async () => {
    const p = fakePaddle(() => ({ data: { id: 'sub_01', status: 'canceled' } }))
    const res = await handle(hook(event({ event_type: 'subscription.updated', event_id: 'evt_11' })), deps(fakeDb({ kept: 'no-user' }).db, { fetch: p.fetchImpl }))
    expect(res.status).toBe(200)
    expect(p.calls.map((c) => c.url)).toEqual(['https://sandbox-api.paddle.com/subscriptions/sub_01/cancel'])
    for (const status of [400, 404, 409, 422]) {
      const done = fakePaddle(() => ({ error: {} }), status)
      expect((await handle(hook(event({ event_type: 'subscription.updated', event_id: `evt_12_${status}` })), deps(fakeDb({ kept: 'no-user' }).db, { fetch: done.fetchImpl }))).status).toBe(200)
    }
    // no permission: Paddle tries the event again later, once it's fixed
    const denied = fakePaddle(() => ({ error: {} }), 403)
    expect((await handle(hook(event({ event_type: 'subscription.updated', event_id: 'evt_15' })), deps(fakeDb({ kept: 'no-user' }).db, { fetch: denied.fetchImpl }))).status).toBe(500)
    // Paddle down: tried again later
    const down = fakePaddle(() => ({ error: {} }), 503)
    expect((await handle(hook(event({ event_type: 'subscription.updated', event_id: 'evt_13' })), deps(fakeDb({ kept: 'no-user' }).db, { fetch: down.fetchImpl }))).status).toBe(500)
  })

  it('never takes a rider signed with Paddle’s webhook secret instead of this server’s own', async () => {
    const db = fakeDb({ owner: null })
    const body = event({ event_id: 'evt_14' }, { custom_data: { user_id: RIDER, sig: await userSig(SECRET, RIDER) } })
    await handle(hook(body), deps(db.db))
    expect(db.calls.map((c) => c.fn)).toEqual(['ai_plan_owner'])
  })

  /** A completed transaction's details as Paddle sends them: totals with tax, and what it brought in (earnings). */
  const paid = (grand: number, earnings: number | null, over: Record<string, unknown> = {}) => ({
    totals: { subtotal: String(grand - 50), discount: '0', tax: '50', total: String(grand), grand_total: String(grand), fee: null, earnings: null, currency_code: 'USD' },
    payout_totals: earnings === null ? null : { earnings: String(earnings), currency_code: 'USD' },
    ...over,
  })

  it('puts an extra month in the rider’s bank once its payment is done, at what it brought in', async () => {
    const { db, calls } = fakeDb()
    // $4.99 plus 50¢ tax: Paddle keeps 5 % of $5.49 and 50¢, and the tax goes to the taxman, so $4.21 came in, a few
    // cents less than the price less the fee ($4.24), as the fee was taken on the tax too
    const body = event({ event_type: 'transaction.completed', event_id: 'evt_30' }, { id: 'txn_05', status: 'completed', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }], details: paid(549, 421) })
    expect((await handle(hook(body), deps(db))).status).toBe(200)
    expect(calls).toEqual([{ fn: 'ai_hosted_extra_add', args: { p_user: RIDER, p_txn: 'txn_05', p_micro: 4_210_000, p_unit: planMicro(499, 'month'), p_total_cents: 549, p_currency: 'USD' } }])
    expect(planMicro(499, 'month')).toBe(4_240_500)
    expect(netMicro(499)).toBe(4_240_500)
  })

  it('never credits an extra month more than its price less the fee, and takes the price where Paddle hasn’t said what came in', async () => {
    const big = fakeDb()
    await handle(hook(event({ event_type: 'transaction.completed', event_id: 'evt_34' }, { id: 'txn_09', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }], details: paid(499, 999) })), deps(big.db))
    expect(big.calls[0]!.args).toMatchObject({ p_micro: netMicro(499) })
    const unsaid = fakeDb()
    await handle(hook(event({ event_type: 'transaction.completed', event_id: 'evt_35' }, { id: 'txn_10', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }] })), deps(unsaid.db))
    expect(unsaid.calls[0]!.args).toMatchObject({ p_micro: netMicro(499) })
  })

  it('adds nothing for an extra month a discount made free, or one knocked down with nothing said of what came in, and logs it', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const free = fakeDb()
    await handle(hook(event({ event_type: 'transaction.completed', event_id: 'evt_36' }, { id: 'txn_11', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }], details: paid(0, 0) })), deps(free.db))
    const knocked = fakeDb()
    const details = paid(299, null, { totals: { subtotal: '499', discount: '200', tax: '0', total: '299', grand_total: '299', currency_code: 'USD' } })
    await handle(hook(event({ event_type: 'transaction.completed', event_id: 'evt_37' }, { id: 'txn_12', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }], details })), deps(knocked.db))
    expect([...free.calls, ...knocked.calls]).toEqual([])
    expect(said.mock.calls.join(' ')).toMatch(/txn_11 .*brought in nothing[\s\S]*txn_12 .*brought in nothing/)
  })

  it('keeps what a subscription payment brought in for its billing period, never more than the plan’s price less the fee', async () => {
    const { db, calls } = fakeDb()
    const body = event({ event_type: 'transaction.completed', event_id: 'evt_38' }, { id: 'txn_13', subscription_id: 'sub_01', billing_period: { starts_at: '2026-12-16T11:58:00Z', ends_at: '2027-01-16T11:58:00Z' }, items: [{ price: STD_M, quantity: 1 }], details: paid(329, 215) })
    expect((await handle(hook(body), deps(db))).status).toBe(200)
    expect(writes(calls)).toEqual([{ fn: 'ai_hosted_paid_add', args: { p_subscription: 'sub_01', p_txn: 'txn_13', p_period_start: '2026-12-16T11:58:00Z', p_micro: 2_150_000, p_total_cents: 329, p_currency: 'USD' } }])
    const year = fakeDb()
    await handle(hook(event({ event_type: 'transaction.completed', event_id: 'evt_39' }, { id: 'txn_14', subscription_id: 'sub_01', billing_period: { starts_at: '2026-12-16T11:58:00Z', ends_at: '2027-12-16T11:58:00Z' }, items: [{ price: PLUS_Y, quantity: 1 }], details: paid(9999, 9000) })), deps(year.db))
    expect(writes(year.calls)[0]!.args).toMatchObject({ p_micro: 12 * planMicro(5599, 'year') })
  })

  it('takes a refund or chargeback back once Paddle approves it, and lets anything else by', async () => {
    const { db, calls } = fakeDb()
    const adj = (over: Record<string, unknown>) => event({ event_type: 'adjustment.updated', event_id: `evt_a${calls.length}` }, { id: 'adj_01', action: 'refund', status: 'approved', transaction_id: 'txn_05', totals: { subtotal: '499', tax: '50', total: '549', currency_code: 'USD' }, ...over })
    expect((await handle(hook(adj({})), deps(db))).status).toBe(200)
    expect(calls).toEqual([{ fn: 'ai_hosted_refund', args: { p_txn: 'txn_05', p_adjustment: 'adj_01', p_cents: 549, p_currency: 'USD' } }])
    for (const over of [{ status: 'pending_approval' }, { status: 'rejected' }, { action: 'credit' }, { action: 'chargeback_warning' }]) await handle(hook(adj(over)), deps(db))
    expect(calls).toHaveLength(1)
    await handle(hook(adj({ id: 'adj_02', action: 'chargeback' })), deps(db))
    expect(calls).toHaveLength(2)
  })

  it('has Paddle send again a fresh refund with no AI kept for its transaction yet, and lets an old one go, logging both', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const none = fakeDb()
    none.db.rpc = async <T,>() => 'none' as T
    const refund = (made: number, id: string) =>
      event({ event_type: 'adjustment.updated', event_id: `evt_${id}` }, { id, action: 'refund', status: 'approved', transaction_id: 'txn_99', created_at: new Date(made).toISOString(), totals: { total: '329', currency_code: 'USD' } })
    expect((await handle(hook(refund(NOW - 5 * 60_000, 'adj_09')), deps(none.db))).status).toBe(503)
    expect(String(said.mock.calls[0]?.[0])).toMatch(/adj_09 .*txn_99.*nothing taken back yet/)
    // an hour and more on: it's for something CrankHog never kept AI for
    expect((await handle(hook(refund(NOW - 2 * 3_600_000, 'adj_10')), deps(none.db))).status).toBe(200)
    expect(String(said.mock.calls[1]?.[0])).toMatch(/adj_10 .*nothing taken back$/)
  })

  it('logs an extra month bought on a checkout it didn’t sign, and one paid for nothing of CrankHog’s, keeping nothing', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { db, calls } = fakeDb()
    // a renewal Paddle hasn't said the earnings of: nothing kept for it (the price stands), nothing logged
    const renewal = event({ event_type: 'transaction.completed', event_id: 'evt_31' }, { id: 'txn_06', subscription_id: 'sub_01', items: [{ price: STD_M, quantity: 1 }] })
    expect((await handle(hook(renewal), deps(db))).status).toBe(200)
    const unsigned = event({ event_type: 'transaction.completed', event_id: 'evt_32' }, { id: 'txn_07', subscription_id: null, custom_data: { user_id: RIDER }, items: [{ price: PLUS_X, quantity: 1 }] })
    expect((await handle(hook(unsigned), deps(db))).status).toBe(200)
    const mug = event({ event_type: 'transaction.completed', event_id: 'evt_40' }, { id: 'txn_15', subscription_id: null, items: [{ price: CATALOG.at(-1), quantity: 1 }] })
    expect((await handle(hook(mug), deps(db, { fetch: fakePaddle(() => ({})).fetchImpl }))).status).toBe(200)
    expect(writes(calls)).toEqual([])
    const lines = said.mock.calls.map((c) => String(c[0]))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/txn_07 .*didn't sign/)
    expect(lines[1]).toMatch(/txn_15 .*nothing that's one of its prices/)
  })

  it('logs an extra month for an account since deleted', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const gone = fakeDb()
    gone.db.rpc = async <T,>(fn: string) => (fn === 'ai_hosted_extra_add' ? 'no-user' : null) as T
    await handle(hook(event({ event_type: 'transaction.completed', event_id: 'evt_41' }, { id: 'txn_16', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }] })), deps(gone.db))
    expect(String(said.mock.calls[0]?.[0])).toMatch(/txn_16 .*since deleted/)
  })

  it('asks Paddle to try an extra month again when the database can’t keep it', async () => {
    const body = event({ event_type: 'transaction.completed', event_id: 'evt_33' }, { id: 'txn_08', subscription_id: null, items: [{ price: PLUS_X, quantity: 1 }] })
    expect((await handle(hook(body), deps(fakeDb({ fail: 'ai_hosted_extra_add' }).db))).status).toBe(500)
  })

  it('lets other events by, and refuses a subscription event it can’t read', async () => {
    const { db, calls } = fakeDb()
    const other = event({ event_type: 'customer.updated' })
    expect((await handle(hook(other), deps(db))).status).toBe(200)
    const odd = event({}, { status: 'sleeping' })
    expect((await handle(hook(odd), deps(db))).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('asks Paddle to try again when the database can’t keep it', async () => {
    const res = await handle(hook(event()), deps(fakeDb({ fail: 'ai_plan_set' }).db))
    expect(res.status).toBe(500)
  })
})
