import { describe, expect, it } from 'vitest'
import { requireCloudConfig, resolveCloudConfig } from '../../scripts/cloud-config.mjs'

const none = () => null

describe('the release build’s cloud project', () => {
  it('comes from the environment first, then the keychain', () => {
    expect(resolveCloudConfig({ CRANKHOG_SUPABASE_URL: 'https://abcd.supabase.co/', CRANKHOG_SUPABASE_KEY: 'sb_publishable_x' }, none)).toEqual({ ok: true, source: 'environment', config: { url: 'https://abcd.supabase.co', key: 'sb_publishable_x' } })
    const kc = (a: string) => ({ url: 'https://abcd.supabase.co', key: 'sb_publishable_y' })[a] ?? null
    expect(resolveCloudConfig({}, kc)).toEqual(expect.objectContaining({ ok: true, source: 'keychain' }))
  })

  it('takes the REST endpoint the dashboard also offers, and a trailing newline from the keychain', () => {
    const kc = (a: string) => ({ url: 'https://abcd.supabase.co/rest/v1/\n', key: 'sb_publishable_y\n' })[a] ?? null
    expect(resolveCloudConfig({}, kc)).toEqual(expect.objectContaining({ ok: true, config: { url: 'https://abcd.supabase.co', key: 'sb_publishable_y' } }))
  })

  it('is simply missing when neither has one, so the release builds without sync', () => {
    expect(resolveCloudConfig({}, none)).toEqual(expect.objectContaining({ ok: false, missing: true }))
  })

  it('refuses half a project or a URL that isn’t a Supabase project', () => {
    expect(resolveCloudConfig({}, (a: string) => (a === 'url' ? 'https://abcd.supabase.co' : null))).toEqual(expect.objectContaining({ ok: false, missing: false }))
    expect(resolveCloudConfig({ CRANKHOG_SUPABASE_URL: 'https://evil.example.com', CRANKHOG_SUPABASE_KEY: 'k' }, none)).toEqual(expect.objectContaining({ ok: false, missing: false }))
  })
})

describe('the iPhone release’s cloud project, which it can’t do without', () => {
  it('takes the project from the environment or the keychain', () => {
    const kc = (a: string) => ({ url: 'https://abcd.supabase.co', key: 'sb_publishable_y' })[a] ?? null
    expect(requireCloudConfig({}, kc)).toEqual({ ok: true, source: 'keychain', config: { url: 'https://abcd.supabase.co', key: 'sb_publishable_y' } })
  })

  it('refuses loudly with neither, saying where the project goes', () => {
    expect(() => requireCloudConfig({}, none)).toThrow(/won't build without the cloud project.*CRANKHOG_SUPABASE_URL.*crankhog-supabase/)
  })

  it('never says the key, whatever is wrong', () => {
    const key = 'sb_publishable_secretish'
    for (const [env, kc] of [
      [{}, (a: string) => (a === 'key' ? key : null)],
      [{ CRANKHOG_SUPABASE_URL: 'https://evil.example.com', CRANKHOG_SUPABASE_KEY: key }, none],
    ] as const) {
      let message = ''
      try {
        requireCloudConfig(env, kc)
      } catch (e) {
        message = (e as Error).message
      }
      expect(message).toMatch(/won't build/)
      expect(message).not.toContain(key)
    }
  })
})
