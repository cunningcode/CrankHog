// A rider's profile: a friend's, from the card their own device put up, or
// your own, worked out here (with what's left to earn, pins and your status).
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Tabs } from 'radix-ui'
import { ArrowLeft, Coffee, Flag, Gift, LayoutGrid, ListOrdered, Megaphone, Settings2, Shirt, Sparkles, Swords } from 'lucide-react'
import type { FriendNow, KudosCounts, RiderProfile } from '@cloud/community'
import type { AwardStatus } from '@core/awards/evaluate'
import type { Levels } from '@core/progression/bands'
import { OLDER_RIDE_KIND, type FeedActivity } from '@core/community/activity'
import type { SportShare } from '@core/community/garmin-share'
import { hasBlockedWords } from '@core/community/filter'
import { moodFromForm } from '@core/avatar/animate'
import { type AvatarCard } from '@core/avatar/card'
import { petCalled } from '@core/wardrobe'
import { CURVE_DURATIONS, formWord, type ProfileCard } from '@core/community/profile-card'
import { hiddenKinds } from '@core/community/rider-activities'
import { METRIC_LABEL, coffeeOwed, currentDuel, duelOutcome, headToHead, hillBoard, type Duel, type DuelScore } from '@core/community/social'
import { distanceUnit, displayElevation, elevationUnit, formatLongDistance, type UnitSystem } from '@core/units'
import { WORDS_REFUSED } from '@cloud/community'
import { useCloud } from '../../cloud/runtime'
import { myAwards, myCard } from '../../community/awards-data'
import { community } from '../../community/client'
import { friendCoach } from '../../community/friend-coach'
import { climbInfo } from '../../community/course-outline'
import { namesOf } from '../../community/riders'
import { communityStore, myHillTimes, publishNow, refreshCommunity, ridingNow, socialCounts, useCommunity } from '../../community/runtime'
import { useFreshPresence } from '../../community/fresh-presence'
import { wrappedYear } from '../../community/wrapped-data'
import { powerCurve } from '../../db/fitness'
import { LevelBars } from '../progression/LevelBars'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { cn } from '../../ui/cn'
import { Input } from '../../ui/form'
import { formatDurationShort } from '../../ui/format'
import { useNow } from '../../ui/useNow'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { useRide } from '../../stores/ride'
import { useWardrobe } from '../../wardrobe/store'
import { friendLook } from '../../wardrobe/friend-look'
import { AvatarStage } from '../avatar/AvatarStage'
import { GoldName, RiderTitle } from '../hogbucks/Flair'
import { RoastButton } from '../hogbucks/RoastButton'
import { useFlair } from '../../hogbucks/flair'
import { WaveButton } from './WaveButton'
import { WatchButton } from '../watch/WatchButton'
import { CheerDialog, DuelDialog, GiftDialog } from './profile/FriendActions'
import { HogbucksMeter } from '../hogbucks/HogbucksMeter'
import { GameProfileLine, GameVersusLine } from '@game/ui'
import { CurveCompare, HeaderTotals, OtherSports, Passport, RecentRides, YearSquares } from './profile/sections'
import { ActivitiesTab } from './profile/ActivitiesTab'
import { FrontMedals, TrophyCase } from './profile/TrophyCase'
import { SafetyDialogs, SafetyMenu } from './safety'
import { ShopShelf, ShopShelfCard } from '../hogbucks/Silly'
import { useClimbName } from '../../hogbucks/silly'
import { Empty, FriendCoachAvatar, RiderFace } from './shared'
import { PresenceDot, PresenceWords } from './Presence'
import { usePresence } from '../../community/use-presence'
import { NameEditor, PhotoEditor } from '../you/IdentityEditor'
import { TermsGate } from './TermsGate'
import { WrappedCard } from './WrappedCard'

const DAY = 86_400_000
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const daysUntil = (date: string, now: number) => Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(new Date(now).setHours(12, 0, 0, 0)).getTime()) / DAY)

/** The way back to Community, above everything on the page. */
function BackLink() {
  return (
    <Button asChild size="sm" variant="ghost" className="-ml-2">
      <Link to="/community" search={{ tab: 'friends' }} data-testid="back-to-community">
        <ArrowLeft className="size-3.5" /> Community
      </Link>
    </Button>
  )
}

