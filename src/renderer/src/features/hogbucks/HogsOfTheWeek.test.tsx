import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_CREW_HOGBUCKS, type CrewHogbucks } from '@core/hogbucks/crew-pot'

const ME = '00000000-0000-0000-0000-00000000000a'
const DANA = '00000000-0000-0000-0000-00000000000b'
const JAX = '00000000-0000-0000-0000-00000000000c'
const C1 = '10000000-0000-0000-0000-000000000001'
const C2 = '10000000-0000-0000-0000-000000000002'
const C3 = '10000000-0000-0000-0000-000000000003'
const crew = (id: string, name: string, myStatus: 'member' | 'invited' = 'member') => ({ id, name, owner: ME, journeyCourse: null, journeyStartedAt: null, myStatus, members: 3, invitedBy: null })
const state = {
  profile: { userId: ME, displayName: 'Ray', photo: null, ftpW: null, weightKg: null },
  friends: [{ userId: DANA, name: 'Dana', photo: null, ftpW: null, weightKg: null, direction: 'friend' }],
  crews: [crew(C1, 'Pork Chops'), crew(C2, 'Hill Hogs'), crew(C3, 'Brand new'), crew('10000000-0000-0000-0000-000000000009', 'Asked in', 'invited')],
}
const weeks: Record<string, CrewHogbucks> = {
  [C1]: { ...EMPTY_CREW_HOGBUCKS, pot: 900, hogWeek: { week: '2026-12-07', winners: [DANA, JAX] } },
  [C2]: { ...EMPTY_CREW_HOGBUCKS, hogWeek: { week: '2026-12-07', winners: [] } },
  [C3]: EMPTY_CREW_HOGBUCKS,
}
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }))
vi.mock('../../community/runtime', () => ({ useCommunity: <T,>(pick: (s: typeof state) => T) => pick(state) }))
vi.mock('../../community/client', () => ({ community: { crewmates: async () => [{ userId: JAX, name: 'Jax', photo: null, crewIds: [C1] }] } }))
const asked: string[] = []
vi.mock('../../hogbucks/client', () => ({
  hogbucksCloud: {
    crew: async (id: string) => {
      asked.push(id)
      return weeks[id]
    },
  },
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { HogsOfTheWeek } = await import('./HogsOfTheWeek')

afterEach(() => {
  cleanup()
  hogbucksStore.setState({ ...EMPTY }, true)
  asked.length = 0
})

describe('hog of the week on the boards', () => {
  it('stays away signed out', () => {
    render(<HogsOfTheWeek />)
    expect(screen.queryByTestId('hogs-of-the-week')).toBeNull()
    expect(asked).toEqual([])
  })

  it('crowns each crew’s hog by name, friend or crew-mate, never with a number', async () => {
    hogbucksStore.setState({ me: { startedAt: 0, balance: 1, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [1, 2, 3, 4, 5, 6, 7], ftpPerWatt: 10 } })
    render(<HogsOfTheWeek />)
    const list = screen.getByTestId('hogs-of-the-week')
    const rows = await within(list).findAllByRole('listitem')
    // only crews the rider is in
    expect(rows).toHaveLength(3)
    expect(await within(rows[0]!).findByText('Dana and Jax')).toBeTruthy()
    expect(rows[1]!.textContent).toMatch(/Hill Hogs.*Nobody took it last week/)
    expect(rows[2]!.textContent).toMatch(/Brand new.*The first comes the Wednesday after a week/)
    expect(asked.sort()).toEqual([C1, C2, C3].sort())
    // no zone minutes, no pot: names and the crown only
    expect(list.textContent).not.toMatch(/\d/)
  })
})
