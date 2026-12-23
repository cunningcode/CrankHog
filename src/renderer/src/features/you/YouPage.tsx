import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { UserRound } from 'lucide-react'
import { useCloud } from '../../cloud/runtime'
import { useCommunity } from '../../community/runtime'
import { useRider } from '../../db/rider'
import { useWardrobe } from '../../wardrobe/store'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Segmented } from '../../ui/Segmented'
import { AccountDialog, TierBadge } from '../account/AccountButton'
import { useTier } from '../account/tier'
import { AvatarStage } from '../avatar/AvatarStage'
import { Profile } from '../community/RiderProfilePage'
import { RiderFace } from '../community/shared'
import { TermsGate } from '../community/TermsGate'
import { PiggyBank } from '../hogbucks/PiggyBank'
import { LockerView } from '../wardrobe/WardrobePage'
import { NameEditor, PhotoEditor } from './IdentityEditor'

// You: your own profile, as friends see it, and your piggy bank (Hogbucks), from your name at the foot of the
// sidebar (on a phone, in More). The Wardrobe and the shop are the Trough's, a tab of their own; `wardrobe` and `shop`
// are still read here so old links get there (the router sends them on). Signed out (or before the
// profile is up) the profile is your avatar, with the way to put it up for
// friends. The account itself is a button away.

/** `wardrobe` and `shop` are old links: the router sends them to the Locker and the Trough. */
export type YouTab = 'profile' | 'locker' | 'wardrobe' | 'hogbucks' | 'shop'

export function YouPage() {
  const search = useSearch({ from: '/you' })
  // anything but the Locker or the piggy bank is the profile
  const tab: 'profile' | 'locker' | 'hogbucks' = search.tab === 'locker' || search.tab === 'hogbucks' ? search.tab : 'profile'
  const fresh = useWardrobe((s) => s.fresh.length)
  const cloud = useCloud((s) => s.status.available)
  const navigate = useNavigate()
  const [account, setAccount] = useState(false)
  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 md:px-8" data-testid="you-page">
      {/* below the window's drag strip (AppShell), which would swallow the clicks */}
      <div className="flex flex-wrap items-center gap-3 pb-2 pt-6 md:pt-14">
        <Segmented<'profile' | 'locker' | 'hogbucks'>
          value={tab}
          onChange={(t) => void navigate({ to: '/you', search: { tab: t } })}
          options={[
            { value: 'profile', label: 'Profile' },
            // everything the rider has earned and bought, to wear and use (the Trough sells more)
            { value: 'locker', label: 'Locker', ...(fresh > 0 ? { dot: `${fresh} new` } : {}) },
            // Hogbucks live in the account: builds without a cloud project have none
            ...(cloud ? [{ value: 'hogbucks' as const, label: 'Piggy bank' }] : []),
          ]}
          ariaLabel="You"
        />
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAccount(true)} data-testid="you-account">
          <UserRound className="size-3.5" /> Account
        </Button>
      </div>
      {tab === 'locker' ? (
        <LockerView part={search.slot} onPart={(p) => void navigate({ to: '/you', search: { tab: 'locker', slot: p }, replace: true })} />
      ) : tab === 'hogbucks' ? (
        <PiggyBank />
      ) : (
        <MyProfile />
      )}
      <AccountDialog open={account} onOpenChange={setAccount} />
    </div>
  )
}

/**
 * Your Community profile; signed in but not loaded yet (or not loading: offline), saying so; signed out, your avatar
 * and the way to put it up for friends.
 */
function MyProfile() {
  const { view } = useSearch({ from: '/you' })
  const navigate = useNavigate()
  const signedIn = useCloud((s) => s.status.signedIn)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const loaded = useCommunity((s) => s.loaded)
  const error = useCommunity((s) => s.error)
  if (signedIn && me)
    return (
      <div className="max-w-5xl">
        <TermsGate>
          <Profile userId={me} embedded view={view ?? 'overview'} onView={(v) => void navigate({ to: '/you', search: { tab: 'profile', ...(v === 'activities' ? { view: v } : {}) }, replace: true })} />
        </TermsGate>
      </div>
    )
  if (signedIn && !loaded) return <div className="py-16 text-center text-sm text-ink-dim">Loading…</div>
  if (signedIn && error) return <LocalProfile note={`Your profile couldn’t load: ${error}`} />
  return <LocalProfile note={signedIn ? 'Your profile goes up for friends with your next sync. Come back in a minute.' : null} />
}

/** Your avatar, name and tier, with the way to sign in or the reason the profile isn't here (`note`). */
function LocalProfile({ note }: { note: string | null }) {
  const rider = useRider()
  const tier = useTier()
  const look = useWardrobe((s) => s.look)
  const available = useCloud((s) => s.status.available)
  const navigate = useNavigate()
  return (
    <Card className="mt-4 max-w-5xl overflow-hidden" data-testid="you-local">
      <div className="flex flex-col gap-5 p-5 md:flex-row md:items-start">
        <div className="w-full shrink-0 md:w-96 lg:w-[28rem]">
          <AvatarStage look={look} label="You" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <PhotoEditor>
              <RiderFace rider={{ name: rider.name ?? 'You', photo: rider.photo }} size="lg" presence={false} />
            </PhotoEditor>
            <NameEditor>{rider.name ?? 'You'}</NameEditor>
            <TierBadge tier={tier} />
          </div>
          {note ? (
            <p className="text-ink-dim">{note}</p>
          ) : (
            available && (
              <>
                <p className="text-ink-dim">Sign in for a profile your friends can see: your avatar, your totals and your medals, with waves, duels and crews in Community.</p>
                <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })}>
                  Sign in or sign up
                </Button>
              </>
            )
          )}
          <Button size="sm" variant="secondary" onClick={() => void navigate({ to: '/you', search: { tab: 'locker' } })}>
            Change your look
          </Button>
        </div>
      </div>
    </Card>
  )
}