export function RiderProfilePage() {
  const { userId } = useParams({ from: '/community/rider/$userId' })
  const { view } = useSearch({ from: '/community/rider/$userId' })
  const navigate = useNavigate()
  return (
    <TermsGate back={<BackLink />}>
      {/* a new rider starts the page afresh */}
      <Profile
        key={userId}
        userId={userId}
        view={view ?? 'overview'}
        onView={(v) => void navigate({ to: '/community/rider/$userId', params: { userId }, search: v === 'activities' ? { view: v } : {}, replace: true })}
      />
      <SafetyDialogs />
    </TermsGate>
  )
}

/** What a profile page draws, a friend's or your own. */
interface Shown {
  userId: string
  name: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
  status: string | null
  ridingAt: number | null
  card: ProfileCard | null
  friendsSince: number | null
}

/** A profile's two tabs: everything about the rider, and every activity they've shared (as Strava's profile has). */
export type ProfileView = 'overview' | 'activities'

/**
 * A rider's profile; `embedded` (your own, on the You page) leaves out the way back to Community and the page's margins.
 * The tab is the page's to keep (in its URL), `view` and `onView`.
 */
export function Profile({ userId, embedded = false, view, onView }: { userId: string; embedded?: boolean; view: ProfileView; onView: (v: ProfileView) => void }) {
  const state = useCommunity((s) => s)
  const signedIn = useCloud((s) => s.status.signedIn)
  const me = state.profile?.userId ?? null
  const mine = me !== null && userId === me
  const now = useNow(60_000)
  const units = useSettings((s) => s.units)
  const cardOn = useSettings((s) => s.community.awards)
  const pinned = useSettings((s) => s.community.pinned)
  const myStatus = useSettings((s) => s.community.status)
  const activityList = useSettings((s) => s.community.activityList)
  const [friend, setFriend] = useState<RiderProfile | null | undefined>(undefined)
  // undefined while it's being worked out; null when there isn't one
  const [mineCard, setMineCard] = useState<ProfileCard | null | undefined>(undefined)
  const [statuses, setStatuses] = useState<AwardStatus[] | null>(null)
  const [rides, setRides] = useState<FeedActivity[]>([])
  const [sports, setSports] = useState<SportShare[]>([])
  const [myCurve, setMyCurve] = useState<{ s: number; w: number }[] | null>(null)
  const [kudos, setKudos] = useState<KudosCounts | null>(null)
  // undefined while it comes; null when they haven't one up (an older app, or before the database has avatars)
  const [avatar, setAvatar] = useState<AvatarCard | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  // the look the shop's statue is cast in: yours as you wear it, a friend's from their avatar
  const shopLook = useProfileLook(mine, avatar)

  // a friend's profile: their card, their recent rides and yours, and your power curve beside theirs
  useEffect(() => {
    if (me === null || mine) return
    let live = true
    void powerCurve().then((c) => {
      if (!live) return
      const pts = CURVE_DURATIONS.map((s) => ({ s, w: Math.round(c.last365.find((m) => m.durationS === s)?.watts ?? 0) })).filter((p) => p.w > 0)
      setMyCurve(pts.length > 1 ? pts : null)
    })
    void community
      .activities(Date.now() - 36 * DAY, Date.now() + DAY)
      // (an older ride's totals, at the window's edge, are no ride to list)
      .then((a) => live && setRides(a.filter((r) => r.kind !== OLDER_RIDE_KIND)))
      .catch(() => undefined)
    // their Garmin runs, swims and the rest (an older database has none)
    void community
      .sportShares(Date.now() - 36 * DAY, Date.now() + DAY, userId)
      .then((x) => live && setSports(x))
      .catch(() => undefined)
    void community
      .riderProfile(userId)
      .then((p) => live && setFriend(p))
      .catch((e: unknown) => live && setError(errorText(e)))
    void community.kudosCounts(userId).then((k) => live && setKudos(k)).catch(() => undefined)
    void community
      .riderAvatar(userId)
      .then((a) => live && setAvatar(a))
      .catch(() => live && setAvatar(null))
    return () => {
      live = false
    }
  }, [userId, mine, me])

  // your own: worked out here, and again once the cloud's counts come in (kudos, recruits, duels won, climbs held),
  // which the first refresh after launch may not have had yet
  useEffect(() => {
    if (!mine) return
    let live = true
    void myHillTimes()
      .then(async (hills) => {
        const social = socialCounts(communityStore.getState(), hills)
        const s = await myAwards(social)
        if (!live) return
        setStatuses(s)
        const c = await myCard(social, Date.now(), s).catch(() => null)
        if (live) setMineCard(c)
      })
      .catch((e: unknown) => live && setError(errorText(e)))
    return () => {
      live = false
    }
  }, [mine, cardOn, state.kudos, state.duels, state.scores, state.now])

  const back = embedded ? null : (
    // below the window's drag strip (AppShell), which would swallow the click
    <div className="pt-12 md:pt-14">
      <BackLink />
    </div>
  )

  if (!signedIn)
    return (
      <Page back={back}>
        <Empty title="Sign in to see profiles">Friends’ profiles come with a CrankHog account. Sign in under Settings → Account.</Empty>
      </Page>
    )
  if (error || (state.loaded && state.error && !state.profile))
    return (
      <Page back={back}>
        <Empty title="Couldn’t load this profile">{error ?? state.error}</Empty>
      </Page>
    )
  if (state.loaded && !state.profile)
    return (
      <Page back={back}>
        <Empty title="Your profile isn’t up yet">It goes up with your next sync. Come back in a minute.</Empty>
      </Page>
    )
  if (!state.loaded || (!mine && friend === undefined)) return <Page back={back}><div className="py-16 text-center text-sm text-ink-dim">Loading…</div></Page>
  if (!mine && friend === null)
    return (
      <Page back={back}>
        <Empty title="Not a friend">Only friends see each other’s profiles. Add them from the Friends tab.</Empty>
      </Page>
    )

  const p = state.profile!
  const shown: Shown = mine
    ? { userId: p.userId, name: p.displayName, photo: p.photo, ftpW: p.ftpW, weightKg: p.weightKg, status: myStatus, ridingAt: null, card: mineCard ?? null, friendsSince: null }
    : { userId: friend!.userId, name: friend!.name, photo: friend!.photo, ftpW: friend!.ftpW, weightKg: friend!.weightKg, status: friend!.status, ridingAt: friend!.ridingAt, card: friend!.card, friendsSince: friend!.friendsSince }
  const card = shown.card
  const theirRides = rides.filter((a) => a.userId === shown.userId)

  return (
    <Page back={back}>
      <Header shown={shown} mine={mine} now={now} meId={p.userId} avatar={mine ? undefined : avatar} statuses={mine ? statuses : null} pinned={mine ? pinned : (card?.pinned ?? [])} />
      <ProfileTabs view={view} onView={onView} />
      {view === 'activities' ? (
        // what the rider keeps off it: your own as you set it now, a friend's from their card
        <ActivitiesTab userId={shown.userId} mine={mine} name={shown.name} hide={hiddenKinds(mine ? (cardOn ? { list: activityList } : null) : card)} />
      ) : (
        <div className="space-y-4">
          {mine && !cardOn && (
            <Empty title="Your profile card is off">
              Turn on “Show my awards and totals” in{' '}
              <Link to="/settings" search={{ tab: 'community' }} className="text-accent underline underline-offset-2">
                Settings → Community
              </Link>{' '}
              for friends to see your trophy case.
            </Empty>
          )}
          {!mine && !card && <Empty title={`${shown.name} keeps their awards and totals to themselves`}>Their rides still show in the feed.</Empty>}
          {!mine && <GameProfileLine friend={shown.userId} name={shown.name} />}
          {!mine && <Versus me={p.userId} them={shown} rides={rides} duels={state.duels} scores={state.scores} kudos={kudos} units={units} now={now} />}
          {card?.year && <YearSquares year={card.year} />}
          <HogbucksMeter userId={shown.userId} mine={mine} name={shown.name} />
          {/* Garmin's brand rules: a card that counted Garmin Connect's activities credits Garmin and the device */}
          {card?.garmin && (
            <p className="text-xs text-ink-dim" data-testid="card-garmin-credit">
              {card.garmin}
            </p>
          )}
          {/* the totals and form are up in the header, beside the avatar; training levels and the power curve side by side */}
          <div className={cn('grid gap-4', card?.levels && card.curve && card.curve.length > 1 && 'lg:grid-cols-2')}>
            {card?.levels && (
              <Card>
                <CardHeader title="Training levels" subtitle={mine ? 'From the rides you’ve done' : 'From the rides they’ve done'} />
                <CardBody>
                  <LevelBars levels={card.levels as Levels} compact />
                </CardBody>
              </Card>
            )}
            {card?.curve && card.curve.length > 1 && <CurveCompare theirs={card.curve} mine={mine ? null : myCurve} name={mine ? 'You' : shown.name} />}
          </div>
          {card && card.passport.length > 0 && <Passport entries={card.passport} units={units} mine={mine} />}
          <HillsHeld userId={shown.userId} name={mine ? 'You' : shown.name} card={card} now={state.now} />
          {card?.wrapped && <WrappedCard summary={card.wrapped} own={card.wrappedOwn ?? null} name={shown.name} mine={mine} userId={shown.userId} />}
          {!mine && <RecentRides rides={theirRides} onAll={() => onView('activities')} />}
          {!mine && <OtherSports shares={sports.filter((x) => x.userId === shown.userId)} />}
          {mine && statuses && <TrophyCase statuses={statuses} pinned={pinned} name={shown.name} onPin={(id, on) => void pin(id, on)} shelf={<ShopShelf userId={shown.userId} mine name={shown.name} look={shopLook} />} />}
          {!mine && card && <TrophyCase earned={card.awards} pinned={card.pinned} name={shown.name} shelf={<ShopShelf userId={shown.userId} mine={false} name={shown.name} look={shopLook} />} />}
          {/* the shop's golden toilet, statue and named star and hill, where there's no trophy case to put them in */}
          {((mine && !statuses) || (!mine && !card)) && <ShopShelfCard userId={shown.userId} mine={mine} name={shown.name} look={shopLook} />}
        </div>
      )}
    </Page>
  )
}

