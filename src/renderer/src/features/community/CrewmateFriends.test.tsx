import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AddFriendResult } from '@core/community/crewmates'
import type { Crewmate, FriendRow } from '@cloud/community'

const askCrewmate = vi.fn<(id: string) => Promise<AddFriendResult>>()
const crewmates = vi.fn<() => Promise<Crewmate[]>>()
const refreshCommunity = vi.fn(async () => undefined)
let state: { profile: { userId: string } | null; friends: FriendRow[]; crews: { id: string; name: string; myStatus: 'member' | 'invited' }[] }
vi.mock('../../community/client', () => ({ community: { askCrewmate: (id: string) => askCrewmate(id), crewmates: () => crewmates(), riderAvatar: async () => null } }))
vi.mock('../../community/runtime', () => ({
  refreshCommunity: () => refreshCommunity(),
  // nobody's on CrankHog: the faces' presence dots read friends_now's stamps
  useCommunity: <T,>(pick: (s: typeof state & { now: [] }) => T) => pick({ ...state, now: [] }),
}))

const { CrewFriends, CrewmatesSection } = await import('./CrewmateFriends')
const { useAskCrewmates } = await import('../../community/ask-crewmates')

const friend = (userId: string, direction: FriendRow['direction']): FriendRow => ({ userId, name: userId, photo: null, ftpW: null, weightKg: null, direction, since: 0 })
const mate = (userId: string, name: string) => ({ userId, name, photo: null })

function CrewList({ mates }: { mates: { userId: string; name: string; photo: null }[] }) {
  const asking = useAskCrewmates()
  return <CrewFriends mates={mates} me="me" asking={asking} />
}

afterEach(() => {
  cleanup()
  askCrewmate.mockReset()
  crewmates.mockReset()
  refreshCommunity.mockClear()
})

describe('the crew page’s crew-mates who aren’t friends yet', () => {
  it('offers each by where things stand, and asks all but those already asked', async () => {
    state = { profile: { userId: 'me' }, friends: [friend('jo', 'friend'), friend('cy', 'outgoing'), friend('di', 'incoming')], crews: [] }
    askCrewmate.mockImplementation(async (id) => (id === 'di' ? 'accepted' : 'requested'))
    render(<CrewList mates={[mate('me', 'Ray'), mate('jo', 'Jo'), mate('ann', 'Ann'), mate('cy', 'Cy'), mate('di', 'Di')]} />)
    const rows = screen.getAllByTestId('crewmate-offer')
    expect(rows.map((r) => r.textContent)).toEqual(['DDiAsked to be your friendAccept', 'AAnnAdd friend', 'CCyAsked'])
    fireEvent.click(screen.getByTestId('add-all-crewmates'))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Asked Ann. They’ll see it in their Community Inbox. You’re friends with Di now: they had already asked.'))
    expect(askCrewmate.mock.calls.map((c) => c[0])).toEqual(['di', 'ann'])
    expect(refreshCommunity).toHaveBeenCalled()
  })

  it('shows nothing when everyone in the crew is a friend', () => {
    state = { profile: { userId: 'me' }, friends: [friend('jo', 'friend')], crews: [] }
    render(<CrewList mates={[mate('me', 'Ray'), mate('jo', 'Jo')]} />)
    expect(screen.queryByTestId('crew-friends')).toBeNull()
  })

  it('says why one couldn’t be asked', async () => {
    state = { profile: { userId: 'me' }, friends: [], crews: [] }
    askCrewmate.mockRejectedValueOnce(new Error('That’s a lot of friend requests for one day. Try again tomorrow.'))
    render(<CrewList mates={[mate('ann', 'Ann')]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add Ann as a friend' }))
    expect(await screen.findByText('That’s a lot of friend requests for one day. Try again tomorrow.')).toBeTruthy()
  })
})

describe('the Friends tab’s crew-mates', () => {
  it('lists them with the crews they share, and looks again after asking', async () => {
    state = { profile: { userId: 'me' }, friends: [], crews: [{ id: 'c1', name: 'Tri Hogs', myStatus: 'member' }, { id: 'c2', name: 'Sunday crew', myStatus: 'member' }] }
    crewmates.mockResolvedValueOnce([{ ...mate('ann', 'Ann'), crewIds: ['c1'] }, { ...mate('bo', 'Bo'), crewIds: ['c1', 'c2'] }]).mockResolvedValueOnce([{ ...mate('bo', 'Bo'), crewIds: ['c1', 'c2'] }])
    askCrewmate.mockResolvedValue('requested')
    render(<CrewmatesSection />)
    const list = await screen.findByTestId('crewmates')
    expect(within(list).getByText('In Tri Hogs')).toBeTruthy()
    expect(within(list).getByText('In Tri Hogs and Sunday crew')).toBeTruthy()
    fireEvent.click(within(list).getByRole('button', { name: 'Add Ann as a friend' }))
    await waitFor(() => expect(crewmates).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('In Tri Hogs')).toBeNull())
    expect(screen.getByRole('status').textContent).toBe('Asked Ann. They’ll see it in their Community Inbox.')
  })

  it('shows nothing without crew-mates to add, or on a database that can’t list them', async () => {
    state = { profile: { userId: 'me' }, friends: [], crews: [] }
    crewmates.mockRejectedValueOnce(new Error('Could not find the function public.my_crewmates'))
    const { container } = render(<CrewmatesSection />)
    await waitFor(() => expect(crewmates).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })
})
