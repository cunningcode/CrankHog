import { useMemo } from 'react'
import type { Rider } from '@core/community/boards'
import { presenceWords } from '@core/community/presence'
import { PersonaAvatar } from '../../coach/PersonaAvatar'
import { friendCoach } from '../../community/friend-coach'
import { useFriendCard } from '../../community/friend-weeks'
import { useFreshPresence } from '../../community/fresh-presence'
import { useCommunity } from '../../community/runtime'
import { usePresence } from '../../community/use-presence'
import { useFlair } from '../../hogbucks/flair'
import { cn } from '../../ui/cn'
import { friendLook } from '../../wardrobe/friend-look'
import { useWardrobe } from '../../wardrobe/store'
import { FrameRing } from '../hogbucks/Flair'
import { avatarHeadUrl } from '../home/avatar-head'
import { PresenceDot } from './Presence'

/** "Ray Fitzgerald" → "RF". */
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]!.toUpperCase())
    .join('') || '?'

type FaceSize = 'sm' | 'md' | 'lg'

/** The dot's size and place on each size of face. */
const DOT: Record<FaceSize, string> = { sm: 'size-2.5', md: 'size-3', lg: 'right-0.5 top-0.5 size-4' }

/**
 * A rider's face: their photo, else their avatar's (yours, or a friend's: nobody else's is given out), else their
 * initials. Given their `userId`, a
 * friend's face carries their dot wherever it is, green riding and blue on
 * CrankHog (friends_now has nobody else, so anyone else's face is just a
 * face). `presence={false}` leaves it off, for a page that shows it its own way.
 */
export function RiderFace({ rider, size = 'md', presence = true }: { rider: Pick<Rider, 'name' | 'photo'> & { userId?: string }; size?: FaceSize; presence?: boolean }) {
  // a frame from the shop, round the face wherever friends see it (core/hogbucks/flair.ts)
  const frame = useFlair(rider.userId).frame
  const avatar = useAvatarHead(rider.photo ? undefined : rider.userId)
  const disc = (
    <span data-rot-skip
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full border border-accent bg-panel-2 font-display font-bold text-ink',
        size === 'sm' ? 'size-7 text-[10px]' : size === 'lg' ? 'size-20 text-2xl' : 'size-10 text-sm',
      )}
      aria-hidden
    >
      {rider.photo ? <img src={rider.photo} alt="" className="size-full object-cover" /> : avatar ? <AvatarFace url={avatar} /> : initials(rider.name)}
    </span>
  )
  const face = frame ? (
    <span className="relative inline-flex shrink-0" data-testid="rider-frame">
      {disc}
      <FrameRing frame={frame} shape="round" />
    </span>
  ) : (
    disc
  )
  return presence && rider.userId ? (
    <FriendDot userId={rider.userId} size={size}>
      {face}
    </FriendDot>
  ) : (
    face
  )
}

/** The avatar's head and shoulders on the sky, as on Home's track. */
function AvatarFace({ url }: { url: string }) {
  return <img src={url} alt="" className="size-full bg-azure object-cover [image-rendering:pixelated]" data-testid="avatar-face" />
}

/** The picture of a rider's avatar for their face: your own as you're dressed now, or a friend's from their card; null for anyone else. */
function useAvatarHead(userId: string | undefined): string | null {
  const mine = useCommunity((s) => !!userId && s.profile?.userId === userId)
  const friend = useCommunity((s) => !!userId && s.friends.some((f) => f.userId === userId && f.direction === 'friend'))
  const card = useFriendCard(friend ? userId! : null)
  const own = useWardrobe((s) => (mine ? s.look : null))
  const look = useMemo(() => own ?? (card ? friendLook(card) : null), [own, card])
  return useMemo(() => (look ? avatarHeadUrl(look) : null), [look])
}

/** A face with its dot, named on hover and for screen readers; while a friend's face is up, their stamps are read every minute. */
function FriendDot({ userId, size, children }: { userId: string; size: FaceSize; children: React.ReactNode }) {
  const friend = useCommunity((s) => s.now.some((n) => n.userId === userId))
  useFreshPresence(friend)
  const p = usePresence(userId)
  // "Active 2 h ago" is for the Friends tab and a profile, in words; a face only says what's happening now
  const shown = p && p.kind !== 'seen' ? p : null
  const said = shown ? presenceWords(shown) : undefined
  return (
    <span className="relative inline-flex shrink-0" title={said}>
      {children}
      <PresenceDot p={shown} className={DOT[size]} />
      {said && <span className="sr-only">{said}</span>}
    </span>
  )
}

/** Average watts across a ride, as a small filled line. */
export function PowerSpark({ trace, className }: { trace: number[]; className?: string }) {
  const max = Math.max(...trace, 1)
  const w = 240
  const h = 40
  const step = trace.length > 1 ? w / (trace.length - 1) : w
  const pts = trace.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 2)).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={cn('h-10 w-full text-accent', className)} role="img" aria-label="Power across the ride">
      <polygon points={`0,${h} ${pts} ${w},${h}`} className="fill-current opacity-15" />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** A friendly empty state, with what to do about it. */
export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center">
      <div className="font-display text-xl font-bold">{title}</div>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-ink-dim">{children}</div>}
    </div>
  )
}

/** A friend's coach's face: their head or face, or a monogram where this build doesn't offer that coach. */
export function FriendCoachAvatar({ coach }: { coach: { id: string; name: string } }) {
  return <PersonaAvatar persona={friendCoach(coach).avatar} />
}

/** A number on a feed card. */
export function FeedStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div className="font-display text-lg font-bold tabular-nums">{value}</div>
    </div>
  )
}
