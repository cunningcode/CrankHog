import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { readFlair } from '@core/hogbucks/flair'

// Flair where friends see it: a gold name while it runs, a title under the name, a frame round the face. Friends'
// come from friends_now, crew-mates' with the crew's avatars, the rider's own from hogbucks_my_flair.
const { communityStore } = await import('../../community/runtime')
const { hogbucksStore } = await import('../../hogbucks/store')
const { noteFlair } = await import('../../hogbucks/flair')
const { GoldName, RiderTitle } = await import('./Flair')
const { RiderFace } = await import('../community/shared')

const ME = '00000000-0000-0000-0000-00000000000a'
const DANA = '00000000-0000-0000-0000-00000000000b'
const JAX = '00000000-0000-0000-0000-00000000000c'
const soon = new Date(Date.now() + 86_400_000).toISOString()
const gone = new Date(Date.now() - 1000).toISOString()

afterEach(() => cleanup())

describe('flair where friends see it', () => {
  it('puts a friend’s name in gold while it runs, and their title under it', () => {
    communityStore.setState({ now: [{ userId: DANA, status: null, ridingAt: null, hills: [], seenAt: null, watchOpen: false, flair: readFlair({ title: 'title-duke', gold: soon }) }] })
    render(
      <>
        <GoldName userId={DANA}>Dana</GoldName>
        <RiderTitle userId={DANA} />
      </>,
    )
    expect(screen.getByText('Dana').className).toContain('gold-name')
    expect(screen.getByTestId('rider-title').textContent).toBe('Duke of Zone 2')
  })

  it('leaves the name plain once the gold runs out, and anyone with no flair as they are', () => {
    communityStore.setState({ now: [{ userId: DANA, status: null, ridingAt: null, hills: [], seenAt: null, watchOpen: false, flair: readFlair({ gold: gone }) }] })
    render(
      <>
        <GoldName userId={DANA}>Dana</GoldName>
        <GoldName userId="00000000-0000-0000-0000-0000000000ff">Nobody</GoldName>
        <RiderTitle userId={DANA} />
      </>,
    )
    expect(screen.getByText('Dana').className).not.toContain('gold-name')
    expect(screen.getByText('Nobody').className).not.toContain('gold-name')
    expect(screen.queryByTestId('rider-title')).toBeNull()
  })

  it('shows a crew-mate’s from the crew page, and the rider’s own from theirs', () => {
    noteFlair([{ userId: JAX, flair: readFlair({ title: 'title-sir' }) }])
    communityStore.setState({ profile: { userId: ME, displayName: 'Ray', photo: null, ftpW: null, weightKg: null, friendCode: 'ABCDEFGH', shareRides: true, status: null } })
    hogbucksStore.setState({ flair: readFlair({ title: 'title-certified' }) })
    render(
      <>
        <RiderTitle userId={JAX} />
        <RiderTitle userId={ME} />
      </>,
    )
    expect(screen.getAllByTestId('rider-title').map((e) => e.textContent)).toEqual(['Sir Pedals-a-Lot', 'Certified Hog'])
  })

  it('frames a face round, only for a rider who wears a frame', () => {
    communityStore.setState({ now: [{ userId: DANA, status: null, ridingAt: null, hills: [], seenAt: null, watchOpen: false, flair: readFlair({ frame: 'frame-fire' }) }] })
    render(
      <>
        <RiderFace rider={{ userId: DANA, name: 'Dana', photo: null }} presence={false} />
        <RiderFace rider={{ userId: JAX, name: 'Jax', photo: null }} presence={false} />
      </>,
    )
    expect(screen.getAllByTestId('rider-frame')).toHaveLength(1)
    expect(document.querySelector('canvas[data-frame="fire"]')).not.toBeNull()
  })
})
