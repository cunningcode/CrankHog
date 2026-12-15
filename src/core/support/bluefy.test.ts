import { describe, expect, it } from 'vitest'
import { isAppleMobile } from './bluefy'

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

describe('isAppleMobile', () => {
  it('finds iPhone browsers, whatever their name', () => {
    expect(isAppleMobile(IPHONE_SAFARI)).toBe(true)
    expect(isAppleMobile(IPHONE_CHROME)).toBe(true)
  })

  it('finds an iPad asking for desktop sites by its touch screen, and not a Mac', () => {
    expect(isAppleMobile(IPAD_DESKTOP, 5)).toBe(true)
    expect(isAppleMobile(IPAD_DESKTOP, 0)).toBe(false)
  })

  it('leaves Android alone', () => {
    expect(isAppleMobile(ANDROID_CHROME, 5)).toBe(false)
  })
})
