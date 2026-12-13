import { describe, expect, it } from 'vitest'
import { alpha } from '../pixel-road/color'
import { hslOf, pinkJersey } from '../pixel-road/colour-rules'
import { BIG_HOG_GROUND, BIG_HOG_H, BIG_HOG_W, BigHogPainter } from './big-hog-art'
import { bigHogSize, BIG_HOG_STAGES } from './big-hog'

const opaque = (px: Uint32Array) => px.reduce((n, c) => n + (alpha(c) ? 1 : 0), 0)
const colours = (px: Uint32Array) => new Set([...px].filter((c) => alpha(c)))
/** Sir Loin's own pink, as the palettes' test has it. */
const hogPink = (c: number) => {
  const { h, s, l } = hslOf(c)
  return s >= 0.3 && l >= 0.6 && (h >= 325 || h <= 5)
}

describe('the Big Hog in pixels', () => {
  it('is the same picture for the same total and time, wherever it’s drawn', () => {
    const a = new BigHogPainter().draw(123_456, 7_890, true).px.slice()
    const b = new BigHogPainter().draw(123_456, 7_890, true).px.slice()
    expect(a).toEqual(b)
  })

  it('grows with everything everyone has fed it, and the biggest still fits its picture, hooves on the ground', () => {
    const p = new BigHogPainter()
    const sizes = BIG_HOG_STAGES.map((s) => opaque(p.draw(s.from, 0, false, true).px))
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeGreaterThan(sizes[i - 1]!)
    // within a stage too
    expect(opaque(p.draw(30_000, 0, false, true).px)).toBeGreaterThan(opaque(p.draw(10_000, 0, false, true).px))
    expect(bigHogSize(30_000).scale).toBeGreaterThan(bigHogSize(10_000).scale)
    const big = p.draw(50_000_000, 0, false, true)
    for (let x = 0; x < BIG_HOG_W; x++) expect(alpha(big.get(x, 0)), `top row at ${x}`).toBe(0)
    for (let y = 0; y < BIG_HOG_H; y++) {
      expect(alpha(big.get(0, y)), `left edge at ${y}`).toBe(0)
      expect(alpha(big.get(BIG_HOG_W - 1, y)), `right edge at ${y}`).toBe(0)
    }
    let feet = false
    for (let x = 0; x < BIG_HOG_W; x++) feet ||= alpha(big.get(x, BIG_HOG_GROUND - 1)) > 0
    expect(feet).toBe(true)
  })

  it('moves slowly when alive, and is one still picture under Reduce Motion', () => {
    const p = new BigHogPainter()
    const still = p.draw(250_000, 1_000, true, true).px.slice()
    expect(p.draw(250_000, 2_345, true, true).px).toEqual(still)
    // a blink (once every 4.2 s, for 160 ms) and a chew change it
    const open = p.draw(250_000, 1_000, false).px.slice()
    expect(p.draw(250_000, 4_200 * 3 + 50, false).px).not.toEqual(open)
    const shut = p.draw(250_000, 500, true).px.slice()
    expect(p.draw(250_000, 1_000, true).px).not.toEqual(shut)
  })

  it('has nothing pink: only Sir Loin is', () => {
    const p = new BigHogPainter()
    for (const total of [0, 300_000, 9_000_000])
      for (const t of [0, 1_000, 4_250, 5_100])
        for (const c of colours(p.draw(total, t, true).px)) {
          expect(pinkJersey(c), `#${(c & 0xffffff).toString(16)}`).toBe(false)
          expect(hogPink(c)).toBe(false)
        }
  })
})
