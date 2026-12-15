import { describe, expect, it, vi } from 'vitest'
import { ScreenWake, appleMobileBrowser, openExternal, saveBlob } from './web-io'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const nav = (extra: Record<string, unknown> = {}, ua = IPHONE, touch = 5) => ({ userAgent: ua, maxTouchPoints: touch, ...extra }) as unknown as Navigator

function fakeDoc() {
  const a = { href: '', download: '', rel: '', click: vi.fn() }
  return { a, doc: { createElement: vi.fn(() => a) } as unknown as Document }
}
const urls = { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }

describe('appleMobileBrowser', () => {
  it('is an iPhone browser, not the App Store app or a Mac', () => {
    expect(appleMobileBrowser(nav())).toBe(true)
    expect(appleMobileBrowser(nav(), true)).toBe(false)
    expect(appleMobileBrowser(nav({}, MAC, 0))).toBe(false)
  })
})

describe('saveBlob', () => {
  it('downloads where it isn’t asked to share', async () => {
    const { a, doc } = fakeDoc()
    expect(await saveBlob('ride.fit', new Blob([new Uint8Array([1])]), { nav: nav(), doc, urls })).toBe('downloaded')
    expect(a.download).toBe('ride.fit')
    expect(a.click).toHaveBeenCalled()
  })

  it('opens the share sheet where the browser can share files', async () => {
    const { a, doc } = fakeDoc()
    const share = vi.fn(async () => undefined)
    const out = await saveBlob('ride.fit', new Blob([new Uint8Array([1])]), { share: true, nav: nav({ share, canShare: () => true }), doc, urls })
    expect(out).toBe('shared')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'ride.fit' }))
    expect(a.click).not.toHaveBeenCalled()
  })

  it('does nothing more when the rider closes the sheet', async () => {
    const { a, doc } = fakeDoc()
    const share = vi.fn(async () => Promise.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })))
    expect(await saveBlob('ride.fit', new Blob([]), { share: true, nav: nav({ share, canShare: () => true }), doc, urls })).toBe('cancelled')
    expect(a.click).not.toHaveBeenCalled()
  })

  it('downloads when sharing fails or can’t take files', async () => {
    const failing = fakeDoc()
    const share = vi.fn(async () => Promise.reject(Object.assign(new Error('no tap'), { name: 'NotAllowedError' })))
    expect(await saveBlob('a.zip', new Blob([]), { share: true, nav: nav({ share, canShare: () => true }), doc: failing.doc, urls })).toBe('downloaded')
    expect(failing.a.click).toHaveBeenCalled()

    const noFiles = fakeDoc()
    expect(await saveBlob('a.zip', new Blob([]), { share: true, nav: nav({ share, canShare: () => false }), doc: noFiles.doc, urls })).toBe('downloaded')
    expect(noFiles.a.click).toHaveBeenCalled()
  })
})

describe('openExternal', () => {
  it('opens a tab, without handing it this page', () => {
    const tab = { opener: {} }
    const win = { open: vi.fn(() => tab), location: { href: 'app' } }
    expect(openExternal('https://www.strava.com/oauth/authorize', { win: win as unknown as Window })).toBe('tab')
    expect(win.open).toHaveBeenCalledWith('https://www.strava.com/oauth/authorize', '_blank')
    expect(tab.opener).toBeNull()
    expect(win.location.href).toBe('app')
  })

  it('goes there in this tab when the browser won’t open one', () => {
    const win = { open: vi.fn(() => null), location: { href: 'app' } }
    expect(openExternal('https://www.strava.com/oauth/authorize', { win: win as unknown as Window })).toBe('here')
    expect(win.location.href).toBe('https://www.strava.com/oauth/authorize')
  })

  it('never leaves the page mid-ride: no tab means nothing opens', () => {
    const blocked = { open: vi.fn(() => null), location: { href: 'app' } }
    expect(openExternal('https://connect.garmin.com/modern/import-data', { stay: true, win: blocked as unknown as Window })).toBe('blocked')
    expect(blocked.location.href).toBe('app')
    // a tab still opens
    const tab = { opener: {} }
    const opens = { open: vi.fn(() => tab), location: { href: 'app' } }
    expect(openExternal('https://connect.garmin.com/modern/import-data', { stay: true, win: opens as unknown as Window })).toBe('tab')
  })
})

describe('ScreenWake', () => {
  function setup(supported = true) {
    let onVisible: (() => void) | null = null
    const doc = {
      visibilityState: 'visible' as DocumentVisibilityState,
      addEventListener: vi.fn((_t: string, l: () => void) => {
        onVisible = l
      }),
    }
    const sentinels: { release: ReturnType<typeof vi.fn>; addEventListener: (t: string, l: () => void) => void; drop: () => void }[] = []
    const request = vi.fn(async () => {
      let onRelease: () => void = () => undefined
      const s = {
        release: vi.fn(async () => undefined),
        addEventListener: (_t: string, l: () => void) => {
          onRelease = l
        },
        drop: () => onRelease(),
      }
      sentinels.push(s)
      return s
    })
    const wake = new ScreenWake(nav(supported ? { wakeLock: { request } } : {}), doc as unknown as Document)
    return { wake, request, sentinels, doc, visible: () => onVisible?.() }
  }

  it('says so where the browser can’t keep the screen on', async () => {
    const { wake } = setup(false)
    expect(wake.supported).toBe(false)
    expect(await wake.set(true)).toBe(false)
    expect(await wake.set(false)).toBe(true)
  })

  it('asks again when the page comes back after iOS let go of it', async () => {
    const { wake, request, sentinels, visible } = setup()
    expect(await wake.set(true)).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    // hidden: the browser releases it; visible again: asked for again
    sentinels[0]!.drop()
    visible()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  })

  it('asks once when called again while a request is in flight', async () => {
    const { wake, request } = setup()
    const [a, b] = await Promise.all([wake.set(true), wake.set(true)])
    expect([a, b]).toEqual([true, true])
    expect(request).toHaveBeenCalledTimes(1)
    // and once it's held, not again
    expect(await wake.set(true)).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('lets go when the ride ends, and doesn’t ask again after', async () => {
    const { wake, request, sentinels, visible } = setup()
    await wake.set(true)
    await wake.set(false)
    expect(sentinels[0]!.release).toHaveBeenCalled()
    visible()
    await Promise.resolve()
    expect(request).toHaveBeenCalledTimes(1)
  })
})
