import { describe, expect, it } from 'vitest'
import { NO_RIDE_TEXTS, phoneE164, readAlertsAvailable, readRideTexts, startedRiding, startedWords } from './ride-texts'

describe('phoneE164', () => {
  it('reads US and Canadian numbers however they’re typed', () => {
    expect(phoneE164('(555) 234-5678')).toBe('+15552345678')
    expect(phoneE164('555.234.5678')).toBe('+15552345678')
    expect(phoneE164('1 555 234 5678')).toBe('+15552345678')
    expect(phoneE164('+1 555 234 5678')).toBe('+15552345678')
  })

  it('takes only US and Canadian numbers', () => {
    expect(phoneE164('+44 7700 900123')).toBeNull()
    expect(phoneE164('0044 7700 900123')).toBeNull()
    expect(phoneE164('001 555 234 5678')).toBe('+15552345678')
  })

  it('refuses what can’t be a number', () => {
    expect(phoneE164('')).toBeNull()
    expect(phoneE164('234-5678')).toBeNull()
    expect(phoneE164('call me')).toBeNull()
    expect(phoneE164('+1 055 234 5678')).toBeNull()
    expect(phoneE164('+1 555 134 5678')).toBeNull()
    expect(phoneE164('+0 555 234 5678')).toBeNull()
  })
})

describe('readRideTexts', () => {
  it('reads the row, and nothing as nothing', () => {
    expect(readRideTexts(null)).toEqual(NO_RIDE_TEXTS)
    expect(readRideTexts([])).toEqual(NO_RIDE_TEXTS)
    expect(readRideTexts([{ phone_end: '4567', verified: true, texts_on: true, tell_friends: false, code_waiting: false, stopped: false }])).toEqual({
      phoneEnd: '4567',
      verified: true,
      on: true,
      tellFriends: false,
      codeWaiting: false,
      stopped: false,
    })
  })

  it('never calls a number proven without its digits', () => {
    expect(readRideTexts([{ phone_end: null, verified: true }]).verified).toBe(false)
  })
})

describe('the Mac app’s own notice', () => {
  const STALE = 25 * 60_000
  const NOW = 1_000_000_000
  it('learns who’s riding first, then names only those who start', () => {
    const first = startedRiding(null, [{ userId: 'a', ridingAt: NOW - 1000 }], NOW, STALE)
    expect(first.started).toEqual([])
    const next = startedRiding(first.riding, [{ userId: 'a', ridingAt: NOW }, { userId: 'b', ridingAt: NOW }, { userId: 'c', ridingAt: NOW - STALE - 1 }], NOW, STALE)
    expect(next.started).toEqual(['b'])
    expect([...next.riding].sort()).toEqual(['a', 'b'])
  })

  it('words it by first name', () => {
    expect(startedWords('Jo Bloggs')).toBe('Jo just started riding')
    expect(startedWords('Rider')).toBe('A friend just started riding')
    expect(startedWords(null)).toBe('A friend just started riding')
    expect(startedWords(String.fromCharCode(115, 104, 112, 120).replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97)))).toBe('A friend just started riding')
  })

  it('reads what the server offers', () => {
    const key = 'B'.repeat(87)
    expect(readAlertsAvailable({ available: true, push: { web: key, apns: true } })).toEqual({ texts: true, webPushKey: key, apns: true })
    expect(readAlertsAvailable({ available: true })).toEqual({ texts: true, webPushKey: null, apns: false })
    expect(readAlertsAvailable(null)).toEqual({ texts: false, webPushKey: null, apns: false })
  })
})
