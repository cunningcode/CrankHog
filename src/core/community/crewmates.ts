// Crew-mates becoming friends (*_crew_friends.sql): anyone in a crew asks anyone
// else in it with one tap, no email or friend code. Who to offer, in what
// order, and what to say once asked.

/** What add_friend and ask_crewmate answer. */
export type AddFriendResult = 'requested' | 'accepted' | 'pending' | 'already' | 'self' | 'not_found' | 'no_profile' | 'blocked' | 'banned'

/** Where this rider stands with a crew-mate who isn't a friend: they asked, this rider asked, or neither. */
export type FriendWay = 'incoming' | 'outgoing' | 'none'

export interface FriendOffer<M> {
  mate: M
  way: FriendWay
}

const ORDER: Record<FriendWay, number> = { incoming: 0, none: 1, outgoing: 2 }

/**
 * The crew-mates to offer as friends: everyone but this rider and their
 * friends, those who already asked first (one tap makes it), then those
 * nobody has asked, then those this rider has asked, each by name.
 */
export function friendOffers<M extends { userId: string; name: string }>(
  mates: readonly M[],
  friends: readonly { userId: string; direction: 'friend' | 'incoming' | 'outgoing' }[],
  me: string | null,
): FriendOffer<M>[] {
  const way = new Map(friends.map((f) => [f.userId, f.direction]))
  const seen = new Set<string>()
  const out: FriendOffer<M>[] = []
  for (const mate of mates) {
    if (mate.userId === me || seen.has(mate.userId)) continue
    seen.add(mate.userId)
    const d = way.get(mate.userId)
    if (d === 'friend') continue
    out.push({ mate, way: d ?? 'none' })
  }
  return out.sort((a, b) => ORDER[a.way] - ORDER[b.way] || a.mate.name.localeCompare(b.mate.name))
}

/** Those one tap of "Add all" would ask or say yes to. */
export const askable = <M>(offers: readonly FriendOffer<M>[]): FriendOffer<M>[] => offers.filter((o) => o.way !== 'outgoing')

const list = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** One rider's answer said plainly, by name. */
function oneSaid(name: string, r: AddFriendResult): string {
  switch (r) {
    case 'requested':
      return `Asked ${name}. They’ll see it in their Community Inbox.`
    case 'accepted':
      return `You and ${name} are friends now: they had already asked.`
    case 'pending':
      return `You’ve already asked ${name}. It’s up to them now.`
    case 'already':
      return `You and ${name} are already friends.`
    case 'self':
      return 'That’s you.'
    case 'not_found':
      return `Couldn’t ask ${name}: they aren’t in a crew with you any more.`
    case 'no_profile':
      return 'Give it a moment: your profile is still on its way up. Try again shortly.'
    case 'blocked':
      return `You blocked ${name}. Unblock them in Settings → Community first.`
    case 'banned':
      return 'Your Community account was closed for breaking the Community terms.'
  }
}

/** What to say after asking one or more crew-mates. */
export function askedWords(results: readonly { name: string; result: AddFriendResult }[]): string {
  if (results.length === 0) return ''
  if (results.length === 1) return oneSaid(results[0]!.name, results[0]!.result)
  const by = (r: AddFriendResult) => results.filter((x) => x.result === r).map((x) => x.name)
  const asked = [...by('requested'), ...by('pending')]
  const made = by('accepted')
  const parts: string[] = []
  if (asked.length > 0) parts.push(`Asked ${asked.length === 1 ? asked[0] : `${asked.length} crew-mates`}. They’ll see it in their Community Inbox.`)
  if (made.length > 0) parts.push(`You’re friends with ${list(made)} now: ${made.length === 1 ? 'they' : 'they all'} had already asked.`)
  const other = results.find((x) => !['requested', 'pending', 'accepted', 'already'].includes(x.result))
  if (other) parts.push(oneSaid(other.name, other.result))
  return parts.join(' ') || 'You’re already friends with all of them.'
}
