import { describe, expect, it } from 'vitest'
import { CHECK_BEFORE_MS, DOWNLOAD_STALL_MS, nextProgressAt, requiredUpdate, updateCheckDue, type UpdaterState } from './required'

const T = 1_800_000_000_000
const off = { riding: false, progressAt: null, now: T }

describe('requiredUpdate', () => {
  it('holds rides and Community for an update found, downloading or downloaded', () => {
    expect(requiredUpdate({ state: 'available', version: '2.3.5' }, off)).toEqual({ version: '2.3.5', step: 'download', percent: 0, bytes: null })
    expect(requiredUpdate({ state: 'downloading', version: '2.3.5', percent: 41 }, { ...off, progressAt: T })).toEqual({ version: '2.3.5', step: 'downloading', percent: 41, bytes: null })
    expect(requiredUpdate({ state: 'ready', version: '2.3.5' }, off)).toEqual({ version: '2.3.5', step: 'restart', percent: 100, bytes: null })
    // the button says it's working once pressed
    expect(requiredUpdate({ state: 'ready', version: '2.3.5', installing: true }, off)).toEqual({ version: '2.3.5', step: 'restart', percent: 100, bytes: null, installing: true })
  })

  it('never holds anything up without a newer version known', () => {
    const states: UpdaterState[] = [
      { state: 'unsupported' },
      { state: 'idle', checkedAt: null },
      { state: 'checking' },
      { state: 'up-to-date', checkedAt: T },
      // offline, or a release without an update for this app: riding indoors never needs the internet
      { state: 'error' },
    ]
    for (const s of states) expect(requiredUpdate(s, off)).toBeNull()
  })

  it('never stands in front of a ride already recording', () => {
    expect(requiredUpdate({ state: 'ready', version: '2.3.5' }, { ...off, riding: true })).toBeNull()
  })

  it('never holds anything up for a version whose install was tried and didn’t take', () => {
    expect(requiredUpdate({ state: 'ready', version: '2.3.5', installFailed: true }, off)).toBeNull()
    expect(requiredUpdate({ state: 'available', version: '2.3.5', installFailed: true }, off)).toBeNull()
    expect(requiredUpdate({ state: 'downloading', version: '2.3.5', percent: 9, installFailed: true }, { ...off, progressAt: T })).toBeNull()
  })

  it('says how big the download is, once the updater knows', () => {
    expect(requiredUpdate({ state: 'downloading', version: '2.3.5', percent: 9, bytes: 182_000_000 }, { ...off, progressAt: T })?.bytes).toBe(182_000_000)
  })

  it('lets a download that stopped moving go', () => {
    const s: UpdaterState = { state: 'downloading', version: '2.3.5', percent: 12 }
    expect(requiredUpdate(s, { ...off, progressAt: T - DOWNLOAD_STALL_MS })).not.toBeNull()
    expect(requiredUpdate(s, { ...off, progressAt: T - DOWNLOAD_STALL_MS - 1 })).toBeNull()
  })
})

describe('updateCheckDue', () => {
  it('asks again once the last answer and the last ask are both old enough', () => {
    expect(updateCheckDue({ state: 'idle', checkedAt: null }, null, T)).toBe(true)
    expect(updateCheckDue({ state: 'up-to-date', checkedAt: T - CHECK_BEFORE_MS + 1 }, null, T)).toBe(false)
    expect(updateCheckDue({ state: 'up-to-date', checkedAt: T - CHECK_BEFORE_MS }, null, T)).toBe(true)
    expect(updateCheckDue({ state: 'up-to-date', checkedAt: T - CHECK_BEFORE_MS }, T - 1000, T)).toBe(false)
  })

  it('tries again after a failed check, but not on every visit', () => {
    expect(updateCheckDue({ state: 'error' }, null, T)).toBe(true)
    expect(updateCheckDue({ state: 'error' }, T - 60_000, T)).toBe(false)
  })

  it('leaves alone a check, a download or an update already under way, and builds that never update', () => {
    const now: UpdaterState[] = [
      { state: 'checking' },
      { state: 'available', version: '2.3.5' },
      { state: 'downloading', version: '2.3.5', percent: 3 },
      { state: 'ready', version: '2.3.5' },
      { state: 'unsupported' },
    ]
    for (const s of now) expect(updateCheckDue(s, null, T)).toBe(false)
  })
})

describe('nextProgressAt', () => {
  const dl = (percent: number, version = '2.3.5'): UpdaterState => ({ state: 'downloading', version, percent })

  it('notes when the download moves, and keeps the time while it sits still', () => {
    expect(nextProgressAt({ state: 'checking' }, dl(0), null, T)).toBe(T)
    expect(nextProgressAt(dl(0), dl(0), T - 5000, T)).toBe(T - 5000)
    expect(nextProgressAt(dl(0), dl(1), T - 5000, T)).toBe(T)
    expect(nextProgressAt(dl(40), dl(40, '2.3.6'), T - 5000, T)).toBe(T)
  })

  it('forgets it once the download is over', () => {
    expect(nextProgressAt(dl(99), { state: 'ready', version: '2.3.5' }, T, T)).toBeNull()
  })
})
