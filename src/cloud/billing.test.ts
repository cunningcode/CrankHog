import type { SupabaseClient } from '@supabase/supabase-js'
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { BillingApi } from './billing'

/** supabase-js's functions client, answering each invoke from `reply`. */
function api(reply: (body: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const invoke = vi.fn(async (_name: string, opts: { body: Record<string, unknown> }) => reply(opts.body))
  return { billing: new BillingApi({ functions: { invoke } } as unknown as SupabaseClient), invoke }
}
const refused = (status: number, body: unknown) => ({ data: null, error: new FunctionsHttpError(Response.json(body, { status })) })

describe('BillingApi', () => {
  it('reads the plans on sale, keeping only plans it knows with a monthly price and whole cents', async () => {
    const { billing, invoke } = api(() => ({
      data: {
        plans: [
          { plan: 'standard', month: 299, year: 3399, extra: 299 },
          { plan: 'gold', month: 1999, year: null, extra: null },
          { plan: 'plus', month: null, year: 5599, extra: 499 },
          { plan: 'max', month: 999, year: 107.99, extra: '999' },
          'nonsense',
        ],
      },
      error: null,
    }))
    expect(await billing.prices()).toEqual({
      plans: [
        { plan: 'standard', month: 299, year: 3399, extra: 299 },
        { plan: 'max', month: 999, year: null, extra: null },
      ],
    })
    expect(invoke).toHaveBeenCalledWith('billing', { body: { op: 'prices' }, timeout: 20_000 })
  })

  it('says why when the server refuses, can’t be reached, or answers something else', async () => {
    expect(await api(() => refused(502, { message: 'Paddle didn’t answer. Try again in a minute.' })).billing.prices()).toEqual({ plans: [], error: 'Paddle didn’t answer. Try again in a minute.' })
    expect((await api(() => ({ data: null, error: new FunctionsFetchError('offline') })).billing.prices()).error).toMatch(/couldn’t be reached/)
    expect((await api(() => ({ data: { nope: true }, error: null })).billing.prices()).error).toMatch(/doesn’t understand/)
  })

  it('asks for a plan’s checkout, or an extra month’s, and hands back only an https page', async () => {
    const { billing, invoke } = api((b) => ({ data: { url: b.op === 'extra' ? 'https://crankhog.app/checkout/?_ptxn=txn_09' : 'http://evil.test/' }, error: null }))
    expect(await billing.extra()).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_09' })
    expect((await billing.checkout('plus', 'year')).url).toBeNull()
    expect(invoke.mock.calls.map((c) => c[1].body)).toEqual([{ op: 'extra' }, { op: 'checkout', plan: 'plus', cycle: 'year' }])
  })

  it('passes on the server’s code, so the app can say to update or that it’s set to end', async () => {
    expect(await api(() => refused(409, { message: 'Update CrankHog to set this up.', code: 'update' })).billing.checkout('standard', 'month')).toEqual({ url: null, error: 'Update CrankHog to set this up.', code: 'update' })
  })
})
