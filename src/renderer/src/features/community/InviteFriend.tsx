// Bringing someone to CrankHog: one link to send, first on the Friends tab, and what it earns (*_friend_invites.sql).
// And the other end of it, a card for a new rider whose invite is still waiting for them.
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Check, Copy, QrCode, Share2, UserPlus, X } from 'lucide-react'
import { formatFriendCode } from '@core/community/boards'
import { inviteLink, inviteText } from '@core/community/friend-invite'
import { hogbucks } from '@core/hogbucks/ranks'
import { useCloud } from '../../cloud/runtime'
import { forgetInvite, pendingInvite } from '../../community/friend-invite'
import { useCommunity } from '../../community/runtime'
import { refreshInvites, useInvites } from '../../hogbucks/invites'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { isNative } from '../../platform/native'
import { Button } from '../../ui/Button'
import { track } from '../../usage/track'
import { HogCoin } from '../hogbucks/HogCoin'

/** Opens the device's share sheet with the invite. False where there's none to open. */
async function shareInvite(text: string, url: string): Promise<boolean> {
  if (isNative()) {
    const { Share } = await import('@capacitor/share')
    const can = await Share.canShare().then(
      (r) => r.value,
      () => false,
    )
    // closing it is the rider's choice, not a failure
    if (can) await Share.share({ text, url }).catch(() => undefined)
    return can
  }
  // a phone or tablet's browser; a computer copies, which is what's wanted there
  if (!navigator.share || !window.matchMedia('(pointer: coarse)').matches) return false
  try {
    await navigator.share({ text, url })
    return true
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError'
  }
}

export function InviteFriend() {
  const profile = useCommunity((s) => s.profile)
  const invites = useInvites()
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    void refreshInvites({ now: true }).then((paid) => (paid ? refreshHogbucks() : undefined))
  }, [])
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(t)
  }, [copied])

  const link = profile?.friendCode ? inviteLink(profile.friendCode) : null
  const text = inviteText(profile?.displayName ?? '')
  const copy = async () => {
    if (!link) return
    setMsg(null)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(`${text} ${link}`)
      setCopied(true)
      track('friends.invite', { how: 'copy' })
    } catch {
      setMsg(`Couldn’t copy it. Here’s the link: ${link}`)
    }
  }
  const send = async () => {
    if (!link) return
    if (await shareInvite(text, link)) track('friends.invite', { how: 'share' })
    else await copy()
  }
  const showQr = async () => {
    if (!link || qr) return setQr(null)
    const { default: QRCode } = await import('qrcode')
    setQr(await QRCode.toDataURL(link, { width: 440, margin: 2 }))
    track('friends.invite', { how: 'qr' })
  }

  const waiting = invites ? invites.joined - invites.trained : 0
  return (
    <section className="rounded-2xl border border-accent/40 bg-accent/5 p-5" aria-label="Invite a friend" data-testid="invite-friend">
      <h2 className="font-display text-xl font-bold">Invite a friend</h2>
      <p className="mt-1 max-w-prose text-sm text-ink-dim">Send them your link. They make a free account, and their request to be friends comes to your Inbox.</p>
      {invites && invites.invitePays > 0 && (
        <p className="mt-2 flex items-start gap-2 text-sm" data-testid="invite-pays">
          <HogCoin className="mt-0.5 size-4 shrink-0" />
          <span>
            You get <strong>{hogbucks(invites.invitePays)} Hogbucks</strong>
            {invites.invitedPays > 0 && <> and they get {hogbucks(invites.invitedPays)}</>}, once you’re friends and their first workout is in.
          </span>
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 pointer-coarse:[&_button]:min-h-11">
        <Button size="md" variant="primary" disabled={!link} onClick={() => void send()} data-testid="invite-send">
          {copied ? <Check className="size-4" /> : <Share2 className="size-4" />} {copied ? 'Invite copied' : 'Send invite'}
        </Button>
        <Button size="md" variant="ghost" disabled={!link} onClick={() => void copy()} data-testid="invite-copy">
          <Copy className="size-4" /> Copy
        </Button>
        <Button size="md" variant="ghost" disabled={!link} aria-expanded={!!qr} onClick={() => void showQr()} data-testid="invite-qr">
          <QrCode className="size-4" /> {qr ? 'Hide QR code' : 'Show QR code'}
        </Button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? 'The invite is copied: paste it in a message' : ''}
      </span>
      {msg && <p className="mt-2 select-text break-all text-sm text-ink-dim">{msg}</p>}
      {qr && (
        <div className="mt-4">
          <img src={qr} alt="A QR code of your invite link" className="size-52 rounded-xl bg-white" />
          <p className="mt-2 text-sm text-ink-dim">For someone who’s with you: they point their phone’s camera at it.</p>
        </div>
      )}
      {invites && invites.joined > 0 && (
        <p className="mt-3 text-sm text-ink-dim" data-testid="invite-count">
          {invites.joined} {invites.joined === 1 ? 'friend has' : 'friends have'} joined
          {waiting > 0 ? `, ${waiting} yet to do a first workout` : ''}
          {invites.earned > 0 ? `. ${hogbucks(invites.earned)} Hogbucks so far.` : '.'}
        </p>
      )}
      {profile?.friendCode && (
        <p className="mt-3 text-xs text-ink-dim">
          Already on CrankHog? Your friend code is{' '}
          <span className="select-text font-display text-sm font-bold tracking-wider text-ink" data-testid="friend-code">
            {formatFriendCode(profile.friendCode)}
          </span>
        </p>
      )}
    </section>
  )
}

/** For a rider who opened an invite and hasn't added the friend who sent it yet. */
export function WaitingInvite({ className = '' }: { className?: string }) {
  const [code, setCode] = useState(pendingInvite)
  const signedIn = useCloud((s) => s.status.signedIn)
  if (!code || !signedIn) return null
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-3 text-sm ${className}`} data-testid="waiting-invite">
      <UserPlus className="size-4 shrink-0 text-accent" />
      <span className="min-w-0 flex-1">A friend invited you to CrankHog. Add them to see each other’s training.</span>
      <Button asChild size="sm" variant="primary">
        <Link to="/community/add/$code" params={{ code }}>
          Add friend
        </Link>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Put the invite away"
        onClick={() => {
          forgetInvite()
          setCode(null)
        }}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}
