import { describe, expect, it } from 'vitest'
import { countSources, GARMIN_SOURCE, listNames, notFromGarmin, otherSources, sourceName } from './intervals-sources'

describe('intervals.icu sources', () => {
  it('counts what a sync saw, by where intervals.icu got it', () => {
    expect(countSources([{ source: 'GARMIN_CONNECT' }, { source: 'COROS' }, { source: 'GARMIN_CONNECT' }, { source: null }, { source: ' ' }])).toEqual({ GARMIN_CONNECT: 2, COROS: 1, UPLOAD: 2 })
  })

  it('lists what Garmin Connect doesn’t cover, most first', () => {
    expect(otherSources({ GARMIN_CONNECT: 30, WAHOO: 2, COROS: 5, UPLOAD: 1 })).toEqual(['COROS', 'Wahoo', 'files you upload'])
    expect(otherSources({ GARMIN_CONNECT: 30 })).toEqual([])
    expect(otherSources(undefined)).toEqual([])
  })

  it('names a label it doesn’t know in plain words', () => {
    expect(sourceName('HAMMERHEAD_KAROO')).toBe('Hammerhead karoo')
    expect(sourceName('OAUTH_CLIENT')).toBe('other apps')
  })

  it('reads as a list', () => {
    expect(listNames([])).toBe('')
    expect(listNames(['COROS'])).toBe('COROS')
    expect(listNames(['COROS', 'Wahoo'])).toBe('COROS and Wahoo')
    expect(listNames(['COROS', 'Wahoo', 'Polar'])).toBe('COROS, Wahoo and Polar')
  })
})

describe('notFromGarmin', () => {
  it('takes a file the rider uploaded or another watch, never Garmin’s, another app’s or one with no label', () => {
    expect(['UPLOAD', 'DROPBOX', 'COROS', 'WAHOO'].every(notFromGarmin)).toBe(true)
    expect([GARMIN_SOURCE, ' GARMIN_CONNECT ', 'OAUTH_CLIENT', '', null, undefined].some(notFromGarmin)).toBe(false)
  })
})
