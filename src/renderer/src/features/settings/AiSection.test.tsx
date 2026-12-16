import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { AiSection } from './AiSection'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))
let native = false
vi.mock('../../platform/native', () => ({ isNative: () => native }))

type Status = Record<string, unknown>
let status: Status
let opens = true
const invoke = vi.fn()
const calls = (channel: string) => invoke.mock.calls.filter(([c]) => c === channel).map(([, r]) => r as Record<string, unknown>)
const off = { provider: null, configured: false, model: null, keys: { anthropic: false, openai: false, grok: false }, breakerOpen: false }
const plan = (over: Record<string, unknown> = {}) => ({ active: true, status: 'active', periodEnd: '2027-01-16T00:00:00Z', used: 0.62, small: false, paused: false, ...over })

beforeEach(async () => {
  await db().delete()
  await db().open()
  native = false
  opens = true
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string, req: Record<string, unknown>) => {
    if (channel === 'ai.status') return status
    if (channel === 'ai.configure') {
      status = { ...status, ...(req.provider !== undefined ? { provider: req.provider } : {}) }
      return status
    }
    if (channel === 'ai.models') return { models: [] }
    if (channel === 'billing.checkout') return { url: 'https://crankhog.app/checkout/?_ptxn=txn_01' }
    if (channel === 'billing.portal') return { url: 'https://customer-portal.paddle.com/cpl_01' }
    if (channel === 'files.openUrl') return { ok: opens }
    return { ok: true }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => cleanup())

describe('Settings → AI: AI set up for you', () => {
  it('offers it with its price where the server does, opens Paddle’s checkout, and points AI at it only once it’s paid', async () => {
    status = { ...off, hosted: plan({ active: false, status: null, used: 0 }) }
    render(<AiSection />)
    const button = await screen.findByTestId('ai-hosted-set-up')
    expect(document.body.textContent).toMatch(/\$4\.99 a month, about what the AI costs/)
    fireEvent.click(button)
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' }]))
    expect(calls('billing.checkout')).toHaveLength(1)
    // only looked: nothing changed
    expect(calls('ai.configure')).toEqual([])
    // back from Paddle, paid: the account says so, and AI points at it
    status = { ...off, hosted: plan() }
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(calls('ai.configure')).toEqual([{ provider: 'crankhog' }]))
    expect(calls('ai.status').some((r) => r.fresh === true)).toBe(true)
  })

  it('never moves a rider onto it from Manage or cancel, even with a plan', async () => {
    status = { ...off, provider: 'anthropic', configured: true, model: 'claude-opus-5-5', keys: { anthropic: true, openai: false, grok: false }, hosted: plan() }
    render(<AiSection />)
    fireEvent.click(await screen.findByTestId('ai-hosted-manage'))
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://customer-portal.paddle.com/cpl_01' }]))
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(calls('ai.status').length).toBeGreaterThan(1))
    expect(calls('ai.configure')).toEqual([])
    // the plan is theirs to use again with a click
    expect(screen.getByTestId('ai-hosted-use')).toBeTruthy()
  })

  it('asks the account afresh when Settings opens, so a rider on their own key can still reach their plan', async () => {
    status = { ...off, provider: 'anthropic', configured: true, model: 'claude-opus-5-5', keys: { anthropic: true, openai: false, grok: false }, hosted: plan() }
    render(<AiSection />)
    expect(await screen.findByTestId('ai-hosted-manage')).toBeTruthy()
    expect(calls('ai.status')[0]).toEqual({ fresh: true })
  })

  it('changes nothing for a rider who closed the checkout without paying', async () => {
    status = { ...off, provider: 'anthropic', configured: false, keys: { anthropic: true, openai: false, grok: false }, hosted: plan({ active: false, status: null, used: 0 }) }
    render(<AiSection />)
    fireEvent.click(await screen.findByTestId('ai-hosted-set-up'))
    await waitFor(() => expect(calls('files.openUrl')).toHaveLength(1))
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(calls('ai.status').some((r) => r.fresh === true)).toBe(true))
    expect(calls('ai.configure')).toEqual([])
  })

  it('says so when the page couldn’t open', async () => {
    status = { ...off, hosted: plan({ active: false, status: null, used: 0 }) }
    opens = false
    render(<AiSection />)
    fireEvent.click(await screen.findByTestId('ai-hosted-set-up'))
    expect(await screen.findByText(/didn’t open/)).toBeTruthy()
  })

  it('isn’t offered to a rider whose own provider works', async () => {
    status = { ...off, provider: 'anthropic', configured: true, model: 'claude-opus-5-5', keys: { anthropic: true, openai: false, grok: false }, hosted: plan({ active: false, status: null, used: 0 }) }
    render(<AiSection />)
    await waitFor(() => expect(calls('ai.status').length).toBeGreaterThan(0))
    expect(screen.queryByTestId('ai-hosted-offer')).toBeNull()
  })

  it('says how much of the month’s AI is used once it’s on, with no model to choose', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan() }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-use-line')).textContent).toBe('62% of this month’s AI used.')
    expect(screen.queryByText('Model')).toBeNull()
    fireEvent.click(screen.getByTestId('ai-hosted-manage'))
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://customer-portal.paddle.com/cpl_01' }]))
  })

  it('says when the month’s allowance is used and it’s on the smaller model', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ used: 1, small: true }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-use-line')).textContent).toBe('This month’s AI is used up, so it’s on a smaller, quicker model until January 16.')
  })

  it('says it’s on the smaller model while a payment is retried, and when the month’s AI is back', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ status: 'past_due', small: true, used: 0.1 }) }
    const first = render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-use-line')).textContent).toBe('On a smaller, quicker model until the payment goes through.')
    first.unmount()
    status = { ...off, provider: 'crankhog', configured: false, hosted: plan({ used: 1.2, small: true, paused: true }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-use-line')).textContent).toBe('This month’s AI is used up. It’s back on January 16.')
  })

  it('is never offered on the iPhone, where there’s nothing to buy, but shows for a rider who has it, with nothing to manage', async () => {
    native = true
    status = { ...off, hosted: plan({ active: false, status: null, used: 0 }) }
    const first = render(<AiSection />)
    await waitFor(() => expect(calls('ai.status').length).toBeGreaterThan(0))
    expect(screen.queryByTestId('ai-hosted-offer')).toBeNull()
    expect(document.body.textContent).not.toMatch(/\$4\.99/)
    first.unmount()

    status = { ...off, provider: 'crankhog', configured: true, hosted: plan() }
    render(<AiSection />)
    expect(await screen.findByTestId('ai-hosted-on')).toBeTruthy()
    expect(screen.queryByTestId('ai-hosted-manage')).toBeNull()
    expect(document.body.textContent).not.toMatch(/\$4\.99/)
  })

  it('isn’t shown where the server doesn’t offer it', async () => {
    status = { ...off }
    render(<AiSection />)
    await waitFor(() => expect(calls('ai.status').length).toBeGreaterThan(0))
    expect(screen.queryByTestId('ai-hosted-offer')).toBeNull()
    expect(screen.queryByTestId('ai-hosted-on')).toBeNull()
  })

  it('shows nothing of it, and no price, to a signed-out rider on the Mac', async () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: false } })
    status = { ...off }
    render(<AiSection />)
    await waitFor(() => expect(calls('ai.status').length).toBeGreaterThan(0))
    expect(document.body.textContent).not.toMatch(/\$4\.99|No AI key/)
  })

  it('tells an iPhone rider on CrankHog’s AI without a plan to pick a provider, with no price', async () => {
    native = true
    status = { ...off, provider: 'crankhog', hosted: plan({ active: false, status: 'canceled', used: 0 }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-none')).textContent).toMatch(/Pick a provider/)
    expect(document.body.textContent).not.toMatch(/\$4\.99|Paddle/)
  })
})
