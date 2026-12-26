import { describe, expect, it } from 'vitest'
import type { Feed } from '@cloud/community'
import type { FeedActivity } from '@core/community/activity'
import { withRide } from './with-ride'

const act = (id: string) => ({ id }) as FeedActivity
const feed = (ids: string[], social: string[]): Feed => ({
  activities: ids.map(act),
  kudos: social.map((a) => ({ activityId: a, userId: 'jax' })),
  comments: social.map((a) => ({ id: `c-${a}`, activityId: a, userId: 'jax', body: 'old', at: 0 })),
  reactions: [],
  sports: [],
  before: null,
})

describe('withRide', () => {
  it('adds a ride older than the feed’s page, with its kudos and comments', () => {
    const out = withRide(feed(['a', 'b'], ['a']), feed(['z'], ['z']))
    expect(out.activities.map((a) => a.id)).toEqual(['a', 'b', 'z'])
    expect(out.kudos.map((k) => k.activityId)).toEqual(['a', 'z'])
  })

  it('keeps a ride the page has where it is, with what was just read of it in place of the page’s', () => {
    const fresh = feed(['a'], ['a'])
    fresh.comments[0]!.body = 'new'
    const out = withRide(feed(['a', 'b'], ['a', 'b']), fresh)
    expect(out.activities.map((a) => a.id)).toEqual(['a', 'b'])
    expect(out.comments.map((c) => [c.activityId, c.body])).toEqual([
      ['b', 'old'],
      ['a', 'new'],
    ])
  })

  it('leaves the feed as it is when the ride is gone', () => {
    const f = feed(['a'], ['a'])
    expect(withRide(f, null)).toBe(f)
    expect(withRide(f, feed([], []))).toBe(f)
  })
})
