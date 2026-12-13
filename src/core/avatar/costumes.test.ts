import { describe, expect, it } from 'vitest'
import { CATALOG, carriesBikeKit, COSTUME_INK, DEFAULT_OUTFIT, resolveLook, SHOP_COSTUMES, type Outfit, type ShopCostume } from '../wardrobe'
import { alpha, hex } from '../pixel-road/color'
import { Art } from './art'
import { drawCostumeBike } from './costumes'
import type { Pose } from './animate'
import { costumeAt } from './extras'
import { AVATAR_H, AVATAR_W, drawAvatarScene, drawBike, drawFigure, drawRidingScene, FIGURE_CX, FIGURE_GROUND } from './figure'

// The Hogbucks shop's costumes on the avatar, face on, from behind and riding now.

const look = (o: Partial<Outfit> = {}) => resolveLook({ ...DEFAULT_OUTFIT, ...o }, '#1e59cd')
const dressed = (c: ShopCostume, o: Partial<Outfit> = {}) => look({ jersey: `jersey.${c}`, ...o })
const POSE: Pose = { lift: 0, breath: 0, sway: 0, look: 0, lookDown: false, eyes: 'open', mouth: 'smile', armL: 'rest', armR: 'down', turn: 1, slump: false, swing: 0, spin: 0 }
const figure = (l: ReturnType<typeof look>, back = false) => drawFigure(l, POSE, 113, { back }).px.join()

function pink(p: number): boolean {
  const [r, g, b] = [p & 255, (p >>> 8) & 255, (p >>> 16) & 255].map((v) => v / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return false
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  return s > 0.25 && l > 0.55 && (h >= 300 || h <= 15)
}

describe("the shop's costumes on the avatar", () => {
  it('paints each costume on the jersey and the sleeves', () => {
    for (const c of SHOP_COSTUMES) {
      const j = dressed(c).jersey
      expect(costumeAt(j, 2, 35, false), c).not.toBeNull()
      expect(costumeAt(j, 12, 40, true), c).not.toBeNull()
    }
  })

  it('draws every costume its own way, face on and from behind, and riding now with its props', () => {
    const fronts = new Set<string>()
    const backs = new Set<string>()
    const rides = new Set<string>()
    for (const c of SHOP_COSTUMES) {
      fronts.add(figure(dressed(c)))
      backs.add(figure(dressed(c), true))
      rides.add(drawRidingScene(dressed(c), 1200, 0).px.join())
    }
    expect(fronts.size).toBe(SHOP_COSTUMES.length)
    expect(backs.size).toBe(SHOP_COSTUMES.length)
    expect(rides.size).toBe(SHOP_COSTUMES.length)
  })

  it('takes the costume’s headgear off for a hat from the hat slot', () => {
    for (const c of ['tourist', 'farmer', 'banana', 'dino', 'astro', 'jester', 'hogsuit', 'chef'] as const) {
      const crowned = dressed(c, { hat: 'hat.crown' })
      expect(figure(crowned), c).not.toBe(figure(dressed(c)))
      // the crown on the costume is the crown on its helmet: nothing of the costume's own hat is left over it
      expect(figure(crowned), c).not.toBe(figure(look({ hat: 'hat.crown' })))
    }
  })

  it('carries the briefcase and the whisk on the avatar’s bike', () => {
    const bikeOnly = (c: ShopCostume) => drawAvatarScene(dressed(c), POSE, { night: 0 }).px.join()
    expect(bikeOnly('suit')).not.toBe(drawAvatarScene(look({ jersey: 'jersey.tux' }), POSE, { night: 0 }).px.join())
    expect(bikeOnly('chef')).not.toBe(bikeOnly('lifeguard'))
  })

  it('puts the briefcase and the whisk on the avatar’s bike only where it’s built for them, on its frame', () => {
    for (const b of CATALOG.filter((i) => i.slot === 'bike'))
      for (const c of ['suit', 'chef'] as const) {
        const l = dressed(c, { bike: b.id })
        const kit = new Art(AVATAR_W, AVATAR_H)
        drawCostumeBike(kit, l, FIGURE_CX, FIGURE_GROUND)
        const drawn = kit.px.some((p) => alpha(p) > 0)
        expect(drawn, `${c} on ${b.id}`).toBe(carriesBikeKit(l.bike.frame))
        if (!drawn) continue
        // the rack's strut or the cage beside a pixel of the bike
        const bike = drawBike(l.bike, FIGURE_GROUND)
        const ink = hex(c === 'suit' ? COSTUME_INK.suit.rack : COSTUME_INK.chef.cage) >>> 0
        let touches = false
        for (let y = 1; y < AVATAR_H - 1 && !touches; y++)
          for (let x = 1; x < AVATAR_W - 1 && !touches; x++) {
            if (kit.get(x, y) >>> 0 !== ink) continue
            for (let dy = -1; dy <= 1 && !touches; dy++) for (let dx = -1; dx <= 1 && !touches; dx++) touches = alpha(bike.get(x + dx, y + dy)) > 0
          }
        expect(touches, `${c} on ${b.id} sits on the bike`).toBe(true)
      }
  })

  it('wears nothing pink, face on or from behind', () => {
    for (const c of SHOP_COSTUMES)
      for (const back of [false, true]) for (const p of drawFigure(dressed(c), POSE, 113, { back }).px) if (p >>> 24) expect(pink(p), c).toBe(false)
  })
})
