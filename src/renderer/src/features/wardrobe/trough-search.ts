import type { ShopItem } from '@core/hogbucks/shop'
import { itemById } from '@core/wardrobe'

// Which part of the equipment screen is open, in the URL: `/trough?slot=bike` (the shop) and
// `/you?tab=locker&slot=pet` (the rider's own things). Links from elsewhere (a sticker pack, the top bar's Shop, an old
// `/you?tab=wardrobe`) land on the right part of it.

/** What's open: the rider's body, a slot on the rider or the bike, or one of the things off the bike. */
export const TROUGH_PARTS = [
  'body',
  'helmet',
  'hat',
  'eyewear',
  'face',
  'jersey',
  'back',
  'pants',
  'bike',
  'bits',
  'wheels',
  'pet',
  'trail',
  'aura',
  'road',
  'cloud',
  'coach',
  'profile',
  'stash',
  'silly',
] as const
export type TroughPart = (typeof TROUGH_PARTS)[number]

/** A part, or undefined for anything else. */
export const toPart = (v: unknown): TroughPart | undefined => (typeof v === 'string' && (TROUGH_PARTS as readonly string[]).includes(v) ? (v as TroughPart) : undefined)

/** Where a shop item is in the rider's Locker: a wearable by its slot, what's used up or runs out in the Stash, the rest by its shelf. */
export function lockerPartOf(i: ShopItem): TroughPart {
  if (i.wardrobe) return itemById(i.wardrobe)?.slot ?? 'jersey'
  if (i.kind === 'use' || i.kind === 'timed') return 'stash'
  return i.shelf === 'road' || i.shelf === 'cloud' || i.shelf === 'coach' || i.shelf === 'profile' ? i.shelf : 'silly'
}

/**
 * The part from the URL. `slot` is always given, undefined when it isn't a part, as the router merges a route's search
 * over the raw one: left out, a slot that isn't a part would come through anyway.
 */
export function parseTroughSearch(s: Record<string, unknown>): { slot?: TroughPart } {
  return { slot: toPart(s.slot) }
}
