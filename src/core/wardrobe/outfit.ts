import { itemById, type WardrobeItem } from './catalog'
import { DEFAULT_BODY } from './body'
import { COSTUME_PANTS, shopCostume } from './costumes'
import { ACCENT, SLOTS, type BodyLook, type Look, type Slot } from './look'
import { riderOver } from './riders'

/** What the rider has on: an item id per slot. */
export type Outfit = Record<Slot, string>

/**
 * Today's rider, as the Pixel Road draws them: white road helmet, plain jersey in the accent (the renderers pass
 * Stayer Blue), navy bibs, the pale road bike, no shades.
 */
export const DEFAULT_OUTFIT: Outfit = {
  helmet: 'helmet.road-white',
  jersey: 'jersey.plain',
  pants: 'pants.bibs-navy',
  bike: 'bike.road',
  eyewear: 'eyewear.none',
  hat: 'hat.none',
  face: 'face.none',
  back: 'back.none',
  bits: 'bits.none',
  wheels: 'wheels.none',
  trail: 'trail.none',
  pet: 'pet.none',
  aura: 'aura.none',
}

const swapAccent = <T>(v: T, accent: string): T => {
  if (v === ACCENT) return accent as T
  if (Array.isArray(v)) return v.map((x: unknown) => swapAccent(x, accent)) as T
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapAccent(x, accent)])) as T
  return v
}

/** How far an item that grows with the minutes trained has grown (0 for anything else, or before it starts). */
export function grownBy(item: Pick<WardrobeItem, 'grows'>, minutes: number): number {
  const g = item.grows
  if (!g || !(minutes > g.from)) return 0
  return Math.min(g.max, Math.floor((minutes - g.from) / g.per))
}

/**
 * The look for an outfit, with the theme accent filled in, on `body` (the default rider's unless given). A missing id,
 * one no longer in the catalogue, or one from another slot wears that slot's default. `minutes` trained grow the few
 * items that grow (left out, they're as they were when earned). A rider from the shop in the jersey slot puts what it
 * needs over the rest (riders.ts).
 */
export function resolveLook(outfit: Partial<Outfit>, accent: string, body: BodyLook = DEFAULT_BODY, minutes = 0): Look {
  const pick = <S extends Slot>(slot: S): Look[S] => {
    const chosen = itemById(outfit[slot] ?? '')
    const item = chosen?.slot === slot ? chosen : itemById(DEFAULT_OUTFIT[slot])!
    const look = swapAccent(item.look as Look[S], accent)
    const grow = grownBy(item, minutes)
    return grow > 0 ? { ...look, grow } : look
  }
  // a rider from the shop puts its own body over the rest (riders.ts)
  const look: Look = riderOver({ ...(Object.fromEntries(SLOTS.map((s) => [s, pick(s)])) as unknown as Omit<Look, 'body'>), body: { ...body } })
  // a shop costume that covers the legs wears its own on them (costumes.ts), whatever pants are chosen
  const costume = shopCostume(look.jersey)
  const legs = costume ? COSTUME_PANTS[costume] : undefined
  return legs ? { ...look, pants: { ...legs } } : look
}
