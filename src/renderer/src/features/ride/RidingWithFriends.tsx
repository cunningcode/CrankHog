// Ride with friends (community/ride-with-friends.ts) on the Ride page and a workout's dialog: before the ride, who's
// out riding with friends now and a switch for this ride, on unless the rider turns it off (`RideWithFriendsLine`, Ray's
// pick, December 2026: "Will, Sam and Jo are riding now"); during it, who's out riding too, in words
// (`RidingWithFriends`): the Pixel Road and 3D draw them beside the rider, the flat map doesn't, and a screen reader reads
// this. Both show only while Settings → Community lets rides go out with friends.
import { useEffect, useState } from 'react'
import { Shield, Users } from 'lucide-react'
import { agreedToTerms } from '@core/community/safety'
import { firstName, friendTag, outLineWords, wattsShared, type FriendOut } from '@core/community/ride-with-friends'
import { daresOpen } from '@core/hogbucks/dares'
import { useCloud } from '../../cloud/runtime'
import { community } from '../../community/client'
import { setWithFriends, useRideWithFriends } from '../../community/ride-with-friends'
import { useCommunity } from '../../community/runtime'
import { dareModeHere } from '../../hogbucks/dares-shown'
import { setShield, useShield } from '../../hogbucks/shield'
import { useRide } from '../../stores/ride'
import { windowShown } from '../../stores/window-shown'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { Switch } from '../../ui/form'
import { RiderFace } from '../community/shared'

/** How often the line before a ride asks who's out, ms. */
const OUT_EVERY_MS = 15_000
/** Faces shown before the names say the rest. */
const FACES = 3

/** Whether Settings → Community lets rides go out with friends (signed in, the switch on, rides shared, the terms agreed). */
function useOffered(): boolean {
  const signedIn = useCloud((s) => s.status.signedIn)
  const c = useSettings((s) => s.community)
  return signedIn && c.rideWithFriends.on && c.shareRides && !c.sharingPaused && agreedToTerms(c)
}

/**
 * Friends out riding with friends now, read every OUT_EVERY_MS while `on` and someone can see the window (null until
 * the first answer, and again once it's off, so another account signing in never sees the last one's friends).
 */
function useFriendsOut(on: boolean): FriendOut[] | null {
  const [out, setOut] = useState<FriendOut[] | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    const read = () => {
      if (!windowShown() || document.hidden) return
      void community
        .friendsRidingWithFriends()
        .then((f) => live && setOut(f))
        .catch(() => undefined)
    }
    read()
    const timer = setInterval(read, OUT_EVERY_MS)
    // back on screen: at once, rather than up to a whole wait later
    document.addEventListener('visibilitychange', read)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
      setOut(null)
    }
  }, [on])
  return out
}

/**
 * Before the ride (the Ride page's picker, the free ride's screen until it records, a workout's dialog): the friends out
 * riding now, by face and first name, and this ride's switch, and under it the shield (Ray, December 2026: beside the
 * start, on the same card). Each shows only where Settings → Community allows it; nothing while Settings → Community has it off.
 */
export function RideWithFriendsLine({ className }: { className?: string }) {
  const friends = useOffered()
  const shield = useShieldOffered()
  if (!friends && !shield) return null
  return (
    <div className={cn('divide-y divide-line rounded-2xl border border-line bg-panel px-5 text-sm', className)}>
      {friends && <WhoIsOut />}
      {shield && <ShieldRow />}
    </div>
  )
}

/** Whether friends could send this ride anything that changes the resistance: they may watch it, and Settings takes dares. */
function useShieldOffered(): boolean {
  const signedIn = useCloud((s) => s.status.signedIn)
  const c = useSettings((s) => s.community)
  return signedIn && c.watch.on && c.shareRides && !c.sharingPaused && agreedToTerms(c) && daresOpen(dareModeHere(c.watchers.dares))
}

