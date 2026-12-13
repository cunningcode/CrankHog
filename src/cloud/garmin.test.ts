import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { GarminApi } from './garmin'

function api(session: object | null) {
  const rpc = vi.fn(async () => ({ data: [{ connected: true, permissions: ['HEALTH_EXPORT'], connected_at: '2026-12-13T05:25:45Z' }], error: null }))
  const client = { auth: { getSession: async () => ({ data: { session } }) }, rpc } as unknown as SupabaseClient
  const check = async <T,>(p: PromiseLike<{ data: T; error: unknown }>) => (await p).data
  return { garmin: new GarminApi(client, check), rpc }
}

describe('GarminApi.status', () => {
  // live: a Mac app signed out asked garmin_status on every look at Home and was refused each time
  it('asks nothing signed out: nobody is connected then', async () => {
    const { garmin, rpc } = api(null)
    expect(await garmin.status()).toEqual({ connected: false, permissions: [], connectedAt: null })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('asks the database for a signed-in rider', async () => {
    const { garmin, rpc } = api({ user: { id: 'u1' } })
    expect(await garmin.status()).toEqual({ connected: true, permissions: ['HEALTH_EXPORT'], connectedAt: Date.parse('2026-12-13T05:25:45Z') })
    expect(rpc).toHaveBeenCalledWith('garmin_status')
  })
})
