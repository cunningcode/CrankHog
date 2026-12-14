// The shop from the page: what the rider owns, the database's prices, buying,
// spending a use and the burn pile. Every purchase goes through the database
// (it refuses below zero), then the piggy bank and the list are read again.
import { readPrices, SHOP } from '@core/hogbucks/shop'
import { readSendPrices } from '@core/hogbucks/watch-sends'
import { mustacheUntilOf } from '@core/hogbucks/tray'
import { pushToast } from '../stores/ride'
import { hogbucksCloud } from './client'
import { refreshLedger } from './earn-pass'
import { hogbucksStore } from './store'

/**
 * What the rider owns and the prices, read again. A mustache on is first offered to hogbucks_shave_blocked, which takes
 * it off free when whoever drew it has since been blocked, wherever the block was made.
 */
export async function refreshShop(): Promise<void> {
  // roasts that can't play any more (a week gone, unfriended, blocked) come back first, so the balance read after has them
  const back = await Promise.resolve()
    .then(() => hogbucksCloud.roastsBack())
    .catch(() => 0)
  if (back > 0) {
    pushToast({ tone: 'hogbucks', title: back === 1 ? 'A roast came back' : `${back} roasts came back`, body: 'It never got to play, so you have it back.' })
    const me = await hogbucksCloud.me(false).catch(() => null)
    if (me) hogbucksStore.setState({ me })
  }
  const [first, prices, flair] = await Promise.all([hogbucksCloud.owned().catch(() => null), hogbucksCloud.prices().catch(() => null), hogbucksCloud.myFlair().catch(() => null)])
  const shaved = first && mustacheUntilOf(first, Date.now()) !== null ? await hogbucksCloud.shaveBlocked().catch(() => false) : false
  const owned = shaved ? await hogbucksCloud.owned().catch(() => first) : first
  hogbucksStore.setState({ ...(owned ? { owned } : {}), ...(prices ? { prices: readPrices(prices), sendPrices: readSendPrices(prices) } : {}), ...(flair ? { flair } : {}) })
}

/** After spending: the piggy bank, what's owned and the list read again. */
export async function after(): Promise<void> {
  const me = await hogbucksCloud.me().catch(() => null)
  if (me) hogbucksStore.setState({ me })
  await Promise.all([refreshShop(), refreshLedger()])
}

/**
 * Buys one of `item`, once for this tap (`key`: the same key again, a retry, buys nothing more); throws the database's
 * words (how far to go, already yours) when it won't.
 */
export async function buyItem(item: string, key: string): Promise<void> {
  await hogbucksCloud.buy(item, key)
  await after()
}

/** Spends one use of `item`, when there is one, once for this occasion (`key`: a retry spends nothing more). */
export async function useItem(item: string, key: string): Promise<boolean> {
  const used = await hogbucksCloud.use(item, key).catch(() => false)
  if (used) await refreshShop()
  return used
}

/** Sets `amount` on fire, once for this tap (`key`). */
export async function burnHogbucks(amount: number, key: string): Promise<void> {
  await hogbucksCloud.burn(amount, key)
  await after()
}

/** A fresh key for a tap that spends: the database buys once per key. */
export const tapKey = (): string => crypto.randomUUID()

/** The wardrobe items the rider has bought (core/wardrobe's `bought` unlock). */
export function boughtWardrobe(owned: readonly { item: string }[]): Set<string> {
  const ids = new Set(owned.map((o) => o.item))
  return new Set(SHOP.filter((i) => i.kind === 'wear' && i.wardrobe && ids.has(i.id)).map((i) => i.wardrobe!))
}
