import { beforeEach, describe, expect, it, vi } from 'vitest'

// supabase-js stands in here: what signInWithPassword hands it, and how a refusal reads
const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), getSession: vi.fn() }))
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth, ...db }) }))
const { CloudApi, CloudError, PASSWORD_REFUSED, projectUrl } = await import('./api')

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

describe('projectUrl', () => {
  it('takes the project URL however the dashboard gave it', () => {
    expect(projectUrl('https://abcd.supabase.co')).toBe('https://abcd.supabase.co')
    expect(projectUrl(' https://abcd.supabase.co/\n')).toBe('https://abcd.supabase.co')
    expect(projectUrl('https://abcd.supabase.co/rest/v1/')).toBe('https://abcd.supabase.co')
    expect(projectUrl('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321')
  })
})

describe('signing in with a password (App Review’s account)', () => {
  const api = () => new CloudApi({ url: 'http://127.0.0.1:54321', key: 'anon' }, memory())
  beforeEach(() => auth.signInWithPassword.mockReset())

  it('signs in with the email and password given, and says who', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { user: { id: 'u1', email: 'review@crankhog.app' }, session: {} }, error: null })
    expect(await api().signInWithPassword('review@crankhog.app', 'secret')).toEqual({ userId: 'u1', email: 'review@crankhog.app' })
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'review@crankhog.app', password: 'secret' })
  })

  it('says the same thing whatever the refusal, so it never tells whether an address has an account or a password', async () => {
    for (const error of [
      { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' },
      { status: 400, code: 'email_not_confirmed', message: 'Email not confirmed' },
      { status: 422, code: 'validation_failed', message: 'Anonymous sign-ins are disabled' },
      { status: 500, message: 'Database error querying schema' },
    ]) {
      auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error })
      const e = await api()
        .signInWithPassword('someone@example.com', 'guess')
        .catch((x: unknown) => x)
      expect(e).toBeInstanceOf(CloudError)
      expect(e).toMatchObject({ message: PASSWORD_REFUSED, kind: 'code' })
    }
  })

  it('still says when it couldn’t reach the cloud, or was asked too often', async () => {
    auth.signInWithPassword.mockRejectedValueOnce(new TypeError('Load failed'))
    await expect(api().signInWithPassword('a@b.co', 'x')).rejects.toMatchObject({ kind: 'offline' })
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: { status: 429, code: 'over_request_rate_limit', message: 'Too many' } })
    await expect(api().signInWithPassword('a@b.co', 'x')).rejects.toMatchObject({ kind: 'rate' })
  })
})

describe('syncing by the server’s clock', () => {
  const DAY = 24 * 3600_000
  const api = () => new CloudApi({ url: 'http://127.0.0.1:54321', key: 'anon' }, memory())
  const change = { scope: 'data', kind: 'db:kv', key: 'k', data: 1, blobPath: null, deleted: false, hash: 'h', changedAt: 0, deviceId: 'd', baseRev: 7 } as const
  let sent: Record<string, unknown>[]
  let rows: Record<string, unknown>[]
  /** `ahead`: how far this device's clock is ahead of the server's; null for a server from before the clock. */
  const server = (ahead: number | null) =>
    db.rpc.mockImplementation(async (fn: string) => (fn !== 'sync_clock' ? { data: 1, error: null } : ahead === null ? { data: null, error: { code: 'PGRST202', message: 'no function' } } : { data: Date.now() - ahead, error: null }))
  beforeEach(() => {
    sent = []
    rows = []
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'a@b.co' } } }, error: null })
    db.from.mockImplementation(() => {
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok) }
      for (const m of ['select', 'eq', 'gt', 'order', 'limit', 'in']) q[m] = () => q
      q.upsert = (r: Record<string, unknown>[]) => (sent.push(...r), q)
      return q
    })
  })

  it('gives a wrong clock’s changes the server’s time, and says what they were made on', async () => {
    server(DAY)
    const now = Date.now()
    await api().push([{ ...change, changedAt: now }])
    expect(Math.abs(Date.parse(sent[0]!.changed_at as string) - (now - DAY))).toBeLessThan(5000)
    expect(sent[0]!.base_rev).toBe(7)
  })

  it('leaves a right clock’s times as they are', async () => {
    server(900)
    const now = Date.now()
    await api().push([{ ...change, changedAt: now }])
    expect(sent[0]!.changed_at).toBe(new Date(now).toISOString())
  })

  it('reads records by its own clock, none later than when it got to the server', async () => {
    server(DAY)
    const t = Date.now() - 5 * DAY
    const row = { scope: 'data', kind: 'db:kv', key: 'k', data: 1, blob_path: null, deleted: false, hash: 'h', device_id: 'x', rev: 1, updated_at: new Date(t).toISOString() }
    rows = [
      { ...row, changed_at: new Date(t).toISOString() },
      { ...row, changed_at: new Date(t + 9 * DAY).toISOString() },
    ]
    for (const r of await api().pull('data', 0)) expect(Math.abs(r.changedAt - (t + DAY))).toBeLessThan(5000)
  })

  it('works as before with a server that hasn’t the clock', async () => {
    server(null)
    const now = Date.now()
    const a = api()
    await a.push([{ ...change, changedAt: now }])
    expect(sent[0]!.changed_at).toBe(new Date(now).toISOString())
    expect(sent[0]).not.toHaveProperty('base_rev')
    await a.putSecret('s', 'v', now, 'd', 7)
    expect(db.rpc.mock.lastCall).toEqual(['put_my_secret', { p_name: 's', p_value: 'v', p_changed_at: new Date(now).toISOString(), p_device_id: 'd' }])
  })
})