/** Overview or Activities, under the profile's header. */
function ProfileTabs({ view, onView }: { view: ProfileView; onView: (v: ProfileView) => void }) {
  const trigger = 'no-drag flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink-dim hover:bg-panel-2 hover:text-ink data-[state=active]:bg-panel-3 data-[state=active]:text-ink'
  return (
    <Tabs.Root value={view} onValueChange={(v) => onView(v as ProfileView)}>
      <Tabs.List className="my-4 flex gap-1" aria-label="Profile" data-testid="profile-tabs">
        <Tabs.Trigger value="overview" className={trigger}>
          <LayoutGrid className="size-4" /> Overview
        </Tabs.Trigger>
        <Tabs.Trigger value="activities" className={trigger} data-testid="profile-activities-tab">
          <ListOrdered className="size-4" /> Activities
        </Tabs.Trigger>
      </Tabs.List>
    </Tabs.Root>
  )
}

/** What the avatar's mood says, from the rider's form. */
const MOOD_LINE: Record<ReturnType<typeof formWord>['word'], string> = {
  Fresh: 'Fresh legs: full of beans.',
  Steady: 'Steady: ready to ride.',
  Building: 'Building: a little tired.',
  Cooked: 'Cooked: yawning a lot.',
}

async function pin(id: string, on: boolean) {
  const c = settingsStore.getState().community
  const pinned = on ? [...c.pinned.filter((x) => x !== id), id].slice(-3) : c.pinned.filter((x) => x !== id)
  await patchSettings({ community: { ...c, pinned } })
  await publishNow().catch(() => undefined)
}

