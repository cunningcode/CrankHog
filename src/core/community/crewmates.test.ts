import { describe, expect, it } from 'vitest'
import { askable, askedWords, friendOffers } from './crewmates'

const m = (userId: string, name: string) => ({ userId, name })

describe('friendOffers', () => {
  it('leaves out this rider and their friends, and lists who asked first, then nobody, then those asked', () => {
    const mates = [m('me', 'You'), m('a', 'Zed'), m('b', 'Ann'), m('c', 'Cy'), m('d', 'Bo'), m('e', 'Di')]
    const friends = [
      { userId: 'a', direction: 'friend' as const },
      { userId: 'c', direction: 'outgoing' as const },
      { userId: 'e', direction: 'incoming' as const },
    ]
    expect(friendOffers(mates, friends, 'me').map((o) => [o.mate.name, o.way])).toEqual([
      ['Di', 'incoming'],
      ['Ann', 'none'],
      ['Bo', 'none'],
      ['Cy', 'outgoing'],
    ])
  })

  it('lists someone in two crews once', () => {
    expect(friendOffers([m('a', 'Ann'), m('a', 'Ann')], [], null)).toHaveLength(1)
  })

  it('asks everyone but those already asked', () => {
    const offers = friendOffers([m('a', 'Ann'), m('b', 'Bo'), m('c', 'Cy')], [{ userId: 'b', direction: 'outgoing' }, { userId: 'c', direction: 'incoming' }], null)
    expect(askable(offers).map((o) => o.mate.userId)).toEqual(['c', 'a'])
  })
})

describe('askedWords', () => {
  it('names the one rider asked', () => {
    expect(askedWords([{ name: 'Jax', result: 'requested' }])).toBe('Asked Jax. They’ll see it in their Community Inbox.')
    expect(askedWords([{ name: 'Jax', result: 'accepted' }])).toBe('You and Jax are friends now: they had already asked.')
    expect(askedWords([{ name: 'Jax', result: 'not_found' }])).toMatch(/aren’t in a crew with you/)
  })

  it('counts a whole crew asked, and names who it made friends at once', () => {
    expect(
      askedWords([
        { name: 'Ann', result: 'requested' },
        { name: 'Bo', result: 'requested' },
        { name: 'Cy', result: 'accepted' },
        { name: 'Di', result: 'accepted' },
      ]),
    ).toBe('Asked 2 crew-mates. They’ll see it in their Community Inbox. You’re friends with Cy and Di now: they all had already asked.')
  })

  it('says what went wrong for anyone it couldn’t ask', () => {
    expect(askedWords([{ name: 'Ann', result: 'requested' }, { name: 'Bo', result: 'blocked' }])).toBe(
      'Asked Ann. They’ll see it in their Community Inbox. You blocked Bo. Unblock them in Settings → Community first.',
    )
    expect(askedWords([{ name: 'Ann', result: 'already' }, { name: 'Bo', result: 'already' }])).toBe('You’re already friends with all of them.')
  })
})
