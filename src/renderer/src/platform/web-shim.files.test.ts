import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rideStore } from '../stores/ride'

const native = vi.hoisted(() => ({ on: false }))
vi.mock('./native', () => ({ isNative: () => native.on }))
const { createWebShim } = await import('./web-shim')

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

function asIphoneBrowser() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE)
  vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(5)
}

const toasts = () => rideStore.getState().toasts.map((t) => t.title)
const meta = JSON.stringify({ rideId: 'r1' })

let clicks: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  localStorage.clear()
  rideStore.setState({ toasts: [] })
  // a download is a link clicked: counted, never followed
  clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
})
afterEach(() => vi.restoreAllMocks())

describe('links in the web app', () => {
  it('never takes the page away from a ride: a blocked tab opens nothing and says so', async () => {
    const shim = createWebShim()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    await shim.invoke('journal.begin', { rideId: 'r1', meta })
    expect(await shim.invoke('files.openUrl', { url: 'https://connect.garmin.com/modern/import-data' })).toEqual({ ok: false })
    expect(open).toHaveBeenCalledTimes(1)
    expect(toasts()).toEqual(['Link not opened'])
    expect(await shim.invoke('support.reportBug', { title: 'x', body: 'y' })).toMatchObject({ ok: false })
  })

  it('opens a tab mid-ride where the browser opens one', async () => {
    const shim = createWebShim()
    vi.spyOn(window, 'open').mockReturnValue({ opener: null } as unknown as Window)
    await shim.invoke('journal.begin', { rideId: 'r1', meta })
    expect(await shim.invoke('files.openUrl', { url: 'https://connect.garmin.com/modern/import-data' })).toEqual({ ok: true })
    expect(toasts()).toEqual([])
  })
})

describe('FIT files in an iPhone browser', () => {
  beforeEach(asIphoneBrowser)

  it('keeps the file in the browser, with no download, and saves it from the ride', async () => {
    const shim = createWebShim()
    const saved = await shim.invoke('files.saveFit', { fileName: 'kept', bytes: new Uint8Array([1, 2]) })
    expect(saved).toEqual({ path: 'Downloads/kept.fit', fileName: 'kept.fit' })
    expect(clicks).not.toHaveBeenCalled()
    expect(await shim.invoke('files.reveal', { path: saved.path })).toEqual({ ok: true })
    expect(clicks).toHaveBeenCalledTimes(1)
  })

  it('never downloads mid-save when the browser won’t keep the file: the FIT file button hands over the copy held in memory', async () => {
    const share = vi.fn(async () => undefined)
    Object.assign(navigator, { share, canShare: () => true })
    try {
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError')
      })
      const shim = createWebShim()
      const saved = await shim.invoke('files.saveFit', { fileName: 'refused', bytes: new Uint8Array([7]) })
      expect(saved.path).toBe('Downloads/refused.fit')
      // the ride isn't written yet and nobody tapped: no share sheet, no download
      expect(share).not.toHaveBeenCalled()
      expect(clicks).not.toHaveBeenCalled()
      // the rider taps FIT file on the saved ride
      expect(await shim.invoke('files.reveal', { path: saved.path })).toEqual({ ok: true })
      expect(share).toHaveBeenCalledTimes(1)
      expect(clicks).not.toHaveBeenCalled()
    } finally {
      Reflect.deleteProperty(navigator, 'share')
      Reflect.deleteProperty(navigator, 'canShare')
    }
  })

  it('says why when the file is gone', async () => {
    expect(await createWebShim().invoke('files.reveal', { path: 'Downloads/never-kept.fit' })).toEqual({ ok: false })
    expect(toasts()).toEqual(['This ride’s FIT file isn’t here'])
  })
})
