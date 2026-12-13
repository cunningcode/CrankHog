import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { toCloudError } from './api'
import { CHEER_REFUSED, CommunityApi, DUEL_REFUSED, GIFT_REFUSED } from './community'

/** A client whose inserts answer with `error`. */
function apiAnswering(error: { code: string; message: string } | null) {
  const row = { id: 'd1', challenger: 'me', opponent: 'bo', metric: 'distance', starts_at: '2026-12-07T00:00:00Z', ends_at: '2026-12-14T00:00:00Z', status: 'pending', created_at: '2026-12-08T00:00:00Z' }
  const answer = error ? { data: null, error } : { data: [row], error: null }
  // an insert is awaited as it is (cheers, gifts) or with .select() (duels)
  const inserted = () => Object.assign(Promise.resolve(answer), { select: async () => answer })
  const client = { from: () => ({ insert: inserted }) } as unknown as SupabaseClient
  const check = async <T,>(p: PromiseLike<{ data: T; error: unknown }>) => {
    const r = await p
    if (r.error) throw toCloudError(r.error)
    return r.data
  }
  return new CommunityApi(client, async () => 'me', check)
}

describe('starting a duel', () => {
  it('says why the database turned it down, never that the rider is signed out', async () => {
    const refused = apiAnswering({ code: '42501', message: 'new row violates row-level security policy for table "duels"' })
    await expect(refused.startDuel('bo', 'distance', 0, 1)).rejects.toThrow(DUEL_REFUSED)
    // one already there that week, as a database before the fixes migration says it
    const twice = apiAnswering({ code: '23505', message: 'duplicate key value violates unique constraint "duels_one_a_week"' })
    await expect(twice.startDuel('bo', 'distance', 0, 1)).rejects.toThrow(DUEL_REFUSED)
    // a newer database says which rule it was, and that comes through as it is
    const said = apiAnswering({ code: 'P0001', message: 'There’s a duel between you already.' })
    await expect(said.startDuel('bo', 'distance', 0, 1)).rejects.toThrow('There’s a duel between you already.')
    expect((await apiAnswering(null).startDuel('bo', 'distance', 0, 1)).id).toBe('d1')
  })
})

describe('sending a cheer or a workout', () => {
  it('says it didn’t go when the database’s rules turn it down, never that the rider is signed out', async () => {
    const refused = apiAnswering({ code: '42501', message: 'new row violates row-level security policy for table "cheers"' })
    await expect(refused.sendCheer('bo', '2027-04-24', null, 'Go')).rejects.toThrow(CHEER_REFUSED)
    await expect(refused.sendGift('bo', { v: 1 }, 'Tempo', null)).rejects.toThrow(GIFT_REFUSED)
    await expect(apiAnswering(null).sendCheer('bo', '2027-04-24', null, 'Go')).resolves.toBeUndefined()
  })
})

describe('the Garmin rows a switch reaches', () => {
  /** A client answering each table's query with what's given, however it's built up. */
  function apiWith(answers: Record<string, { data: unknown; error: unknown }>) {
    const chain = (answer: { data: unknown; error: unknown }): unknown => {
      const p = Promise.resolve(answer)
      const h: unknown = new Proxy(() => undefined, { get: (_, k) => (k === 'then' ? p.then.bind(p) : () => h) })
      return h
    }
    const client = { from: (t: string) => chain(answers[t] ?? { data: [], error: null }) } as unknown as SupabaseClient
    const check = async <T,>(p: PromiseLike<{ data: T; error: unknown }>) => {
      const r = await p
      if (r.error) throw toCloudError(r.error)
      return r.data
    }
    return new CommunityApi(client, async () => 'me', check)
  }
  const ride = { ride_id: 'garmin-1', garmin_shape: 0x1ff, streams_path: 'me/community/garmin-1.json.gz', avg_hr: 140 }

  it('lists rides and other sports with what they were made under', async () => {
    const api = apiWith({ activities: { data: [ride], error: null }, sport_shares: { data: [{ share_id: 'garmin-2', garmin_shape: null }], error: null } })
    expect(await api.garminRows()).toEqual([
      { id: 'garmin-1', shape: 0x1ff, copy: true, hr: true },
      { id: 'garmin-2', shape: null, copy: true, hr: false },
    ])
  })

  it('a database from before sport_shares has none, but any other failure is thrown, so nothing is taken for done', async () => {
    for (const code of ['42P01', 'PGRST205']) {
      const api = apiWith({ activities: { data: [ride], error: null }, sport_shares: { data: null, error: { code, message: 'no such table' } } })
      expect(await api.garminRows()).toHaveLength(1)
    }
    const blip = apiWith({ activities: { data: [ride], error: null }, sport_shares: { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } } })
    await expect(blip.garminRows()).rejects.toThrow()
    const down = apiWith({ activities: { data: [ride], error: null }, sport_shares: { data: null, error: { message: 'fetch failed' } } })
    await expect(down.garminRows()).rejects.toThrow()
    // taking them down too: a blip is never a success
    await expect(apiWith({ sport_shares: { data: null, error: { code: '57014', message: 'timeout' } } }).dropGarminCopies(['garmin-2'], 0x1ff, false)).rejects.toThrow()
  })
})
