// Hogbucks for friends brought to CrankHog (*_friend_invites.sql). The database pays when this rider's app asks: after a
// sync, at most every ten minutes, and when the Friends tab opens. A database without it yet just has none.
import { createStore, useStore } from 'zustand'
import type { HogbucksInvites } from '@cloud/hogbucks'
import { hogbucks } from '@core/hogbucks/ranks'
import { pushToast } from '../stores/ride'
import { hogbucksCloud } from './client'

const EVERY_MS = 10 * 60_000
export const invitesStore = createStore<{ invites: HogbucksInvites | null }>(() => ({ invites: null }))
export const useInvites = () => useStore(invitesStore, (s) => s.invites)
let askedAt = -Infinity

export function clearInvites(): void {
  askedAt = -Infinity
  invitesStore.setState({ invites: null })
}

/** Asks for what's due and says so. True when something was paid. */
export async function refreshInvites(opts: { now?: boolean } = {}): Promise<boolean> {
  if (!opts.now && Date.now() - askedAt < EVERY_MS) return false
  askedAt = Date.now()
  const invites = await hogbucksCloud.invites().catch(() => null)
  if (!invites) return false
  invitesStore.setState({ invites })
  if (invites.paid <= 0) return false
  pushToast({ tone: 'hogbucks', title: `${hogbucks(invites.paid)} Hogbucks for an invite`, body: 'You’re friends, and the first workout is in.' })
  return true
}
