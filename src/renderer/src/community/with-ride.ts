// The feed with the ride the Inbox opened put in it (FeedTab's `focus`).
import type { Feed } from '@cloud/community'

/** The feed with one ride's card and its kudos, comments and reactions in it (in place of whatever the feed had of it). */
export function withRide(feed: Feed, one: Feed | null): Feed {
  const id = one?.activities[0]?.id
  if (!one || !id) return feed
  const others = <T extends { activityId: string }>(xs: T[]) => xs.filter((x) => x.activityId !== id)
  return {
    ...feed,
    activities: feed.activities.some((a) => a.id === id) ? feed.activities : [...feed.activities, ...one.activities],
    kudos: [...others(feed.kudos), ...one.kudos],
    comments: [...others(feed.comments), ...one.comments],
    reactions: [...others(feed.reactions), ...one.reactions],
  }
}
