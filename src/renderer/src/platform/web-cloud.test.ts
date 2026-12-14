import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Api from '@cloud/api'

// the account's client stands in: the page's channels are what's under test
const api = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  account: vi.fn(async () => null),
  onAccountChange: vi.fn(() => () => undefined),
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
