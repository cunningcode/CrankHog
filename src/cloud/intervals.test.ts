import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { IntervalsAccountApi } from './intervals'

function api(answer: { data?: unknown; error?: unknown }) {
  const invoke = vi.fn(async () => ({ data: null, error: null, ...answer }))
  const client = { functions: { invoke }, rpc: async () => ({ data: [], error: null }) } as unknown as SupabaseClient
  return { api: new IntervalsAccountApi(client, async (p) => (await p).data), invoke }
}

describe('IntervalsAccountApi', () => {
  it('reads activities as the Mac does: Strava’s only counted, malformed ones dropped', async () => {
    const rows = [
      { id: 'i1', start_date_local: '2026-12-01T07:00:00', name: 'Run', type: 'Run', moving_time: 2400, source: 'UPLOAD' },
      { id: 's1', start_date_local: '2026-12-01T09:00:00', source: 'STRAVA' },
      { id: 'bad' },
    ]
    const { api: a, invoke } = api({ data: { rows } })
    const r = await a.activities('2026-11-01', '2026-12-01')
    expect(r.fromStrava).toBe(1)
    expect(r.activities.map((x) => [x.id, x.source])).toEqual([['i1', 'UPLOAD']])
    expect(invoke).toHaveBeenCalledWith('intervals-oauth', { body: { op: 'activities', oldest: '2026-11-01', newest: '2026-12-01' } })
  })

  it('reads a planned workout’s Zwift file, accents and all', async () => {
    const zwo = '<name>Côte</name>'
    const file = btoa(String.fromCharCode(...new TextEncoder().encode(zwo)))
    const { api: a } = api({ data: { rows: [{ id: 5, category: 'WORKOUT', start_date_local: '2026-12-01T00:00:00', name: 'Hills', type: 'Ride', workout_file_base64: file }] } })
    expect((await a.planned('2026-12-01', '2026-12-02'))[0]).toMatchObject({ id: '5', name: 'Hills', zwo })
  })

  it('passes on the server’s own words, and asks nothing for a range too long', async () => {
    const { api: a, invoke } = api({ error: { context: Response.json({ message: 'intervals.icu needs you to connect again' }, { status: 409 }) } })
    await expect(a.activities('2026-01-01', '2026-12-01')).rejects.toThrow(/92 days/)
    expect(invoke).not.toHaveBeenCalled()
    await expect(a.activities('2026-11-01', '2026-12-01')).rejects.toThrow('intervals.icu needs you to connect again.')
  })
})
