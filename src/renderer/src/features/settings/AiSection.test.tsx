import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
const plan = (over: Record<string, unknown> = {}) => ({ active: true, status: 'active', plan: 'standard', cycle: 'month', extra: 0, periodEnd: '2027-01-16T00:00:00Z', endsAt: null, used: 0.62, small: false, paused: false, ...over })
const PRICES = {
  plans: [
    { plan: 'standard', month: 299, year: 3399, extra: 299 },
    { plan: 'plus', month: 499, year: 5599, extra: 499 },
    { plan: 'max', month: 999, year: 10799, extra: 999 },
  ],
}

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
    if (channel === 'billing.prices') return PRICES
    if (channel === 'billing.checkout') return { url: 'https://crankhog.app/checkout/?_ptxn=txn_01' }
    if (channel === 'billing.extra') return { url: 'https://crankhog.app/checkout/?_ptxn=txn_09' }
    if (channel === 'billing.portal') return { url: 'https://customer-portal.paddle.com/cpl_01' }
    if (channel === 'files.openUrl') return { ok: opens }
    return { ok: true }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => cleanup())

/** Paddle's page has opened and the card has heard: it starts listening for the rider's return a moment after, which a busy machine can put behind the next line. */
const listening = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

describe('Settings → AI: AI set up for you', () => {
  it('offers its plans with Paddle’s prices where the server does, opens the checkout, and points AI at it only once it’s paid', async () => {
    status = { ...off, hosted: plan({ active: false, status: null, used: 0, plan: null, cycle: null }) }
    render(<AiSection />)
    const button = await screen.findByTestId('ai-hosted-set-up')
    expect(screen.getByTestId('ai-hosted-plan-standard').textContent).toMatch(/Standard\$2\.99 a month/)
    expect(screen.getByTestId('ai-hosted-plan-max').textContent).toMatch(/\$9\.99 a month/)
    expect(document.body.textContent).toMatch(/What you pay goes on the AI, less the payment fee/)
    expect(document.body.textContent).toMatch(/CrankHog itself stays free/)
    fireEvent.click(button)
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://crankhog.app/checkout/?_ptxn=txn_01' }]))
    await listening()
    expect(calls('billing.checkout')).toEqual([{ plan: 'standard', cycle: 'month' }])
    // only looked: nothing changed
    expect(calls('ai.configure')).toEqual([])
    // back from Paddle, paid: the account says so, and AI points at it
    status = { ...off, hosted: plan() }
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(calls('ai.configure')).toEqual([{ provider: 'crankhog' }]))
    expect(calls('ai.status').some((r) => r.fresh === true)).toBe(true)
  })

  it('checks out the plan and cycle picked, saying what a year saves', async () => {
    status = { ...off, hosted: plan({ active: false, status: null, used: 0, plan: null, cycle: null }) }
    render(<AiSection />)
    fireEvent.click(await screen.findByTestId('ai-hosted-cycle-year'))
    expect(screen.getByTestId('ai-hosted-plan-plus').textContent).toMatch(/\$55\.99 a yearSaves 6%/)
    expect(screen.getByTestId('ai-hosted-plan-max').textContent).toMatch(/\$107\.99 a yearSaves 10%/)
    fireEvent.click(screen.getByTestId('ai-hosted-plan-plus'))
    fireEvent.click(screen.getByTestId('ai-hosted-set-up'))
    await waitFor(() => expect(calls('billing.checkout')).toEqual([{ plan: 'plus', cycle: 'year' }]))
  })

  it('says why when the plans can’t be read, with nothing to press', async () => {
    status = { ...off, hosted: plan({ active: false, status: null, used: 0 }) }
    invoke.mockImplementation(async (channel: string) => (channel === 'ai.status' ? status : channel === 'billing.prices' ? { plans: [], error: 'Paddle didn’t answer. Try again in a minute.' } : { ok: true }))
    render(<AiSection />)
    expect(await screen.findByText('Paddle didn’t answer. Try again in a minute.')).toBeTruthy()
    expect(screen.queryByTestId('ai-hosted-set-up')).toBeNull()
  })

  it('shows the plan, and sells an extra month of it, whose AI keeps until it’s used', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', used: 1, extra: 0.5 }) }
    render(<AiSection />)
    await waitFor(() => expect(screen.getByTestId('ai-hosted-plan').textContent).toBe('Plus · $4.99 a month'))
    expect(screen.getByTestId('ai-hosted-use-line').textContent).toBe('This month’s AI is used up, so it’s on your extra AI now.')
    expect(screen.getByTestId('ai-hosted-extra-line').textContent).toBe('Extra AI saved for later: about half a month. It keeps until you use it, while you have a plan.')
    const buy = await screen.findByTestId('ai-hosted-extra')
    expect(buy.textContent).toBe('Buy an extra month · $4.99')
    fireEvent.click(buy)
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://crankhog.app/checkout/?_ptxn=txn_09' }]))
    await listening()
    expect(calls('billing.extra')).toHaveLength(1)
    // nothing moves the rider's AI: they're on it already
    expect(calls('ai.configure')).toEqual([])
  })

  it('says when a cancellation ends it, and sells no extra month that would go unused', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'max', cycle: 'year', extra: 1, endsAt: '2027-03-02T00:00:00Z' }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-ends')).textContent).toBe('It ends on March 2. Extra AI is used only while you have a plan.')
    expect(screen.getByTestId('ai-hosted-extra-line').textContent).toMatch(/about a month\./)
    await waitFor(() => expect(screen.getByTestId('ai-hosted-plan').textContent).toBe('Max · $107.99 a year'))
    expect(screen.queryByTestId('ai-hosted-extra')).toBeNull()
  })

  describe('watching for what was done on Paddle’s page', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
    afterEach(() => vi.useRealTimers())
    const reads = () => calls('ai.status').length
    const back = () => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    }
    async function openExtra() {
      status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', used: 1 }) }
      const view = render(<AiSection />)
      fireEvent.click(await screen.findByTestId('ai-hosted-extra'))
      await waitFor(() => expect(calls('files.openUrl')).toHaveLength(1))
      await listening()
      return view
    }

    it('looks on each return, and again 4 s and 12 s later, until the extra month shows', async () => {
      await openExtra()
      // focus and the page turning visible: one return, one look, and the note goes
      const before = reads()
      back()
      await waitFor(() => expect(screen.queryByText(/Finish in the page that opened/)).toBeNull())
      expect(reads()).toBe(before + 1)
      await vi.advanceTimersByTimeAsync(4_000)
      expect(reads()).toBe(before + 2)
      await vi.advanceTimersByTimeAsync(8_000)
      expect(reads()).toBe(before + 3)
      // Paddle's word arrives; the next return finds it, and the watch ends
      status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', used: 1, extra: 1 }) }
      back()
      expect((await screen.findByTestId('ai-hosted-extra-line')).textContent).toMatch(/about a month/)
      const after = reads()
      await vi.advanceTimersByTimeAsync(2_000)
      back()
      await vi.advanceTimersByTimeAsync(13_000)
      expect(reads()).toBe(after)
    })

    it('stops watching after three returns with nothing to show', async () => {
      await openExtra()
      for (let i = 0; i < 3; i++) {
        back()
        await vi.advanceTimersByTimeAsync(13_000)
      }
      const stopped = reads()
      back()
      await vi.advanceTimersByTimeAsync(13_000)
      expect(reads()).toBe(stopped)
    })

    it('gives the last return its looks too: back from a long checkout, the extra month shows', async () => {
      await openExtra()
      // two and a half minutes on Paddle's page (card, 3-D Secure), then back: paid moments ago
      await vi.advanceTimersByTimeAsync(150_000)
      const before = reads()
      back()
      await vi.advanceTimersByTimeAsync(2_000)
      status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', used: 1, extra: 1 }) }
      // the 4 s look finds it
      await vi.advanceTimersByTimeAsync(2_500)
      expect(reads()).toBe(before + 2)
      expect((await screen.findByTestId('ai-hosted-extra-line')).textContent).toMatch(/about a month/)
    })

    it('stops after the last return’s looks, and no further returns look', async () => {
      await openExtra()
      for (let i = 0; i < 3; i++) {
        back()
        await vi.advanceTimersByTimeAsync(2_000)
      }
      // the third return's 4 s and 12 s looks still come
      const third = reads()
      await vi.advanceTimersByTimeAsync(12_000)
      expect(reads()).toBe(third + 2)
      back()
      await vi.advanceTimersByTimeAsync(13_000)
      expect(reads()).toBe(third + 2)
    })

    it('looks no more once Settings is closed', async () => {
      const view = await openExtra()
      back()
      await waitFor(() => expect(reads()).toBeGreaterThan(1))
      const at = reads()
      view.unmount()
      await vi.advanceTimersByTimeAsync(13_000)
      expect(reads()).toBe(at)
    })

    it('takes AI used meanwhile for nothing done under Manage', async () => {
      status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', extra: 1 }) }
      render(<AiSection />)
      fireEvent.click(await screen.findByTestId('ai-hosted-manage'))
      await waitFor(() => expect(calls('files.openUrl')).toHaveLength(1))
      await listening()
      // the bank went down (AI used on another device), nothing changed in Paddle: still watching
      status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', extra: 0.8 }) }
      back()
      await vi.advanceTimersByTimeAsync(2_000)
      const at = reads()
      // cancelled under Manage: it ends, and the watch with it
      status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', extra: 0.8, endsAt: '2027-01-16T00:00:00Z' }) }
      await vi.advanceTimersByTimeAsync(4_000)
      expect(reads()).toBe(at + 1)
      expect((await screen.findByTestId('ai-hosted-ends')).textContent).toMatch(/January 16/)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(reads()).toBe(at + 1)
    })
  })

  it('asks for the prices again when the rider comes back to the window after they couldn’t be read', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus' }) }
    let fails = true
    invoke.mockImplementation(async (channel: string) =>
      channel === 'ai.status' ? status : channel === 'billing.prices' ? (fails ? { plans: [], error: 'Paddle didn’t answer. Try again in a minute.' } : PRICES) : { ok: true },
    )
    render(<AiSection />)
    await screen.findByTestId('ai-hosted-prices-error')
    fails = false
    window.dispatchEvent(new Event('focus'))
    expect((await screen.findByTestId('ai-hosted-extra')).textContent).toBe('Buy an extra month · $4.99')
  })

  it('offers Try again on the plans when they can’t be read, and shows them once they can', async () => {
    status = { ...off, hosted: plan({ active: false, status: null, used: 0 }) }
    let fails = true
    invoke.mockImplementation(async (channel: string) =>
      channel === 'ai.status' ? status : channel === 'billing.prices' ? (fails ? { plans: [], error: 'Paddle didn’t answer. Try again in a minute.' } : PRICES) : { ok: true },
    )
    render(<AiSection />)
    const retry = await screen.findByTestId('ai-hosted-prices-retry')
    fails = false
    fireEvent.click(retry)
    expect(await screen.findByTestId('ai-hosted-plan-standard')).toBeTruthy()
  })

  it('shows an iPhone rider with a plan its end and extra AI, with nothing to buy or manage', async () => {
    native = true
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'max', cycle: 'year', extra: 1.5, endsAt: '2027-03-02T00:00:00Z' }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-ends')).textContent).toBe('It ends on March 2. Extra AI is used only while you have a plan.')
    expect(screen.getByTestId('ai-hosted-extra-line').textContent).toBe('Extra AI saved for later: about 1.5 months. It keeps until you use it.')
    expect(screen.getByTestId('ai-hosted-plan').textContent).toBe('Max')
    expect(document.body.textContent).not.toMatch(/\$\d|Buy|Manage|change plans/)
    expect(calls('billing.prices')).toEqual([])
  })

  it('says so with Try again when a subscriber’s prices can’t be read, and asks again', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus' }) }
    let fails = true
    invoke.mockImplementation(async (channel: string) =>
      channel === 'ai.status' ? status : channel === 'billing.prices' ? (fails ? { plans: [], error: 'Paddle didn’t answer. Try again in a minute.' } : PRICES) : { ok: true },
    )
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-prices-error')).textContent).toMatch(/Paddle didn’t answer/)
    expect(screen.queryByTestId('ai-hosted-extra')).toBeNull()
    fails = false
    fireEvent.click(screen.getByTestId('ai-hosted-prices-retry'))
    expect((await screen.findByTestId('ai-hosted-extra')).textContent).toBe('Buy an extra month · $4.99')
    expect(screen.queryByTestId('ai-hosted-prices-error')).toBeNull()
  })

  it('shows a yearly plan by its yearly price, and sells no extra month while a payment is due', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'max', cycle: 'year', status: 'past_due', small: true }) }
    render(<AiSection />)
    await waitFor(() => expect(screen.getByTestId('ai-hosted-plan').textContent).toBe('Max · $107.99 a year'))
    expect(screen.queryByTestId('ai-hosted-extra')).toBeNull()
  })

  it('never moves a rider onto it from Manage or cancel, even with a plan', async () => {
    status = { ...off, provider: 'anthropic', configured: true, model: 'claude-opus-5-5', keys: { anthropic: true, openai: false, grok: false }, hosted: plan() }
    render(<AiSection />)
    fireEvent.click(await screen.findByTestId('ai-hosted-manage'))
    await waitFor(() => expect(calls('files.openUrl')).toEqual([{ url: 'https://customer-portal.paddle.com/cpl_01' }]))
    await listening()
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
    await listening()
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
    await listening()
  })

  it('says when the month’s AI is nearly used and it’s on the smaller model', async () => {
    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ used: 0.9, small: true }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-use-line')).textContent).toBe('This month’s AI is nearly used up, so it’s on a smaller, quicker model until January 16.')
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
    expect(document.body.textContent).not.toMatch(/\$\d/)
    first.unmount()

    status = { ...off, provider: 'crankhog', configured: true, hosted: plan({ plan: 'plus', extra: 1, paused: true, used: 1 }) }
    render(<AiSection />)
    expect(await screen.findByTestId('ai-hosted-on')).toBeTruthy()
    expect(screen.getByTestId('ai-hosted-plan').textContent).toBe('Plus')
    expect(screen.queryByTestId('ai-hosted-manage')).toBeNull()
    expect(screen.queryByTestId('ai-hosted-extra')).toBeNull()
    expect(document.body.textContent).not.toMatch(/\$\d|change plans/)
    // the iPhone never even asks for the prices
    expect(calls('billing.prices')).toEqual([])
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
    expect(document.body.textContent).not.toMatch(/\$\d|No AI key/)
    expect(calls('billing.prices')).toEqual([])
  })

  it('tells an iPhone rider on CrankHog’s AI without a plan to pick a provider, with no price', async () => {
    native = true
    status = { ...off, provider: 'crankhog', hosted: plan({ active: false, status: 'canceled', used: 0 }) }
    render(<AiSection />)
    expect((await screen.findByTestId('ai-hosted-none')).textContent).toMatch(/Pick a provider/)
    expect(document.body.textContent).not.toMatch(/\$\d|Paddle/)
    expect(calls('billing.prices')).toEqual([])
  })
})
