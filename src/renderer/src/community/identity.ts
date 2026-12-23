// Your name and photo changed on your profile: kept here first, shown on your Community profile at once, then put up for
// friends (offline, the next sync puts them up).
import { readRider, saveRider, type RiderIdentity } from '../db/rider'
import { communityStore, publicIdentity, publishNow } from './runtime'

export async function saveIdentity(patch: Partial<RiderIdentity>): Promise<void> {
  await saveRider(patch)
  const next = publicIdentity(await readRider())
  communityStore.setState((s) => (s.profile ? { profile: { ...s.profile, ...next } } : s))
  void publishNow().catch(() => undefined)
}