/** The shield for the ride about to start (hogbucks/shield.ts): off unless the rider puts it up, here or during the ride. */
function ShieldRow() {
  const on = useShield()
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="shield-line">
      <Shield className={cn('size-5 shrink-0', on ? 'text-accent' : 'text-ink-faint')} aria-hidden />
      <span className="min-w-0 flex-1 basis-60">
        <span className="block font-semibold text-ink">{on ? 'Shield on' : 'Shield off'}</span>
        <span className="block text-ink-dim">
          {on ? 'Friends watching can’t change your resistance: no dares, boars or tailwinds.' : 'Friends watching can send anything: dares, boars and tailwinds too.'} You can switch it during the ride.
        </span>
      </span>
      <div className="-mt-2 shrink-0" data-testid="shield-switch">
        <Switch checked={on} onChange={setShield} label="Shield" />
      </div>
    </div>
  )
}

/** The friends out now, and this ride's Ride with friends switch. */
function WhoIsOut() {
  const on = useRideWithFriends((s) => s.withFriends)
  const watts = useSettings((s) => wattsShared(s.community.rideWithFriends, s.community.watch.power))
  const out = useFriendsOut(true) ?? []
  const friends = useCommunity((s) => s.friends)
  const words = outLineWords(
    out.map((f) => f.name),
    on,
    watts,
  )
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="ride-with-friends-line" data-out={out.length}>
      {out.length > 0 && (
        <span className="flex shrink-0 pl-2" aria-hidden>
          {out.slice(0, FACES).map((f) => (
            <span key={f.userId} className="-ml-2 rounded-full ring-2 ring-panel">
              <RiderFace rider={{ userId: f.userId, name: f.name, photo: friends.find((x) => x.userId === f.userId)?.photo ?? null }} size="sm" presence={false} />
            </span>
          ))}
        </span>
      )}
      <span className="min-w-0 flex-1 basis-60">
        <span className="block font-semibold text-ink" data-testid="ride-with-friends-title">
          {words.title}
        </span>
        <span className="block text-ink-dim">{words.sub}</span>
      </span>
      <div className="-mt-2 shrink-0" data-testid="ride-with-friends-switch">
        <Switch checked={on} onChange={setWithFriends} label="Ride with friends" />
      </div>
    </div>
  )
}

/** During a ride: who's out riding too, and the way to ride on alone (or with friends again). */
export function RidingWithFriends({ className }: { className?: string }) {
  const offered = useOffered()
  const recording = useRide((s) => s.active && !s.saving && s.snapshot?.state !== 'finished')
  const rideId = useRide((s) => s.rideId)
  const withFriends = useRideWithFriends((s) => s.withFriends)
  const friends = useRideWithFriends((s) => (s.out && s.rideId === rideId ? s.friends : null))
  if (!offered || !recording) return null
  const shell = cn('flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-line bg-panel px-4 py-2 text-sm text-ink-dim', className)
  const label = (
    <span className="flex items-center gap-1.5 eyebrow text-ink-faint">
      <Users className="size-3.5" aria-hidden /> Riding with friends
    </span>
  )

  if (!withFriends) {
    return (
      <div className={shell} data-testid="riding-with-friends" data-state="solo">
        <span className="min-w-0 flex-1">Riding solo: friends riding now can’t see you, nor you them.</span>
        <Button size="sm" variant="ghost" onClick={() => setWithFriends(true)} data-testid="riding-with-friends-on">
          Ride with friends
        </Button>
      </div>
    )
  }
  return (
    <div className={shell} data-testid="riding-with-friends" data-state={friends && friends.length > 0 ? 'friends' : 'alone'}>
      {label}
      {friends && friends.length > 0 ? (
        <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1" aria-label="Friends riding now">
          {friends.map((g) => {
            const t = friendTag(g)
            return (
              <li key={g.userId} className="flex items-center gap-1" title={g.name} data-testid="riding-friend">
                <span className="font-semibold text-ink">{firstName(g.name)}</span>
                {t.detail && <span className={t.detail === 'paused' ? '' : 'tabular font-display text-base font-semibold text-ink'}>{t.detail}</span>}
              </li>
            )
          })}
        </ul>
      ) : (
        <span className="min-w-0 flex-1">No friends out riding yet. They’ll show up beside you when they are.</span>
      )}
      <Button size="sm" variant="ghost" onClick={() => setWithFriends(false)} data-testid="riding-with-friends-off">
        Ride solo
      </Button>
    </div>
  )
}
