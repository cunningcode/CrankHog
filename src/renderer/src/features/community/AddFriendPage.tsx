// Where a rider's invite link lands (/community/add/<code>, core/community/friend-invite.ts). The code is kept first,
// since someone new signs in and meets the terms before they can use it, then they say whether to add the friend: a
// link opened by accident never asks anyone by itself, and the rider who sent it still says yes in their Inbox.
import { useEffect, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { UserPlus } from 'lucide-react'
import { friendCode } from '@core/community/friend-invite'
import type { AddFriendResult } from '@core/community/crewmates'
import { useCloud } from '../../cloud/runtime'
import { community } from '../../community/client'
import { forgetInvite, keepInvite } from '../../community/friend-invite'
import { refreshCommunity } from '../../community/runtime'
import { Button } from '../../ui/Button'
import { Empty } from './shared'
import { ADD_FRIEND_SAID } from './add-friend-words'
import { TermsGate } from './TermsGate'

export function AddFriendPage() {
  const code = friendCode(useParams({ from: '/community/add/$code' }).code)
  const status = useCloud((s) => s.status)
  useEffect(() => {
    if (code) keepInvite(code)
  }, [code])
  // the cloud's first answer takes a moment; one that never comes says so
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 8000)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-12 md:px-8 md:pt-14" data-testid="add-friend-page">
      {!code ? (
        <Empty title="That invite link isn’t whole">Ask your friend to send it again, or for their friend code.</Empty>
      ) : !status.available ? (
        waited ? (
          <Empty title="Couldn’t reach CrankHog’s cloud">Check the connection and open the link again.</Empty>
        ) : (
          <div className="py-16 text-center text-sm text-ink-dim">Loading…</div>
        )
      ) : !status.signedIn ? (
        <Empty title="A friend invited you to CrankHog">
          CrankHog is a free training app for riding, running, swimming and the gym. Make an account with your email, and you can add your friend and see each other’s training.
          <div className="mt-4">
            <Button asChild size="md" variant="primary">
              <Link to="/settings" search={{ tab: 'account' }}>
                Make a free account
              </Link>
            </Button>
          </div>
          <p className="mt-3">Already have one? Sign in there. Your invite waits for you on Home.</p>
        </Empty>
      ) : (
        <TermsGate>
          <Add code={code} />
        </TermsGate>
      )}
    </div>
  )
}

function Add({ code }: { code: string }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<AddFriendResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const add = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await community.addFriend(code)
      setResult(r)
      // a profile still on its way up is asked again; anything else is the end of the invite
      if (r !== 'no_profile') forgetInvite()
      void refreshCommunity()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  if (result && result !== 'no_profile') {
    const good = result === 'requested' || result === 'accepted' || result === 'pending' || result === 'already'
    return (
      <Empty title={result === 'requested' ? 'Request sent' : result === 'accepted' || result === 'already' ? 'You’re friends' : good ? 'Already asked' : 'Couldn’t add them'}>
        {result === 'requested' ? 'Once they say yes, you see each other’s training.' : ADD_FRIEND_SAID[result]}
        <div className="mt-4">
          <Button asChild size="md" variant="primary">
            <Link to="/">Go to Home</Link>
          </Button>
        </div>
      </Empty>
    )
  }
  return (
    <Empty title="Add the friend who invited you?">
      They’ll see your name and photo, and once they say yes you see each other’s training. You choose what friends see in Settings → Community.
      <div className="mt-4">
        <Button size="md" variant="primary" className="pointer-coarse:min-h-11" disabled={busy} onClick={() => void add()} data-testid="add-friend-confirm">
          <UserPlus className="size-4" /> Add friend
        </Button>
      </div>
      {(error || result) && (
        <p className="mt-3" role="status">
          {error ?? ADD_FRIEND_SAID.no_profile}
        </p>
      )}
    </Empty>
  )
}
