import { beforeEach, describe, expect, it, vi } from 'vitest'

// supabase-js stands in here: what signInWithPassword hands it, and how a refusal reads
const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth }) }))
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
