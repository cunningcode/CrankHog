import { describe, expect, it } from 'vitest'
import { resolveLook, SHOP_FRAMES } from '../wardrobe'
import { alpha, blue, green, hex, red } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { drawAvatarScene, drawBike, drawRidingScene, FIGURE_GROUND } from './figure'
import type { Art } from './art'

const bike = (frame: string) => resolveLook({ bike: `bike.${frame}` }, '#1e59cd').bike
/** The lowest row with anything in it. */
function lowest(a: Art): number {
  for (let y = a.h - 1; y >= 0; y--) for (let x = 0; x < a.w; x++) if (alpha(a.px[y * a.w + x] ?? 0)) return y
  return -1
}

describe('the shop’s bikes beside the avatar', () => {
  it('stands every one on the grass where the road bike stands, each drawn its own way', () => {
    const road = drawBike(bike('road'), FIGURE_GROUND)
    const drawings = new Set<string>([road.px.join()])
    for (const f of SHOP_FRAMES) {
      const a = drawBike(bike(f), FIGURE_GROUND)
      expect(Math.abs(lowest(a) - lowest(road)), f).toBeLessThanOrEqual(1)
      drawings.add(a.px.join())
    }
    expect(drawings.size).toBe(SHOP_FRAMES.length + 1)
  })

  it('keeps the pet beside the avatar, so the cruiser’s basket carries its baguette and the tandem’s back seat is empty', () => {
    const bread = hex('#d9a44a') >>> 0
    const dog = hex('#8b4a22') >>> 0
    const still = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'rest', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 } as const
    for (const f of ['cruiser', 'tandem']) {
      const l = resolveLook({ bike: `bike.${f}`, pet: 'pet.dog' }, '#1e59cd')
      expect(drawBike(l.bike, FIGURE_GROUND).px.includes(bread), f).toBe(f === 'cruiser')
      // beside the rider, and following on the road behind riding now, as with any other bike
      expect(drawAvatarScene(l, still, { night: 0 }).px.includes(dog), f).toBe(true)
      // riding now, the bike is drawn as it is with no pet on it: the only change the dog makes is behind the rider
      const [withDog, alone] = [drawRidingScene(l, 1234, 0), drawRidingScene({ ...l, pet: { kind: 'none' } }, 1234, 0)]
      expect(withDog.px.includes(dog), f).toBe(true)
      for (let i = 0; i < withDog.px.length; i++) if (withDog.px[i] !== alone.px[i]) expect(i % withDog.w, `${f} at ${i}`).toBeLessThan(22)
    }
  })

  it('draws nothing pink but Sir Loin, and him only in the rickshaw', () => {
    const pink = (c: number) => {
      const [r, g, b] = [red(c), green(c), blue(c)].map((v) => v / 255) as [number, number, number]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const l = (max + min) / 2
      const d = max - min
      if (d === 0) return false
      const s = d / (1 - Math.abs(2 * l - 1))
      const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
      return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
    }
    const sirLoin = new Set([hex(BRAND.hog) >>> 0, hex(BRAND.hogShade) >>> 0])
    for (const f of SHOP_FRAMES) {
      const a = drawBike(bike(f), FIGURE_GROUND)
      for (const c of new Set(a.px)) if (alpha(c) && !(f === 'rickshaw' && sirLoin.has(c >>> 0))) expect(pink(c), `${f} ${c.toString(16)}`).toBe(false)
    }
    const rickshaw = drawBike(bike('rickshaw'), FIGURE_GROUND)
    for (const c of sirLoin) expect(rickshaw.px.includes(c)).toBe(true)
  })
})
