import { describe, expect, it } from 'vitest'
import { riderGesture, type Moment } from '../hogbucks/moments'
import { resolveLook } from '../wardrobe'
import { gestureFrame, momentsGesture } from './moments'
import { rasterSprite, type GestureFrame } from './sprites'

// The rider's wave on a watched ride in their wave style from the Hogbucks shop (core/hogbucks/flair.ts), side on.
const wave: Moment = { id: 'w1', kind: 'wave', from: null, at: 0 }
const look = resolveLook({}, '#1e59cd')
const sprite = (gesture?: GestureFrame) => rasterSprite({ kind: 'rider', frame: 2, spoke: 0, tilt: 0, standing: false, look, gesture }).px.join()

describe('a wave in a style from the shop', () => {
  it('carries the style in the gesture, and leaves the plain wave as it was', () => {
    expect(riderGesture([wave], 900)).toEqual({ kind: 'wave', t: 0.9, u: 0.5 })
    expect(riderGesture([wave], 900, 'dab')).toEqual({ kind: 'wave', t: 0.9, u: 0.5, style: 'dab' })
  })

  it('raises the hand, then holds the style’s pose; held still under Reduce Motion', () => {
    const at = (style: Parameters<typeof riderGesture>[2], t: number, still = false) => gestureFrame(riderGesture([wave], t * 1000, style), still)
    expect(at('dab', 0.05)).toBe('raise')
    expect([at('dab', 0.9), at('salute', 0.9), at('flex', 0.9), at('moonwalk', 0.9)]).toEqual(['dab', 'salute', 'flex', 'moon'])
    expect(new Set([0.6, 0.9, 1.2].map((t) => at('finger-guns', t)))).toEqual(new Set(['guns', 'gunsUp']))
    expect([at('dab', 0.05, true), at('finger-guns', 0.9, true)]).toEqual(['dab', 'guns'])
    expect(at(null, 0.9)).not.toBe('dab')
    expect(momentsGesture({ list: [wave], now: 900, still: false, waveStyle: 'salute' })).toBe('salute')
  })

  it('draws each pose on the rider its own way', () => {
    const frames: GestureFrame[] = ['waveUp', 'dab', 'salute', 'flex', 'guns', 'gunsUp', 'moon']
    expect(new Set(frames.map(sprite)).size).toBe(frames.length)
    for (const f of frames) expect(sprite(f), f).not.toBe(sprite())
  })
})
