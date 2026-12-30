import { beforeEach, describe, expect, it, vi } from 'vitest'

// The Mac's ai.* and billing.* handlers: AI set up for you goes through the rider's account, and the plan is asked of
// it only when it matters, so a rider on their own provider never waits on CrankHog's server.

const electron = vi.hoisted(() => ({ handlers: new Map<string, (event: unknown, req: unknown) => unknown>() }))

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  shell: { trashItem: vi.fn() },
  ipcMain: { handle: (channel: string, fn: (event: unknown, req: unknown) => unknown) => electron.handlers.set(channel, fn) },
  net: {},
  protocol: {},
  safeStorage: {},
}))

const { registerAiHandlers } = await import('./ai-handlers')
const { AiService } = await import('../ai/service')

const call = (channel: string, req: unknown = {}) => electron.handlers.get(channel)!({ senderFrame: { url: 'app://freegaz/index.html' } }, req) as Promise<Record<string, unknown>>

const plan = { active: true, status: 'active', plan: 'standard', cycle: 'month', extra: 0, periodEnd: '2027-01-16T00:00:00Z', endsAt: null, used: 0.2, small: false, paused: false }

function setUp(config: object, opts: { signedIn?: boolean; status?: () => Promise<unknown> } = {}) {
  const store = new Map<string, unknown>([['ai.config', config]])
  const secrets = {
    getJson: (k: string) => store.get(k) ?? null,
    setJson: (k: string, v: unknown) => void store.set(k, v),
    get: (k: string) => (store.get(k) as string | undefined) ?? null,
    set: (k: string, v: string) => void store.set(k, v),
    delete: (k: string) => void store.delete(k),
  }
  const status = vi.fn(opts.status ?? (async () => ({ hosted: plan })))
  const checkout = vi.fn(async () => ({ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' }))
  const portal = vi.fn(async () => ({ url: 'https://customer-portal.paddle.com/cpl_01' }))
  const extra = vi.fn(async () => ({ url: 'https://crankhog.app/checkout/?_ptxn=txn_09' }))
  const prices = vi.fn(async () => ({ plans: [{ plan: 'standard', month: 299, year: 3399, extra: 299 }] }))
  const cloud = { get: () => ({ signedIn: opts.signedIn ?? true, email: 'ray@example.test' }), api: { ai: { status }, billing: { checkout, portal, extra, prices } } }
  let t = 0
  registerAiHandlers({ secrets: secrets as never, cloud: cloud as never, now: () => t })
  return { status, checkout, portal, extra, prices, store, tick: (ms: number) => (t += ms) }
}

beforeEach(() => electron.handlers.clear())

describe('AI set up for you on the Mac', () => {
  it('reads the plan from the account for a rider on CrankHog’s AI, once a minute at most', async () => {
    const { status, tick } = setUp({ provider: 'crankhog', models: {} })
    expect(await call('ai.status')).toMatchObject({ provider: 'crankhog', configured: true, model: null, hosted: plan })
    await call('ai.status')
    expect(status).toHaveBeenCalledTimes(1)
    tick(61_000)
    await call('ai.status')
    expect(status).toHaveBeenCalledTimes(2)
    await call('ai.status', { fresh: true })
    expect(status).toHaveBeenCalledTimes(3)
  })

  it('never asks the account for a rider on their own provider, unless Settings asks afresh', async () => {
    const { status } = setUp({ provider: 'anthropic', models: {} })
    const s = await call('ai.status')
    expect(s.hosted).toBeUndefined()
    expect(status).not.toHaveBeenCalled()
    await call('ai.status', { fresh: true })
    expect(status).toHaveBeenCalledTimes(1)
  })

  it('keeps an account that couldn’t answer for a minute, so each read doesn’t wait on it again', async () => {
    const { status } = setUp({ provider: 'crankhog', models: {} }, { status: async () => Promise.reject(new Error('offline')) })
    expect((await call('ai.status')).configured).toBe(false)
    await call('ai.status')
    expect(status).toHaveBeenCalledTimes(1)
  })

  it('isn’t ready without a plan, or signed out', async () => {
    const none = setUp({ provider: 'crankhog', models: {} }, { status: async () => ({ hosted: { ...plan, active: false } }) })
    expect((await call('ai.status')).configured).toBe(false)
    expect(none.status).toHaveBeenCalled()
    electron.handlers.clear()
    const out = setUp({ provider: 'crankhog', models: {} }, { signedIn: false })
    expect((await call('ai.status')).configured).toBe(false)
    expect(out.status).not.toHaveBeenCalled()
  })

  it('hands the renderer the plans and Paddle’s pages through the account, and needs the rider signed in', async () => {
    const { checkout, portal, extra } = setUp({ provider: null, models: {} })
    expect(await call('billing.prices')).toEqual({ plans: [{ plan: 'standard', month: 299, year: 3399, extra: 299 }] })
    expect(await call('billing.checkout', { plan: 'plus', cycle: 'year' })).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' })
    expect(await call('billing.extra')).toEqual({ url: 'https://crankhog.app/checkout/?_ptxn=txn_09' })
    expect(await call('billing.portal')).toEqual({ url: 'https://customer-portal.paddle.com/cpl_01' })
    expect(checkout).toHaveBeenCalledWith('plus', 'year')
    expect(extra).toHaveBeenCalledTimes(1)
    expect(portal).toHaveBeenCalledTimes(1)
    // a plan or cycle it doesn't know never reaches the account
    await expect(call('billing.checkout', { plan: 'gold', cycle: 'month' })).rejects.toThrow()
    electron.handlers.clear()
    setUp({ provider: null, models: {} }, { signedIn: false })
    expect((await call('billing.checkout', { plan: 'standard', cycle: 'month' })).url).toBeNull()
    expect((await call('billing.prices')).plans).toEqual([])
  })
})

describe('a coach reply whose window reloaded', () => {
  it('goes to the window that came back, or is kept for it', async () => {
    let answer!: (r: unknown) => void
    const stream = vi.spyOn(AiService.prototype, 'stream').mockImplementation(() => new Promise((r) => (answer = r as never)))
    setUp({ provider: 'anthropic', models: {} })
    const page = () => ({ isDestroyed: () => false, send: vi.fn() })
    const from = (sender: object, channel: string, req: unknown) => electron.handlers.get(channel)!({ sender, senderFrame: { url: 'app://freegaz/index.html' } }, req)
    const [first, second, third] = [page(), page(), page()]
    await from(first, 'ai.stream.start', { streamId: 'stream-1', purpose: 'chat', messages: [{ role: 'user', content: 'x' }] })
    await from(second, 'ai.stream.resume', { streamId: 'stream-1' })
    answer({ text: 'Done', model: 'm' })
    await vi.waitFor(() => expect(second.send).toHaveBeenCalledWith('ai.stream.end', expect.objectContaining({ text: 'Done' })))
    expect(first.send).not.toHaveBeenCalled()
    await from(third, 'ai.stream.resume', { streamId: 'stream-1' })
    expect(third.send).toHaveBeenCalledWith('ai.stream.end', expect.objectContaining({ text: 'Done' }))
    await from(third, 'ai.stream.resume', { streamId: 'stream-2' })
    expect(third.send).toHaveBeenLastCalledWith('ai.stream.end', expect.objectContaining({ code: 'lost' }))
    stream.mockRestore()
  })
})
