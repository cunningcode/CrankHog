import { describe, expect, it } from 'vitest'
import { dataPlaces, versionLine } from './about-text'

const info = {
  version: '2.3.7',
  electron: '39.2.0',
  chrome: '142.0.0',
  node: '22.21.0',
  userData: '/Users/ray/Library/Application Support/CrankHog',
  documents: '/Users/ray/Documents',
  isPackaged: true,
  isTest: false,
  sim: false,
  warp: 1,
  os: '15.2',
  arch: 'arm64',
}

describe('About on each build', () => {
  it('names Electron, Chrome and Node on the Mac, and where its folders are', () => {
    expect(versionLine(info, false)).toBe('2.3.7 · Electron 39.2.0 · Chrome 142.0.0 · Node 22.21.0')
    expect(versionLine(info, false, { node: false })).toBe('2.3.7 · Electron 39.2.0 · Chrome 142.0.0')
    expect(dataPlaces(info, false, '')).toEqual({ app: '/Users/ray/Library/Application Support/CrankHog', rides: '/Users/ray/Documents/CrankHog/Rides' })
  })

  it('says the iPhone app is the iPhone app, its data on the phone and its rides in the Files app', () => {
    const phone = { ...info, version: '2.3.7-ios', electron: 'n/a', chrome: 'unknown', node: 'n/a', userData: 'IndexedDB (browser)', documents: 'Downloads (browser)' }
    expect(versionLine(phone, true)).toBe('2.3.7 · iPhone app')
    expect(versionLine(phone, true, { node: false })).toBe('2.3.7 · iPhone app')
    const places = dataPlaces(phone, true, 'Files → On My iPhone → CrankHog → CrankHog → Rides')
    expect(places).toEqual({ app: 'On this iPhone', rides: 'Files → On My iPhone → CrankHog → CrankHog → Rides' })
    expect(JSON.stringify(places)).not.toMatch(/browser|Downloads/)
  })
})
