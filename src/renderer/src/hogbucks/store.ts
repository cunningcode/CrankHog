// What the page knows about the rider's Hogbucks: the piggy bank and meter as
// the cloud last said (hogbucks_me), the newest page of the piggy bank's list,
// and the zones pay uses. Empty while signed out.
import { createStore, useStore } from 'zustand'
import type { HogbucksMe, LedgerRow } from '@cloud/hogbucks'
import { NO_FLAIR, type Flair } from '@core/hogbucks/flair'
import type { Owned } from '@core/hogbucks/shop'
import type { HrZones, PayZones } from '@core/hogbucks/zones'

export interface HogbucksState {
  me: HogbucksMe | null
  ledger: LedgerRow[]
  /** The ledger has more rows than `ledger` holds. */
  more: boolean
  /** The zones pay uses now, and the best the rider's numbers give (they differ while a lower LTHR waits). */
  payZones: PayZones | null
  bestZones: HrZones | null
  /** What the rider owns from the shop, and the database's prices (item → Hogbucks, null for any amount). */
  owned: Owned[]
  prices: Map<string, number | null> | null
  /** What a watcher's sends cost (dares, boars, gifts, pranks), for the shop's greyed list: the database's, else the trays' own. */
  sendPrices: Map<string, number | null> | null
  /** The rider's own flair as friends see it (hogbucks_my_flair): what they wear and own now. */
  flair: Flair
  loaded: boolean
  error: string | null
}

export const EMPTY: HogbucksState = { me: null, ledger: [], more: false, payZones: null, bestZones: null, owned: [], prices: null, sendPrices: null, flair: NO_FLAIR, loaded: false, error: null }

export const hogbucksStore = createStore<HogbucksState>(() => ({ ...EMPTY }))

export const useHogbucks = <T>(pick: (s: HogbucksState) => T): T => useStore(hogbucksStore, pick)
