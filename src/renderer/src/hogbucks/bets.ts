// The rider's Hogbucks bets as the page knows them (hogbucks_my_bets), and the
// settling the database does when asked: after each sync and on opening the
// piggy bank, every bet, crew race and hype train it says may settle is put to
// it, one at a time (it decides from what it can see; nothing the app says
// counts). The piggy bank is read again when anything paid. Signed in only.
import { createStore, useStore } from 'zustand'
import type { MyBets } from '@core/hogbucks/bets'
import { cloudStore } from '../cloud/runtime'
import { community } from '../community/client'
import { hogbucksCloud } from './client'

export interface BetsState {
  mine: MyBets | null
  error: string | null
}

export const betsStore = createStore<BetsState>(() => ({ mine: null, error: null }))
export const useBets = <T>(pick: (s: BetsState) => T): T => useStore(betsStore, pick)

let running: Promise<boolean> | null = null

/**
 * Reads the rider's bets and asks the database to settle whatever it says may settle now. Resolves true when anything
 * changed hands (so the caller reads the piggy bank again). One at a time.
 */
export function refreshBets(): Promise<boolean> {
  if (!cloudStore.getState().status.signedIn) return Promise.resolve(false)
  running ??= (async () => {
    try {
      let mine = await hogbucksCloud.myBets()
      let moved = false
      for (const id of mine.due) {
        const before = mine.bets.find((b) => b.id === id)?.status
        const after = await hogbucksCloud.settle(id).catch(() => before)
        if (after !== before) moved = true
      }
      for (const race of mine.races) if ((await community.settleRaceBets(race).catch(() => 0)) > 0) moved = true
      for (const hype of mine.hype) if ((await hogbucksCloud.hypeSettle(hype).catch(() => 'on')) !== 'on') moved = true
      if (moved) mine = await hogbucksCloud.myBets()
      betsStore.setState({ mine, error: null })
      return moved
    } catch (e) {
      betsStore.setState({ error: e instanceof Error ? e.message : String(e) })
      return false
    } finally {
      running = null
    }
  })()
  return running
}

/** Forgets the bets (signed out). */
export const clearBets = () => betsStore.setState({ mine: null, error: null })
