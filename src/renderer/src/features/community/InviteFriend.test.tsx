import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AddFriendResult } from '@core/community/crewmates'
import { forgetInvite, keepInvite, pendingInvite } from '../../community/friend-invite'

const addFriend = vi.fn<(who: string) => Promise<AddFriendResult>>()
const invites = vi.fn()
const toast = vi.fn()
let signedIn = true
let code = 'abcd-2345'
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ code }),
  Link: ({ to, params, children }: { to: string; params?: { code?: string }; children: React.ReactNode }) => <a href={to.replace('$code', params?.code ?? '')}>{children}</a>,
}))
vi.mock('../../community/client', () => ({ community: { addFriend: (w: string) => addFriend(w) } }))
vi.mock('../../community/runtime', () => ({
  refreshCommunity: async () => undefined,
  useCommunity: (pick: (s: unknown) => unknown) => pick({ profile: { friendCode: 'WXYZ6789', displayName: 'Will' } }),
}))
vi.mock('../../cloud/runtime', () => ({ useCloud: (pick: (s: unknown) => unknown) => pick({ status: { available: true, signedIn } }) }))
vi.mock('../../hogbucks/client', () => ({ hogbucksCloud: { invites: () => invites() } }))
vi.mock('../../hogbucks/runtime', () => ({ refreshHogbucks: async () => undefined }))
vi.mock('../../stores/ride', () => ({ pushToast: (t: unknown) => toast(t) }))
vi.mock('../../usage/track', () => ({ track: () => undefined }))
vi.mock('./TermsGate', () => ({ TermsGate: ({ children }: { children: React.ReactNode }) => children }))

const { InviteFriend, WaitingInvite } = await import('./InviteFriend')
const { AddFriendPage } = await import('./AddFriendPage')
const { clearInvites, refreshInvites } = await import('../../hogbucks/invites')

const some = { joined: 2, trained: 1, earned: 250, paid: 0, invitePays: 250, invitedPays: 100 }
beforeEach(() => {
  signedIn = true
  code = 'abcd-2345'
  forgetInvite()
  clearInvites()
  addFriend.mockReset()
  toast.mockReset()
  invites.mockReset().mockResolvedValue(some)
})
afterEach(cleanup)

describe('inviting a friend', () => {
  it('copies a message with the link, and says what it pays and who has come', async () => {
    const writeText = vi.fn(async (_: string) => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<InviteFriend />)
    fireEvent.click(screen.getByTestId('invite-send'))
    await screen.findByText('Invite copied')
    expect(writeText.mock.calls[0]![0]).toMatch(/^Will invited you.*#\/community\/add\/WXYZ-6789$/)
    expect((await screen.findByTestId('invite-pays')).textContent).toContain('250 Hogbucks')
    expect(screen.getByTestId('invite-count').textContent).toBe('2 friends have joined, 1 yet to do a first workout. 250 Hogbucks so far.')
  })

  it('promises no Hogbucks where the database has none for it yet', async () => {
    invites.mockRejectedValue(new Error('no such function'))
    render(<InviteFriend />)
    await waitFor(() => expect(invites).toHaveBeenCalled())
    expect(screen.queryByTestId('invite-pays')).toBeNull()
  })

  it('says so when one pays, and doesn’t ask at every sync', async () => {
    invites.mockResolvedValue({ ...some, paid: 250 })
    expect(await refreshInvites()).toBe(true)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: '250 Hogbucks for an invite' }))
    expect(await refreshInvites()).toBe(false)
    expect(invites).toHaveBeenCalledTimes(1)
  })
})

describe('opening an invite', () => {
  it('keeps it for someone new until they’ve signed in, then offers it on Home', () => {
    signedIn = false
    render(<AddFriendPage />)
    expect(screen.getByText('A friend invited you to CrankHog')).toBeTruthy()
    expect(addFriend).not.toHaveBeenCalled()
    cleanup()
    signedIn = true
    render(<WaitingInvite />)
    expect(screen.getByRole('link', { name: 'Add friend' }).getAttribute('href')).toBe('/community/add/ABCD2345')
    fireEvent.click(screen.getByRole('button', { name: 'Put the invite away' }))
    expect(screen.queryByTestId('waiting-invite')).toBeNull()
    expect(pendingInvite()).toBeNull()
  })

  it('adds them only when asked to, and is done with once it has', async () => {
    addFriend.mockResolvedValueOnce('no_profile').mockResolvedValueOnce('requested')
    render(<AddFriendPage />)
    expect(addFriend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('add-friend-confirm'))
    // a brand new profile takes a moment: the invite stays
    await screen.findByText(/Give it a moment/)
    expect(pendingInvite()).toBe('ABCD2345')
    fireEvent.click(screen.getByTestId('add-friend-confirm'))
    await screen.findByText('Request sent')
    expect(addFriend).toHaveBeenCalledWith('ABCD2345')
    expect(pendingInvite()).toBeNull()
  })

  it('says when a link isn’t whole, and forgets one after two weeks', () => {
    code = 'abc'
    render(<AddFriendPage />)
    expect(screen.getByText('That invite link isn’t whole')).toBeTruthy()
    keepInvite('ABCD2345', 0)
    expect(pendingInvite(13 * 86_400_000)).toBe('ABCD2345')
    expect(pendingInvite(15 * 86_400_000)).toBeNull()
  })
})
