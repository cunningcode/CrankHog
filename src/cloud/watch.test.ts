import { describe, expect, it, vi } from 'vitest'
import type { WatchHeard } from '@core/community/watch'
import { readSignal } from '@core/community/watch'
import { STANDS_EVENTS, WatchSessions, type WatchApi } from './watch'

const RIDER = '11111111-1111-4111-8111-111111111111'

/** A stand-in for the database and Realtime: joins answer when told, links count their closing. */
function fakeApi() {
  const links: { topic: string; closed: boolean }[] = []
  const joins: (() => void)[] = []
  const api = {
    join: vi.fn(
      () =>
        new Promise<{ topic: string; refused: null }>((resolve) => {
          joins.push(() => resolve({ topic: `watch:${RIDER}:${'a'.repeat(32)}`, refused: null }))
        }),
    ),
    here: vi.fn(async () => undefined),
    cheer: vi.fn(async () => 'cheer-id'),
    setRoom: vi.fn(async () => null),
    reset: vi.fn(async () => undefined),
    listen: vi.fn(async (topic: string) => {
      const link = { topic, closed: false, send: async () => undefined, close: async () => void (link.closed = true) }
      links.push(link)
      return link
    }),
  }
  return { api: api as unknown as WatchApi, raw: api, links, joins }
}

describe('watch sessions, one op at a time', () => {
  it('a Leave that comes while a Join waits closes what the Join opened', async () => {
    const { api, links, joins } = fakeApi()
    const heard: WatchHeard[] = []
    const s = new WatchSessions(() => api, (h) => heard.push(h))
    const join = s.run({ op: 'join', rider: RIDER })
    const leave = s.run({ op: 'leave' })
    // the database answers the join only now
    await vi.waitFor(() => expect(joins).toHaveLength(1))
    joins[0]!()
    await join
    await leave
    expect(links).toHaveLength(1)
    expect(links[0]!.closed).toBe(true)
  })

  it('two Joins never race: the first link is closed before the second opens', async () => {
    const { api, links, joins } = fakeApi()
    const s = new WatchSessions(() => api, () => undefined)
    const a = s.run({ op: 'join', rider: RIDER })
    const b = s.run({ op: 'join', rider: RIDER })
    await vi.waitFor(() => expect(joins).toHaveLength(1))
    joins[0]!()
    await a
    await vi.waitFor(() => expect(joins).toHaveLength(2))
    joins[1]!()
    await b
    expect(links.map((l) => l.closed)).toEqual([true, false])
  })

  it('sends a cheer only from a seat, and says why not', async () => {
    const { api, raw } = fakeApi()
    const s = new WatchSessions(() => api, () => undefined)
    await expect(s.run({ op: 'cheer', body: 'hi', emote: null })).rejects.toThrow(/not watching/)
    expect(raw.cheer).not.toHaveBeenCalled()
  })
})

describe('the stands', () => {
  it('listen for every send the database passes on there, a treat tossed to the pet too', () => {
    expect(STANDS_EVENTS).toContain('treat')
    const treat = readSignal('treat', { id: 'a1b2c3d4-0000-4000-8000-000000000000', from: RIDER, pet: 'goose', fed: 33 }, 'stands')
    expect(treat).toMatchObject({ kind: 'treat', pet: 'goose', fed: 33 })
  })
})
