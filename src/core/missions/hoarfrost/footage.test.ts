import { describe, expect, it } from 'vitest'
import { FOOTAGE_BYTES, FOOTAGE_FILES, footageBytes, footageFiles, footageUrl } from './footage'

describe('the footage', () => {
  it('pins every clip once, by SHA-256, about 50 MB in all', () => {
    expect(new Set(FOOTAGE_FILES.map((f) => f.clip)).size).toBe(FOOTAGE_FILES.length)
    for (const f of FOOTAGE_FILES) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(FOOTAGE_BYTES).toBeGreaterThan(40e6)
    expect(FOOTAGE_BYTES).toBeLessThan(100e6)
  })

  it('loops and branches only between matching key frames', () => {
    for (const f of FOOTAGE_FILES) expect(['K1', 'K3', 'K4', 'K5']).toContain(f.from)
    for (const id of ['climb', 'gust', 'slip', 'creep', 'close-call', 'sled', 'sprint']) {
      const f = FOOTAGE_FILES.find((x) => x.clip === id)!
      expect(f.to).toBe(f.from)
    }
  })

  it('builds each address under the base, with or without its slash', () => {
    expect(footageUrl({ path: 'gust.mp4' }, 'https://example.com/hf')).toBe('https://example.com/hf/gust.mp4')
    expect(footageUrl({ path: 'gust.mp4' }, 'https://example.com/hf/')).toBe('https://example.com/hf/gust.mp4')
  })

  it('leaves the medal ceremony out of the App Store build, and only that', () => {
    expect(footageFiles(false)).toEqual(FOOTAGE_FILES)
    expect(footageFiles(true).map((f) => f.clip)).toEqual(FOOTAGE_FILES.map((f) => f.clip).filter((c) => c !== 'medal'))
    expect(footageBytes(true)).toBe(FOOTAGE_BYTES - FOOTAGE_FILES.find((f) => f.clip === 'medal')!.size)
  })
})
