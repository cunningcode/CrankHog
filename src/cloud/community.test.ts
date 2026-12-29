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

describe('a rider’s activities, for their profile', () => {
  /** A client answering each table with what's given, writing down how each query was built. */
  function recording(answers: Record<string, { data: unknown; error: unknown }>, me = 'me') {
    const calls: Record<string, [string, unknown[]][]> = {}
    const chain = (table: string, answer: { data: unknown; error: unknown }): unknown => {
      const p = Promise.resolve(answer)
      const h: unknown = new Proxy(() => undefined, {
        get: (_, k) =>
          k === 'then'
            ? p.then.bind(p)
            : (...args: unknown[]) => {
                ;(calls[table] ??= []).push([String(k), args])
                return h
              },
      })
      return h
    }
    const client = { from: (t: string) => chain(t, answers[t] ?? { data: [], error: null }) } as unknown as SupabaseClient
    const check = async <T,>(p: PromiseLike<{ data: T; error: unknown }>) => {
      const r = await p
      if (r.error) throw toCloudError(r.error)
      return r.data
    }
    return { api: new CommunityApi(client, async () => me, check), calls }
  }
  const row = (id: string, t: string, over: Record<string, unknown> = {}) => ({
    id,
    user_id: '11111111-1111-4111-8111-111111111111',
    ride_id: `r-${id}`,
    started_at: t,
    name: 'Tempo',
    kind: 'ride',
    moving_s: 3600,
    distance_m: 30_000,
    climb_m: 200,
    kj: 700,
    tss: 70,
    avg_power: 190,
    np: 200,
    avg_hr: null,
    ftp_w: null,
    weight_kg: null,
    power_trace: null,
    has_detail: true,
    streams_path: null,
    extras: null,
    ...over,
  })
  const run = { id: 's1', user_id: '11111111-1111-4111-8111-111111111111', share_id: 'garmin-1', started_at: '2026-12-08T07:00:00Z', name: 'Run · Garmin Forerunner 265', sport: 'run', moving_s: 1800, distance_m: 6000, climb_m: 40, path: 'x/community/garmin-1.json.gz' }
  const friend = '11111111-1111-4111-8111-111111111111'

  it('lists rides and other sports together, newest first, with kudos and comments on the rides', async () => {
    const { api, calls } = recording({
      activities: { data: [row('a2', '2026-12-09T08:00:00Z'), row('a1', '2026-12-01T08:00:00Z', { kind: 'garmin', name: 'Ride · Garmin Edge 840', streams_path: 'x/community/garmin-2.json.gz' })], error: null },
      sport_shares: { data: [run], error: null },
      kudos: { data: [{ activity_id: 'a2' }, { activity_id: 'a2' }], error: null },
      comments: { data: [{ activity_id: 'a2' }], error: null },
    })
    const page = await api.riderActivities(friend, 'all', 30)
    expect(page.items.map((x) => x.key)).toEqual(['ride:a2', 'sport:s1', 'ride:a1'])
    expect(page.items[0]).toMatchObject({ kudos: 2, comments: 1, page: { to: 'ride', activityId: 'a2' } })
    expect(page.items[1]).toMatchObject({ name: 'Run', credit: 'Garmin Forerunner 265' })
    expect(page.items[2]).toMatchObject({ name: 'Ride', credit: 'Garmin Edge 840', page: { to: 'garmin', activityId: 'a1', sport: false } })
    expect(page.before).toBeNull()
    // one rider's, each table asked for a page and one more
    expect(calls.activities).toContainEqual(['eq', ['user_id', friend]])
    expect(calls.activities).toContainEqual(['limit', [31]])
    expect(calls.sport_shares).toContainEqual(['eq', ['user_id', friend]])
    expect(calls.kudos).toContainEqual(['in', ['activity_id', ['a2', 'a1']]])
  })

  it('the feed has every sport in one list, a page at a time, with kudos asked only for rides', async () => {
    const both = {
      activities: { data: [row('a3', '2026-12-10T08:00:00Z'), row('a2', '2026-12-09T08:00:00Z'), row('a1', '2026-12-01T08:00:00Z')], error: null },
      sport_shares: { data: [{ ...run, started_at: '2026-12-09T20:00:00Z' }, { ...run, id: 's0', started_at: '2026-12-02T07:00:00Z' }], error: null },
    }
    const { api, calls } = recording(both)
    const page = await api.feed(3)
    expect(page.activities.map((a) => a.id)).toEqual(['a3', 'a2'])
    expect(page.sports.map((s) => s.id)).toEqual(['s1'])
    // the next page starts where this one stopped, so the run on the 2nd is on it
    expect(page.before).toBe(Date.parse('2026-12-09T08:00:00Z'))
    expect(calls.kudos).toContainEqual(['in', ['activity_id', ['a3', 'a2']]])
    expect(calls.sport_shares).toContainEqual(['limit', [4]])
    expect((await recording(both).api.feed(30)).before).toBeNull()
  })

  it('gives runs and gym sessions their kudos, reactions and comments, in tables of their own', async () => {
    const { api, calls } = recording({
      activities: { data: [], error: null },
      sport_shares: { data: [run], error: null },
      sport_kudos: { data: [{ sport_id: 's1', user_id: 'jax', kind: 'kudos' }, { sport_id: 's1', user_id: 'jax', kind: 'fire' }], error: null },
      comments: { data: [{ id: 'c1', sport_id: 's1', user_id: 'jax', body: 'Nice', created_at: '2026-12-10T09:00:00Z' }], error: null },
    })
    const feed = await api.feed(30)
    expect(feed.kudos).toEqual([{ activityId: 's1', userId: 'jax' }])
    expect(feed.reactions).toEqual([{ activityId: 's1', userId: 'jax', kind: 'fire' }])
    expect(feed.comments).toMatchObject([{ id: 'c1', activityId: 's1', body: 'Nice' }])
    expect(calls.kudos).toBeUndefined()
    await api.kudos('s1', true, 'sport')
    expect(calls.sport_kudos).toContainEqual(['upsert', [{ sport_id: 's1', user_id: 'me', kind: 'kudos' }, { onConflict: 'sport_id,user_id,kind', ignoreDuplicates: true }]])
    await api.react('s1', 'hog', false, 'sport')
    expect(calls.sport_kudos).toContainEqual(['eq', ['kind', 'hog']])
    expect(calls.kudos).toBeUndefined()
  })

  it('still gives the feed on a database from before other sports could have any', async () => {
    const missing = { data: null, error: { code: '42P01', message: 'no such table' } }
    const { api } = recording({ activities: { data: [], error: null }, sport_shares: { data: [run], error: null }, sport_kudos: missing, comments: { data: null, error: { code: '42703', message: 'no such column' } } })
    expect(await api.feed(30)).toMatchObject({ sports: [{ id: 's1' }], kudos: [], comments: [], reactions: [] })
  })

  it('the feed is the rides alone on a database from before sport_shares', async () => {
    const { api } = recording({ activities: { data: [row('a2', '2026-12-09T08:00:00Z')], error: null }, sport_shares: { data: null, error: { code: '42P01', message: 'no such table' } } })
    expect(await api.feed(30)).toMatchObject({ activities: [{ id: 'a2' }], sports: [], before: null })
  })

  it('leaves out only the totals the rider keeps off their list', async () => {
    const all = recording({})
    await all.api.riderActivities(friend, 'ride', 30)
    expect(all.calls.activities?.some(([m]) => m === 'not')).toBe(false)
    const some = recording({})
    await some.api.riderActivities(friend, 'ride', 30, undefined, ['synced'])
    expect(some.calls.activities).toContainEqual(['not', ['kind', 'in', '(synced)']])
  })

  it('lists totals with no page or kudos, and asks about kudos only on rides with a card', async () => {
    const { api, calls } = recording({ activities: { data: [row('a2', '2026-12-09T08:00:00Z'), row('a1', '2026-12-01T08:00:00Z', { kind: 'synced', name: 'Gravel ride', ride_id: 'synced-1' })], error: null } })
    const page = await api.riderActivities(friend, 'ride', 30)
    expect(page.items[1]).toMatchObject({ name: 'Gravel ride', totalsOnly: true, page: null, kudos: null })
    expect(calls.kudos).toContainEqual(['in', ['activity_id', ['a2']]])
  })

  it('reads only the table a sport is in, from the cursor on', async () => {
    const before = Date.UTC(2026, 10, 1)
    const swims = recording({})
    await swims.api.riderActivities(friend, 'swim', 30, before)
    expect(swims.calls.activities).toBeUndefined()
    expect(swims.calls.sport_shares).toContainEqual(['eq', ['sport', 'swim']])
    expect(swims.calls.sport_shares).toContainEqual(['lt', ['started_at', new Date(before).toISOString()]])
    const rides = recording({})
    await rides.api.riderActivities(friend, 'ride', 30, before)
    expect(rides.calls.sport_shares).toBeUndefined()
    expect(rides.calls.activities).toContainEqual(['lt', ['started_at', new Date(before).toISOString()]])
  })

  it('opens the rider’s own rides in History', async () => {
    const { api } = recording({ activities: { data: [row('a2', '2026-12-09T08:00:00Z')], error: null } }, friend)
    expect((await api.riderActivities(friend, 'ride', 30)).items[0]!.page).toEqual({ to: 'history', rideId: 'r-a2' })
  })

  it('a database from before sport_shares lists the rides', async () => {
    const { api } = recording({ activities: { data: [row('a2', '2026-12-09T08:00:00Z')], error: null }, sport_shares: { data: null, error: { code: '42P01', message: 'no such table' } } })
    expect((await api.riderActivities(friend, 'all', 30)).items).toHaveLength(1)
  })
})
