import { describe, expect, it, vi } from 'vitest'
import { BACK_OFF_MS, UsageTracker } from './tracker'

const setup = (opts: { enabled?: boolean; counted?: boolean | null; fail?: string | null; reply?: number } = {}) => {
  let enabled = opts.enabled ?? true
  let counted: boolean | null = opts.counted === undefined ? true : opts.counted
  let fail = opts.fail ?? null
  let reply = opts.reply ?? null
  let now = 1_000
  const sent: { name: string; props: Record<string, unknown> }[][] = []
  const send = vi.fn(async (events: { name: string; props: Record<string, unknown> }[]) => {
    if (fail) throw new Error(fail)
    sent.push(events.map((e) => ({ name: e.name, props: e.props })))
    return reply ?? events.length
  })
  const ask = vi.fn(async () => undefined)
  const off = vi.fn(() => {
    counted = false
  })
  const t = new UsageTracker({ enabled: () => enabled, counted: () => counted, ask, send, off, now: () => now })
  return {
    t,
    send,
    sent,
    ask,
    off,
    setEnabled: (v: boolean) => (enabled = v),
    setCounted: (v: boolean | null) => (counted = v),
    setFail: (v: string | null) => (fail = v),
    setReply: (v: number | null) => (reply = v),
    tick: (ms: number) => (now += ms),
  }
}

describe('UsageTracker', () => {
  it('sends what waits in batches of 50, cleaned', async () => {
    const { t, sent } = setup()
    t.track('shop.look', { item: 'hat-crown', price: 900 })
    for (let i = 0; i < 60; i++) t.track('ride.end', { min: i })
    await t.flush()
    expect(sent.map((b) => b.length)).toEqual([50, 11])
    expect(sent[0]![0]).toEqual({ name: 'shop.look', props: { item: 'hat-crown' } })
    expect(t.waiting).toBe(0)
  })

  it('keeps nothing while it can’t, and drops what waited when that changes', async () => {
    const s = setup({ enabled: false })
    s.t.track('app.open')
    expect(s.t.waiting).toBe(0)
    s.setEnabled(true)
    s.t.track('app.open')
    s.setEnabled(false)
    await s.t.flush()
    expect(s.send).not.toHaveBeenCalled()
    expect(s.t.waiting).toBe(0)
  })

  it('holds events until the database has said the rider counts, asking again meanwhile', async () => {
    const s = setup({ counted: null })
    s.t.track('app.open')
    await s.t.flush()
    expect(s.ask).toHaveBeenCalledOnce()
    expect(s.send).not.toHaveBeenCalled()
    expect(s.t.waiting).toBe(1)
    s.setCounted(true)
    await s.t.flush()
    expect(s.sent).toHaveLength(1)
  })

  it('stops when the database says the rider doesn’t count', async () => {
    const s = setup({ reply: -1 })
    s.t.track('app.open')
    s.t.track('app.open')
    await s.t.flush()
    expect(s.off).toHaveBeenCalledOnce()
    expect(s.t.waiting).toBe(0)
    s.t.track('screen', { screen: '/' })
    await s.t.flush()
    expect(s.send).toHaveBeenCalledOnce()
  })

  it('keeps events through a hiccup, and drops a batch refused for good', async () => {
    const s = setup({ fail: "Couldn't reach the cloud. Check the connection." })
    s.t.track('app.open')
    await s.t.flush()
    expect(s.t.waiting).toBe(1)
    s.setFail('Invalid input: events.0.props')
    await s.t.flush()
    expect(s.t.waiting).toBe(0)
    s.setFail(null)
    s.t.track('app.open')
    await s.t.flush()
    expect(s.sent).toHaveLength(1)
  })

  it('backs off a database without usage stats, and forgets on signing out', async () => {
    const s = setup({ fail: 'PGRST202: Could not find the function public.usage_track' })
    s.t.track('app.open')
    await s.t.flush()
    expect(s.t.waiting).toBe(0)
    s.setFail(null)
    s.t.track('app.open')
    await s.t.flush()
    expect(s.sent).toHaveLength(0)
    s.tick(BACK_OFF_MS)
    await s.t.flush()
    expect(s.sent).toHaveLength(1)

    s.setFail('Signed out of the cloud. Sign in again in Settings → Account.')
    s.t.track('app.open')
    await s.t.flush()
    expect(s.t.waiting).toBe(0)
  })
})
