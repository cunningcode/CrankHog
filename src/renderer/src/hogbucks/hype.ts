// The hype man from the shop (core/hogbucks/coach-shop.ts): bought in the shop, spent on the next real ride as it
// starts, once for that ride (its key is the ride's), and the coach shouts about twice as much for the rest of it
// (coach/runtime.ts). Never on a simulated ride, and only when the database says one was spent.
import { owns } from '@core/hogbucks/shop'
import type { RideSession } from '@core/ride/session'
import { cloudStore } from '../cloud/runtime'
import { pushToast } from '../stores/ride'
import { settingsStore } from '../stores/settings'
import { useItem as spendItem } from './shop'
import { hogbucksStore } from './store'

export const HYPE_ITEM = 'coach-hype'

/** The ride's key for spending one: its id, in the characters the database takes. */
export function hypeKey(rideId: string): string {
  const k = `hype-${rideId.replace(/[^A-Za-z0-9-]/g, '-')}`.slice(0, 64)
  return k.length >= 8 ? k : `${k}-ride0000`.slice(0, 64)
}

/** Spends a hype man on this ride if the rider has one and the coach is on; true once the database says it was spent. */
export async function spendHype(session: RideSession): Promise<boolean> {
  // never on a simulated ride, nor an FTP test, which is no place for more of the coach
  if (session.options.simulated || session.kind === 'ftp-test' || !cloudStore.getState().status.signedIn) return false
  if (!settingsStore.getState().coach.enabled) return false
  if (!owns(hogbucksStore.getState().owned, HYPE_ITEM, Date.now())) return false
  const spent = await spendItem(HYPE_ITEM, hypeKey(session.rideId))
  if (spent) pushToast({ tone: 'hogbucks', title: 'Hype man on', body: 'Your coach shouts twice as much this ride.' })
  return spent
}
