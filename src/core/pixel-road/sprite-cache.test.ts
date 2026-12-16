import { describe, expect, it } from 'vitest'
import { SPRITES_PER_RIDER, SpriteCache } from './sprites'

// The sprite cache keeps what the cast on the road draws: a bigger cast (friends riding along) gets room for theirs, so
// no sprite is drawn again every frame.
describe('the sprite cache', () => {
  const fill = (c: SpriteCache, n: number) => {
    for (let i = 0; i < n; i++) c.get({ kind: 'coach', frame: i % 8, spoke: Math.floor(i / 8) % 3, tilt: (Math.floor(i / 24) % 11) - 5, standing: i % 2 === 0, jerseyHue: 40 })
  }

  it('keeps no more than it started with for a small cast', () => {
    const c = new SpriteCache(16)
    c.fit(0)
    fill(c, 40)
    expect(c.size).toBe(16)
  })

  it('grows to the cast it is told of', () => {
    const c = new SpriteCache(16)
    c.fit(1)
    fill(c, 80)
    expect(c.size).toBe(SPRITES_PER_RIDER)
  })
})
