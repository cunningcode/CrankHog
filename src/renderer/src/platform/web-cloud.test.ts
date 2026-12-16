import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Api from '@cloud/api'

// the account's client stands in: the page's channels are what's under test
const api = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  account: vi.fn(async () => null),
  onAccountChange: vi.fn(() => () => undefined),
  billing: { prices: vi.fn(), checkout: vi.fn(), extra: vi.fn(), portal: vi.fn() },
}))
vi.mock('@cloud/api', async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  CloudApi: vi.fn(function CloudApi() {
    return api
  }),
}))
// the WebView has Web Locks, so the Strava queue's first pass waits for its lock; jsdom has none, and without this the
// pass would run while the handlers are still being made. Here the lock is never free: the queue isn't under test.
Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: () => Promise.resolve(undefined) } })
const { CloudError, PASSWORD_REFUSED } = await import('@cloud/api')
const { webCloudHandlers } = await import('./web-cloud')

describe('signing in with a password in the web and iPhone apps', () => {
  const fire = vi.fn()
  const handlers = () => webCloudHandlers({ fire, deviceId: () => 'this-phone', isNative: true, config: { url: 'http://127.0.0.1:54321', key: 'anon' } })
  beforeEach(() => {
    localStorage.clear()
    fire.mockClear()
    api.signInWithPassword.mockReset()
  })

  it('signs in through the page’s own client and says so to the app', async () => {
    api.signInWithPassword.mockResolvedValue({ userId: 'u1', email: 'review@crankhog.app' })
    const h = handlers()
    expect(await h['cloud.signInWithPassword']({ email: 'review@crankhog.app', password: 'correct horse' })).toEqual({ ok: true })
    expect(api.signInWithPassword).toHaveBeenCalledWith('review@crankhog.app', 'correct horse')
    expect(await h['cloud.status']({})).toMatchObject({ signedIn: true, email: 'review@crankhog.app' })
    expect(fire).toHaveBeenCalledWith('cloud.status', expect.objectContaining({ signedIn: true }))
  })

  it('passes a refusal on as the same plain words, and stays signed out', async () => {
    api.signInWithPassword.mockRejectedValue(new CloudError(PASSWORD_REFUSED, 'code'))
    const h = handlers()
    expect(await h['cloud.signInWithPassword']({ email: 'someone@example.com', password: 'guess' })).toEqual({ ok: false, error: PASSWORD_REFUSED, code: 'code' })
    expect(await h['cloud.status']({})).toMatchObject({ signedIn: false, email: null })
  })
})

describe('paying for AI set up for you in the web and iPhone apps', () => {
  const fire = vi.fn()
  const handlers = (isNative: boolean) => webCloudHandlers({ fire, deviceId: () => 'this-device', isNative, config: { url: 'http://127.0.0.1:54321', key: 'anon' } })
  const signedIn = async (h: ReturnType<typeof handlers>) => {
    api.signInWithPassword.mockResolvedValue({ userId: 'u1', email: 'rider@example.test' })
    await h['cloud.signInWithPassword']({ email: 'rider@example.test', password: 'correct horse' })
  }
  beforeEach(() => {
    localStorage.clear()
    for (const f of Object.values(api.billing)) f.mockReset()
    api.billing.prices.mockResolvedValue({ plans: [{ plan: 'standard', month: 299, year: 3399, extra: 299 }] })
    api.billing.checkout.mockResolvedValue({ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' })
    api.billing.extra.mockResolvedValue({ url: 'https://crankhog.app/checkout/?_ptxn=txn_09' })
  })

  it('never asks the account for prices or a checkout from the iPhone app, which sells nothing', async () => {
    const h = handlers(true)
    await signedIn(h)
    expect(await h['billing.prices']({})).toEqual({ plans: [], error: 'That isn’t available in this app.' })
    expect((await h['billing.checkout']({ plan: 'standard', cycle: 'month' })).url).toBeNull()
    expect((await h['billing.extra']({})).url).toBeNull()
    expect((await h['billing.portal']({})).url).toBeNull()
    for (const f of Object.values(api.billing)) expect(f).not.toHaveBeenCalled()
  })

  it('asks the account on the web once signed in, and says to sign in before', async () => {
    const h = handlers(false)
    expect(await h['billing.prices']({})).toEqual({ plans: [], error: 'Sign in to CrankHog first.' })
    expect((await h['billing.extra']({})).url).toBeNull()
    await signedIn(h)
    expect((await h['billing.prices']({})).plans).toHaveLength(1)
    expect(await h['billing.checkout']({ plan: 'plus', cycle: 'year' })).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' })
    expect(api.billing.checkout).toHaveBeenCalledWith('plus', 'year')
    expect(await h['billing.extra']({})).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_09' })
  })
})
