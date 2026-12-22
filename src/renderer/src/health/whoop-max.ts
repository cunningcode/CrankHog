// The max heart rate the rider's WHOOP has for them, which their heart-rate zones
// go by when they have no Garmin's of their own (core/metrics/hr-zones5.ts). The
// account keeps it with the connection (supabase/migrations/*_whoop_max_hr.sql);
// a copy lives in the synced kv, so a ride started offline has the same zones,
// and it goes when WHOOP is disconnected, whichever device notices first.
import { cloudStore } from '../cloud/runtime'
import { rememberWhoopMax } from '../db/hr-zones'

/** What it takes from the account's word on the connection (src/cloud/whoop.ts `WhoopStatus`). */
export interface WhoopMaxStatus {
  connected: boolean
  maxHr?: number | null
}

/** Follows the account: its max while WHOOP is connected, none once it isn't. Signed out, nobody can say, so it stays. */
export async function followWhoopMax(status: WhoopMaxStatus): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  await rememberWhoopMax(status.connected ? (status.maxHr ?? null) : null)
}