function Page({ back, children }: { back: React.ReactNode; children: React.ReactNode }) {
  // on the You page, which has its own margins
  if (back === null) return <>{children}</>
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 md:px-8">
      {back}
      {children}
    </div>
  )
}

/** The look to draw for this profile: your own as you wear it now, a friend's from the avatar they put up. */
function useProfileLook(mine: boolean, avatar: AvatarCard | null | undefined) {
  const myLook = useWardrobe((s) => s.look)
  const theirs = useMemo(() => friendLook(avatar ?? null), [avatar])
  return mine ? myLook : theirs
}

function Header({
  shown,
  mine,
  now,
  meId,
  avatar,
  statuses,
  pinned,
}: {
  shown: Shown
  mine: boolean
  now: number
  meId: string
  avatar: AvatarCard | null | undefined
  /** Your own awards, for the medals at the front; a friend's come on their card. */
  statuses: AwardStatus[] | null
  pinned: readonly string[]
}) {
  const navigate = useNavigate()
  const units = useSettings((s) => s.units)
  const look = useProfileLook(mine, avatar)
  // your own pet, by the name you gave it (names stay on your own devices: friends never get them)
  const myPetNames = useSettings((s) => s.wardrobe.petNames)
  const petId = look.pet.kind === 'none' ? null : `pet.${look.pet.kind}`
  const petName = mine && petId ? myPetNames[petId] : undefined
  const [canHover] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover)').matches)
  // under Reduce Motion, a mouse over the avatar doesn't wave
  const reduced = useReducedMotion()
  const recording = useRide((s) => s.active && s.snapshot?.state === 'riding')
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const [duel, setDuel] = useState(false)
  const [cheer, setCheer] = useState(false)
  const [gift, setGift] = useState(false)
  const card = shown.card
  const riding = mine ? recording : ridingNow(shown.ridingAt, now)
  // a friend on CrankHog, or when they last were (from friends_now, read every minute while their profile is open)
  const presence = usePresence(shown.userId, shown.ridingAt)
  const seen = !mine && !riding && presence && presence.kind !== 'riding' ? presence : null
  useFreshPresence()
  const form = card?.form && card.form.ctl.length > 0 ? formWord(card.form.ctl.at(-1)!, card.form.atl.at(-1)!) : null
  const coffee = coffeeOwed(state.duels, state.scores, shown.userId, now)
  // whatever duel between you is on or waiting, whichever time zone's Monday it started on
  const thisWeek = currentDuel(state.duels, meId, shown.userId, now)
  const race = card?.race ?? null
  const raceIn = race ? daysUntil(race.date, now) : null
  const wkg = shown.ftpW && shown.weightKg ? shown.ftpW / shown.weightKg : null
  const year = wrappedYear(now)
  const friendRef = { userId: shown.userId, name: shown.name }
  // flair from the shop (core/hogbucks/flair.ts): the wave style the avatar says hello with, a frame round it
  const flair = useFlair(shown.userId)
  const coach = card?.coach ? friendCoach(card.coach) : null
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const callOff = async (id: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await community.cancelDuel(id)
      await refreshCommunity()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  // once they're reported or blocked, their profile is no place to stay
  const leave = () => void navigate({ to: '/community', search: { tab: 'friends' } })

  return (
    <Card className="mt-4 overflow-hidden" data-testid="profile-header">
      <div className="flex flex-col gap-5 p-5 md:flex-row md:items-start">
        <div className="w-full shrink-0 md:w-96 lg:w-[28rem]" data-testid="profile-avatar">
          <AvatarStage
            look={look}
            riding={riding}
            mood={moodFromForm(form?.tsb)}
            says={shown.status}
            wave={flair.wave}
            frame={flair.frame}
            label={mine ? 'You' : shown.name}
            seed={[...shown.userId].reduce((n, ch) => (Math.imul(n, 31) + ch.charCodeAt(0)) | 0, 7) >>> 0}
            petActs={mine}
          />
          <p className="mt-1.5 text-xs text-ink-faint">
            {riding ? 'Out riding now.' : form ? MOOD_LINE[form.word] : canHover && !reduced ? 'Hover to say hi, or click for a trick.' : canHover ? 'Click for a trick.' : 'Tap for a trick.'}
            {!mine && avatar === null && ' They haven’t dressed up yet.'}
            {petId && petName && ` With ${petCalled(petId, petName)}.`}
          </p>
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-4">
          <div className="relative">
            {mine ? (
              <PhotoEditor>
                <RiderFace rider={shown} size="lg" presence={false} />
              </PhotoEditor>
            ) : (
              <RiderFace rider={shown} size="lg" presence={false} />
            )}
            <PresenceDot p={seen} className="right-0.5 top-0.5 size-4" />
            {riding && <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-good px-2 text-[10px] font-semibold uppercase leading-5 text-on-accent">Riding</span>}
          </div>
          {/* on a phone the coach goes under the name, rather than squeezing it */}
          <div className="min-w-0 grow basis-48">
            {mine ? (
              <NameEditor>
                <GoldName userId={shown.userId}>{shown.name}</GoldName> (you)
              </NameEditor>
            ) : (
              <h1 className="font-display text-3xl font-bold">
                <GoldName userId={shown.userId}>{shown.name}</GoldName>
              </h1>
            )}
            <RiderTitle userId={shown.userId} className="text-sm" />
            {mine ? <StatusEditor /> : shown.status && <p className="mt-0.5 text-ink-dim">{shown.status}</p>}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-faint">
              {card?.since && <span>Riding with CrankHog since {new Date(card.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>}
              {shown.friendsSince && <span>Friends since {new Date(shown.friendsSince).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>}
              {shown.ftpW && (
                <span>
                  FTP {shown.ftpW} W{wkg ? `, ${wkg.toFixed(2)} W/kg` : ''}
                </span>
              )}
              {riding ? <span className="text-good">Riding now</span> : <PresenceWords p={seen} />}
            </div>
            {coffee && (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-xs text-ink-dim" data-testid="coffee-owed">
                <Coffee className="size-3.5" /> {mine ? 'You owe' : 'Owes'} {coffee.to === meId ? 'you' : (names.get(coffee.to)?.name ?? 'a friend')} a coffee
              </div>
            )}
          </div>
          {card?.coach && coach && (
            <div className="flex items-center gap-2 text-sm text-ink-dim" data-testid="profile-coach">
              <FriendCoachAvatar coach={card.coach} />
              {coach.hidden ? (
                <div className="eyebrow">{coach.label}</div>
              ) : (
                <div>
                  <div className="eyebrow">Coach</div>
                  <div className="font-semibold text-ink">{coach.label}</div>
                </div>
              )}
            </div>
          )}
          {card && (
            <div className="w-full space-y-4 border-t border-line pt-4">
              <HeaderTotals card={card} units={units} />
              {mine ? statuses && <FrontMedals statuses={statuses} pinned={pinned} /> : <FrontMedals earned={card.awards} pinned={pinned} />}
            </div>
          )}
        </div>
      </div>
      {race && raceIn !== null && raceIn >= 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-sm">
          <Flag className="size-4 text-ink-faint" />
          <span>
            <span className="font-semibold">{race.name}</span> {raceIn === 0 ? 'is today' : raceIn === 1 ? 'is tomorrow' : `in ${raceIn} days`}
          </span>
          {!mine && (
            <Button size="sm" variant="secondary" onClick={() => setCheer(true)} className="ml-auto" data-testid="cheer-open">
              <Megaphone className="size-3.5" /> Send a cheer
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
        {mine ? (
          <>
            <Button size="sm" variant="ghost" asChild>
              <Link to="/you" search={{ tab: 'locker' }} data-testid="profile-wardrobe">
                <Shirt className="size-3.5" /> Change your look
              </Link>
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link to="/settings" search={{ tab: 'community' }}>
                <Settings2 className="size-3.5" /> What friends see
              </Link>
            </Button>
            {year !== null && (
              <Button size="sm" variant="ghost" asChild>
                <Link to="/community/wrapped">
                  <Sparkles className="size-3.5" /> Your {year} in review
                </Link>
              </Button>
            )}
          </>
        ) : (
          <>
            {riding && <WatchButton userId={shown.userId} name={shown.name} variant="primary" />}
            {riding && <WaveButton userId={shown.userId} name={shown.name} variant="secondary" />}
            <RoastButton userId={shown.userId} name={shown.name} />
            {thisWeek?.status === 'pending' && thisWeek.challenger !== meId ? (
              <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/community', search: { tab: 'inbox' } })}>
                <Swords className="size-3.5" /> Answer their duel
              </Button>
            ) : (
              <Button size="sm" variant="secondary" disabled={!!thisWeek} onClick={() => setDuel(true)} data-testid="duel-open">
                <Swords className="size-3.5" /> {thisWeek ? (thisWeek.status === 'pending' ? 'Duel asked' : 'Duelling this week') : 'Duel this week'}
              </Button>
            )}
            {thisWeek?.status === 'pending' && thisWeek.challenger === meId && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void callOff(thisWeek.id)} data-testid="duel-call-off">
                Call off the duel
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setGift(true)} data-testid="gift-open">
              <Gift className="size-3.5" /> Send a workout
            </Button>
            <SafetyMenu rider={friendRef} className="ml-auto" onReported={leave} onBlocked={leave} />
          </>
        )}
      </div>
      {msg && (
        <p className="border-t border-line px-5 py-2 text-sm text-bad" role="alert">
          {msg}
        </p>
      )}
      {!mine && (
        <>
          <DuelDialog open={duel} onOpenChange={setDuel} friend={friendRef} />
          <GiftDialog open={gift} onOpenChange={setGift} friend={friendRef} />
          {race && <CheerDialog open={cheer} onOpenChange={setCheer} friend={friendRef} race={race} />}
        </>
      )}
    </Card>
  )
}

/** Your status line, edited in place. */
function StatusEditor() {
  const saved = useSettings((s) => s.community.status)
  const [draft, setDraft] = useState(saved ?? '')
  const [editing, setEditing] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const save = async () => {
    const v = draft.trim()
    if (v && hasBlockedWords(v)) return setMsg(WORDS_REFUSED)
    const c = settingsStore.getState().community
    await patchSettings({ community: { ...c, status: v || null } })
    setEditing(false)
    setMsg(null)
    await publishNow().catch(() => undefined)
  }
  const cancel = () => {
    setDraft(saved ?? '')
    setEditing(false)
    setMsg(null)
  }
  if (!editing)
    return (
      <button type="button" onClick={() => setEditing(true)} className="mt-0.5 text-left text-ink-dim hover:text-ink" data-testid="status-edit">
        {saved || <span className="text-accent">Add a status line</span>}
      </button>
    )
  return (
    <div className="mt-1 max-w-md">
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, 80))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
            else if (e.key === 'Escape') cancel()
          }}
          placeholder="Building for Leadville"
          aria-label="Status line"
          autoFocus
        />
        <Button size="md" variant="primary" onClick={() => void save()}>
          Save
        </Button>
        <Button size="md" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      </div>
      {msg && (
        <p className="mt-1 text-xs text-bad" role="alert">
          {msg}
        </p>
      )}
    </div>
  )
}

/** You and a friend side by side: this month, kudos either way, and duels. */
function Versus({
  me,
  them,
  rides,
  duels,
  scores,
  kudos,
  units,
  now,
}: {
  me: string
  them: Shown
  rides: FeedActivity[]
  duels: Duel[]
  scores: Map<string, DuelScore>
  kudos: KudosCounts | null
  units: UnitSystem
  now: number
}) {
  const start = new Date(now)
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  const month = (u: string) => rides.filter((a) => a.userId === u && a.startedAt >= start.getTime())
  const sum = (xs: FeedActivity[], f: (a: FeedActivity) => number) => xs.reduce((s, a) => s + f(a), 0)
  const mineM = month(me)
  const theirsM = month(them.userId)
  const record = headToHead(duels, scores, me, them.userId, now)
  const live = duels.find((d) => d.status === 'accepted' && d.endsAt > now && ((d.challenger === me && d.opponent === them.userId) || (d.challenger === them.userId && d.opponent === me)))
  const liveOutcome = live ? duelOutcome(live, scores.get(live.id), me, now) : null
  const rows: { label: string; you: string; they: string }[] = [
    { label: 'Rides', you: String(mineM.length), they: String(theirsM.length) },
    {
      label: 'Distance',
      you: `${formatLongDistance(sum(mineM, (a) => a.distanceM), units)} ${distanceUnit(units)}`,
      they: `${formatLongDistance(sum(theirsM, (a) => a.distanceM), units)} ${distanceUnit(units)}`,
    },
    { label: 'Time', you: formatDurationShort(sum(mineM, (a) => a.movingS)), they: formatDurationShort(sum(theirsM, (a) => a.movingS)) },
    {
      label: 'Climbing',
      you: `${Math.round(displayElevation(sum(mineM, (a) => a.climbM ?? 0), units)).toLocaleString()} ${elevationUnit(units)}`,
      they: `${Math.round(displayElevation(sum(theirsM, (a) => a.climbM ?? 0), units)).toLocaleString()} ${elevationUnit(units)}`,
    },
  ]
  return (
    <Card>
      <CardHeader title={`You and ${them.name}`} subtitle={start.toLocaleDateString(undefined, { month: 'long' }) + ' so far'} />
      <CardBody className="grid gap-5 md:grid-cols-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="eyebrow text-left">
              <th className="pb-1 font-normal" />
              <th className="pb-1 text-right font-normal">You</th>
              <th className="pb-1 text-right font-normal">{them.name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-line">
                <td className="py-1.5 text-ink-dim">{r.label}</td>
                <td className="py-1.5 text-right font-display tabular-nums">{r.you}</td>
                <td className="py-1.5 text-right font-display tabular-nums">{r.they}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="space-y-2 text-sm">
          {kudos && (
            <p>
              You’ve given {them.name} <span className="font-display font-bold">{kudos.given}</span> kudos; they’ve given you <span className="font-display font-bold">{kudos.received}</span>.
            </p>
          )}
          {record.won + record.lost + record.drawn > 0 ? (
            <p>
              Duels: you’ve won <span className="font-display font-bold">{record.won}</span>, lost <span className="font-display font-bold">{record.lost}</span>
              {record.drawn > 0 && (
                <>
                  , drawn <span className="font-display font-bold">{record.drawn}</span>
                </>
              )}
              .
            </p>
          ) : (
            <p className="text-ink-dim">No duels between you yet.</p>
          )}
          <GameVersusLine friend={them.userId} name={them.name} />
          {live && liveOutcome && liveOutcome.state === 'live' && (
            <p className="rounded-xl bg-panel-2 px-3 py-2">
              This week’s duel ({METRIC_LABEL[live.metric].toLowerCase()}):{' '}
              {liveOutcome.leader === null ? 'level' : liveOutcome.leader === me ? 'you’re ahead' : `${them.name} is ahead`}.
            </p>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

/** Journey climbs where this rider's time is the fastest among friends. */
function HillsHeld({ userId, name, card, now }: { userId: string; name: string; card: ProfileCard | null; now: FriendNow[] }) {
  const profile = useCommunity((s) => s.profile)
  // a climb a friend (or you) named with the Hogbucks shop goes by that name here
  const climbName = useClimbName()
  const [rows, setRows] = useState<{ key: string; climb: string; course: string; seconds: number }[]>([])
  useEffect(() => {
    let live = true
    void (async () => {
      const mineHills = profile ? await myHillTimes() : []
      const riders = [...(profile ? [{ userId: profile.userId, hills: mineHills }] : []), ...now.map((f) => ({ userId: f.userId, hills: f.hills })), ...(card && !now.some((f) => f.userId === userId) && userId !== profile?.userId ? [{ userId, hills: card.hills }] : [])]
      const held = hillBoard(riders).filter((r) => r.times[0]?.userId === userId)
      const out: { key: string; climb: string; course: string; seconds: number }[] = []
      for (const r of held) {
        const info = await climbInfo(r.courseId, r.climbId)
        if (info) out.push({ key: `${r.courseId}|${r.climbId}`, climb: climbName(r.courseId, r.climbId, info.climb.name), course: info.course, seconds: r.times[0]!.seconds })
      }
      if (live) setRows(out)
    })()
    return () => {
      live = false
    }
  }, [userId, card, now, profile, climbName])
  if (rows.length === 0) return null
  return (
    <Card>
      <CardHeader title="Hog of the hill" subtitle={`Climbs where ${name === 'You' ? 'your' : `${name}’s`} time is the fastest among friends`} />
      <CardBody>
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate">
                {r.climb} <span className="text-ink-faint">· {r.course}</span>
              </span>
              <span className="font-display tabular-nums">{formatDurationShort(r.seconds)}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}
