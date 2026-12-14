import { useCloud } from '../../cloud/runtime'
import { useSessionKept } from './hosted-gate'

/**
 * Which kind of CrankHog the rider has. Both are free: Local keeps everything on this device; Hosted is signed in to a
 * CrankHog account and syncs. The iPhone app is always Hosted (hosted-gate.ts): a sign-in kept on the phone counts even
 * while the account can't be reached, so it never shows Local for being offline.
 */
export type Tier = 'local' | 'hosted'

export function useTier(): Tier {
  const signedIn = useCloud((s) => s.status.signedIn)
  const kept = useSessionKept()
  return signedIn || kept ? 'hosted' : 'local'
}
