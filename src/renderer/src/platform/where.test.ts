import { afterEach, describe, expect, it, vi } from 'vitest'

const on = async (userAgent: string) => {
  vi.resetModules()
  vi.stubGlobal('navigator', { userAgent })
  return import('./where')
}

afterEach(() => vi.unstubAllGlobals())

describe('where the desktop app runs', () => {
  it('says PC and Windows on Windows', async () => {
    const w = await on('Mozilla/5.0 (Windows NT 10.0; Win64; x64) CrankHog/2.6.2 Chrome/150.0.0.0 Electron/44.4.5 Safari/537.36')
    expect([w.THIS_DEVICE, w.SYSTEM, w.KEYCHAIN]).toEqual(['this PC', 'Windows', 'Windows account'])
    expect(w.SECRET_HINT).not.toMatch(/Keychain/)
  })
  it('says Mac and macOS on a Mac, word for word as before', async () => {
    const w = await on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) CrankHog/2.6.2 Chrome/150.0.0.0 Electron/44.4.5 Safari/537.36')
    expect([w.THIS_DEVICE, w.SYSTEM, w.KEYCHAIN]).toEqual(['this Mac', 'macOS', 'macOS Keychain'])
    expect(w.SECRET_HINT).toBe('Stored encrypted in your Keychain; never shown again.')
  })
})
