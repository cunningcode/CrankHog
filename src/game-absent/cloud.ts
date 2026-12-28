// The game's own calls to the cloud, over the `community` channel's `game` op (shared/ipc/contract.ts). They run in main
// on the Mac and in the page on the web, as every community op does, so no DOM, Node or Electron here.
import type { SupabaseClient } from '@supabase/supabase-js'

export interface GameCloud {
  /** Checks one of the game's calls and runs it. The channel only knows it's an object with an `op`: checking the rest is this door's job. */
  run(call: unknown): Promise<unknown>
}

export type CloudCheck = <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>

export const gameCloud = (_client: SupabaseClient, _check: CloudCheck): GameCloud => ({
  run: () => Promise.reject(new Error('Hoggeymon isn’t in this version of CrankHog.')),
})
