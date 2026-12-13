// One crew: the wire across the top (the latest from the crew, on a loop), its
// banner, and four tabs: Home (the race it trains for: countdown, lists,
// predictions, training hours, results), the book, its board (this week,
// this month, or since its journey began, who's in it, and the journey it
// rides together), and its smack board. Whoever started the crew is its
// captain, until they hand it on: they run its race, pick the bookie, and take
// people out. Anyone in it adds people, from every tab.
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { ArrowLeft, Crown, Flag, LogOut, MapPinned, Pencil, Trash2, UserMinus, UserPlus } from 'lucide-react'
import { periodWindow } from '@core/community/boards'
import { hasBlockedWords } from '@core/community/filter'
import { METRIC_LABEL, type SocialMetric } from '@core/community/social'
import { friendOffers } from '@core/community/crewmates'
import { asksToJoin } from '@core/crew-race/racers'
import { WORDS_REFUSED, type Crew, type CrewMember } from '@cloud/community'
import { community } from '../../community/client'
import { JOURNEY_CHOICES, useCourseOutline } from '../../community/course-outline'
import { useCommunity } from '../../community/runtime'
import { openReport } from '../../community/safety'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Input, Select } from '../../ui/form'
import { Segmented } from '../../ui/Segmented'
import { useNow } from '../../ui/useNow'
import { formatMetric } from './metric'
import { SafetyDialogs, SafetyMenu } from './safety'
import { AddPeople } from './crew/AddPeople'
import { BookTab } from './crew/Book'
import { CrewBanner } from './crew/CrewBanner'
import { CrewHogbucksPanel } from './crew/CrewHogbucks'
import { useCrewHogbucks } from './crew/use-crew-hogbucks'
import { CrewTabs } from './crew/CrewTabs'
import { crewPanelId, type CrewTab } from './crew/format'
import { CrewWire } from './crew/CrewWire'
import { RaceTab } from './crew/RaceTab'
import { JoinRaceNudge } from './crew/JoinRaceNudge'
import { useCrewAvatars } from './crew/use-crew-avatars'
import { bookShown, useCrewRace } from './crew/use-crew-race'
import { SmackBoard } from './crew/SmackBoard'
import { Empty, RiderFace } from './shared'
import { CrewFriends } from './CrewmateFriends'
import { useAskCrewmates } from '../../community/ask-crewmates'
import { GarminTotalsCredit } from '../garmin/GarminCredit'
import { TermsGate } from './TermsGate'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
type Period = 'week' | 'month' | 'journey'
type Tab = CrewTab
const BOARD: SocialMetric[] = ['distance', 'time', 'climb', 'tss']

/** The way back to the Crews tab, above everything on the page. */
function BackLink() {
  return (
    <Button asChild size="sm" variant="ghost" className="-ml-2">
      <Link to="/community" search={{ tab: 'crews' }} data-testid="back-to-community">
        <ArrowLeft className="size-3.5" /> Crews
      </Link>
    </Button>
  )
}

export function CrewPage() {
  return (
    <TermsGate back={<BackLink />}>
      <CrewView />
      <SafetyDialogs />
    </TermsGate>
  )
}

function CrewView() {
  const { crewId } = useParams({ from: '/community/crew/$crewId' })
  const navigate = useNavigate()
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const everyone = useCommunity((s) => s.friends)
  const friends = everyone.filter((f) => f.direction === 'friend')
  const units = useSettings((s) => s.units)
  const now = useNow(60_000)
  const [crew, setCrew] = useState<Crew | null | undefined>(undefined)
  const [loaded, setLoaded] = useState<{ key: string; rows: CrewMember[] } | null>(null)
  const [period, setPeriod] = useState<Period>('week')
  const [metric, setMetric] = useState<SocialMetric>('distance')
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // each press of "Add people" brings the panel into view, open or not
  const [addFocus, setAddFocus] = useState(0)
  // when the call-out's "Join the race" was pressed, which brings Home's join box into view (0 once it has, or on leaving Home)
  const [joinAskedAt, setJoinAskedAt] = useState(0)
  const [confirm, setConfirm] = useState<'leave' | 'delete' | { act: 'remove' | 'withdraw' | 'captain'; userId: string; name: string } | null>(null)
  const search = useSearch({ from: '/community/crew/$crewId' })
  // ?tab=race is what links said before the Race tab became Home
  const linked: Tab = search.tab === 'board' || search.tab === 'smack' || (search.tab === 'book' && bookShown()) ? search.tab : 'home'
  const [tab, setTab] = useState<Tab>(linked)
  // a link to another tab of the crew already open (a mention in the Inbox) switches to it
  const [followed, setFollowed] = useState(linked)
  if (followed !== linked) {
    setFollowed(linked)
    setTab(linked)
  }
  // the tab goes in the address too (replacing it, so Back leaves the crew rather than stepping through tabs)
  const pickTab = (t: Tab) => {
    if (t !== 'home') setJoinAskedAt(0)
    setTab(t)
    setFollowed(t)
    void navigate({ to: '/community/crew/$crewId', params: { crewId }, search: { tab: t }, replace: true })
  }
  const myName = useCommunity((s) => s.profile?.displayName ?? 'You')
  // crew-mates who aren't friends yet: one tap asks them (the Board tab's list, and each row's menu)
  const asking = useAskCrewmates()
  // the race (for the banner's clock and the Race tab) and what everyone wears (the banner, the smack board)
  // nothing to fetch for a crew this rider isn't in (crew === null, once it's known)
  const raceData = useCrewRace(crewId, crew !== null)
  const avatars = useCrewAvatars(crewId)
  // its Hogbucks: hog of the week's crown and the pot's upgrades on the banner, the pot and the bounties on Home
  const crewHog = useCrewHogbucks(crewId, crew !== null && crew !== undefined)

  const loadCrew = () =>
    community
      .crews()
      .then((cs) => setCrew(cs.find((c) => c.id === crewId && c.myStatus === 'member') ?? null))
      .catch((e: unknown) => setError(errorText(e)))
  useEffect(() => {
    void loadCrew()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crewId])

  const journeyFrom = crew?.journeyStartedAt ?? null
  const win = period === 'journey' && journeyFrom ? { from: journeyFrom, to: now + 86_400_000 } : periodWindow(period === 'month' ? 'month' : 'week', now)
  const winKey = `${win.from}-${period}-${crew?.members ?? 0}`
  const [bump, setBump] = useState(0)
  const board = loaded?.key === `${winKey}-${bump}` ? loaded.rows : null
  useEffect(() => {
    if (!crew) return
    let live = true
    const key = `${winKey}-${bump}`
    community
      .crewBoard(crew.id, win.from, win.to)
      .then((b) => live && setLoaded({ key, rows: b }))
      .catch((e: unknown) => live && setError(errorText(e)))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew?.id, winKey, bump])

  const act = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      after?.()
      await loadCrew()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const back = (
    // below the window's drag strip (AppShell), which would swallow the click
    <div className="pt-12 md:pt-14">
      <BackLink />
    </div>
  )
  // after a report or a block from a row: a reported crew-mate shows as "Rider" now, a blocked one not at all
  const reload = () => setBump((b) => b + 1)
  const wrap = (body: React.ReactNode) => (
    <div className="mx-auto max-w-5xl px-4 pb-12 md:px-8">
      {back}
      {body}
    </div>
  )
  if (error) return wrap(<Empty title="Couldn’t load the crew">{error}</Empty>)
  if (crew === undefined) return wrap(<div className="py-16 text-center text-sm text-ink-dim">Loading…</div>)
  if (crew === null) return wrap(<Empty title="Not your crew">You’re not in this crew (any more).</Empty>)

  const owner = crew.owner === me
  const members = (board ?? []).filter((m) => m.status === 'member')
  const invited = (board ?? []).filter((m) => m.status === 'invited')
  const inCrew = new Set((board ?? []).map((m) => m.userId))
  const canInvite = friends.filter((f) => !inCrew.has(f.userId))
  const captainName = crew.owner === me ? 'You' : ((board ?? []).find((m) => m.userId === crew.owner)?.name ?? null)
  const valueOf = (m: CrewMember) => (metric === 'distance' ? m.distanceM : metric === 'time' ? m.movingS : metric === 'climb' ? m.climbM : metric === 'tss' ? m.tss : metric === 'kj' ? m.kj : m.rides)
  const ranked = [...members].sort((a, b) => valueOf(b) - valueOf(a))
  const total = members.reduce((s, m) => s + valueOf(m), 0)
  const isFriend = (id: string) => friends.some((f) => f.userId === id) || id === me
  const offers = new Map(friendOffers(members, everyone, me).map((o) => [o.mate.userId, o]))
  // a crew-mate who isn't a friend: asking (or saying yes) from their row's menu too
  const friendChoice = (id: string) => {
    const o = offers.get(id)
    if (!o || o.way === 'outgoing') return []
    return [{ label: o.way === 'incoming' ? `Accept ${o.mate.name} as a friend` : `Add ${o.mate.name} as a friend`, icon: <UserPlus className="size-4 text-ink-faint" />, onSelect: () => void asking.ask([o]), testId: 'menu-add-friend' }]
  }
  const race = raceData.state?.race ?? null
  const openBets = raceData.state?.bets.length ?? 0
  // crew-mates' names for the race, the book and the smack board
  const people = new Map<string, string>((board ?? []).filter((m) => m.status === 'member').map((m) => [m.userId, m.userId === me ? myName : m.name]))
  // everyone under the banner's arch, who the race poster counts its riders against (not yet known while the board loads)
  const riders = members.map((m) => ({ userId: m.userId, name: m.userId === me ? myName : m.name }))

  return wrap(
    <>
      <div className="space-y-3 pt-4">
        <CrewWire crewId={crew.id} me={me} people={people} race={raceData.state} />
        <CrewBanner
          name={crew.name}
          riders={riders}
          avatars={avatars}
          race={raceData.state?.race ?? null}
          me={me}
          crowned={crewHog.data?.hogWeek?.winners ?? []}
          upgrades={crewHog.data?.owned ?? []}
          colourKey={crew.id}
        />
        {/* not while the race failed to load: Home has no join box to take them to then */}
        {!raceData.error && asksToJoin(race, raceData.state?.entries ?? null, me, now) && (
          <JoinRaceNudge
            race={race}
            onJoin={() => {
              pickTab('home')
              setJoinAskedAt(Date.now())
            }}
          />
        )}
      </div>
      <header className="flex flex-wrap items-end justify-between gap-3 pb-4 pt-3">
        <div>
          {renaming !== null ? (
            <div className="flex gap-2">
              <Input value={renaming} onChange={(e) => setRenaming(e.target.value.slice(0, 40))} aria-label="Crew name" autoFocus />
              <Button
                size="md"
                variant="primary"
                disabled={busy || !renaming.trim()}
                onClick={() => (hasBlockedWords(renaming) ? setMsg(WORDS_REFUSED) : void act(() => community.renameCrew(crew.id, renaming.trim()), () => setRenaming(null)))}
              >
                Save
              </Button>
              <Button size="md" variant="ghost" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
            </div>
          ) : null}
          <p className="text-sm text-ink-dim" data-testid="crew-captain">
            {crew.members} {crew.members === 1 ? 'member' : 'members'}
            {owner ? ' · you’re the captain' : captainName ? ` · ${captainName} is captain` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={adding ? 'secondary' : 'ghost'} className="pointer-coarse:min-h-11" onClick={() => setAdding((a) => !a)} aria-expanded={adding} data-testid="crew-add-people-open">
            <UserPlus className="size-3.5" /> Add people
          </Button>
          {owner && renaming === null && (
            <Button size="sm" variant="ghost" onClick={() => setRenaming(crew.name)}>
              <Pencil className="size-3.5" /> Rename
            </Button>
          )}
          {!owner && (
            <Button size="sm" variant="ghost" onClick={() => openReport({ kind: 'crew', id: crew.id, rider: { userId: crew.owner, name: 'the crew’s captain' } }, () => void navigate({ to: '/community', search: { tab: 'crews' } }))}>
              <Flag className="size-3.5" /> Report name
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setConfirm('leave')}>
            <LogOut className="size-3.5" /> Leave
          </Button>
          {owner && (
            <Button size="sm" variant="ghost" onClick={() => setConfirm('delete')}>
              <Trash2 className="size-3.5" /> Delete
            </Button>
          )}
        </div>
      </header>
      {confirm && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel p-4 text-sm pointer-coarse:[&_button]:min-h-11" role="alertdialog" aria-label="Are you sure?">
          <span className="flex-1">
            {confirm === 'leave'
              ? owner
                ? 'Leave the crew? Whoever’s been in longest becomes captain.'
                : 'Leave the crew?'
              : confirm === 'delete'
                ? 'Delete the crew for everyone in it?'
                : confirm.act === 'captain'
                  ? `Make ${confirm.name} the captain? They’ll run the crew: its race${bookShown() ? ', the bookie' : ''}, and who’s in it.`
                  : confirm.act === 'withdraw'
                    ? `Take back the ask to ${confirm.name}? They can still join with the crew’s link.`
                    : `Take ${confirm.name} out of the crew? The link won’t let them back in; a friend of theirs in the crew can ask them back.`}
          </span>
          {typeof confirm === 'object' ? (
            <Button
              size="sm"
              variant={confirm.act === 'captain' ? 'primary' : 'danger'}
              autoFocus
              disabled={busy}
              onClick={() =>
                void act(
                  () =>
                    (confirm.act === 'captain' ? community.makeCrewCaptain(crew.id, confirm.userId) : community.removeFromCrew(crew.id, confirm.userId)).catch((e: unknown) => {
                      // where the book is left out, its refusal says nothing about bets
                      if (!bookShown() && errorText(e).includes('bets on the crew')) throw new Error('Something in the crew’s race still involves them, so they stay in the crew until a month after race day.')
                      throw e
                    }),
                  () => {
                    setConfirm(null)
                    setBump((b) => b + 1)
                  },
                )
              }
              data-testid="crew-member-confirm"
            >
              {confirm.act === 'captain' ? 'Make captain' : confirm.act === 'withdraw' ? 'Take back the ask' : 'Take them out'}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() => void act(() => (confirm === 'leave' ? community.leaveCrew(crew.id) : community.deleteCrew(crew.id)), () => void navigate({ to: '/community', search: { tab: 'crews' } }))}
            >
              {confirm === 'leave' ? 'Leave crew' : 'Delete crew'}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
            Keep it
          </Button>
        </div>
      )}
      {msg && (
        <p className="mb-3 text-sm text-bad" role="alert">
          {msg}
        </p>
      )}
      {adding && <AddPeople crew={crew} captain={owner} friends={canInvite} focusKey={addFocus} onAsked={() => setBump((b) => b + 1)} />}

      <CrewTabs
        value={tab}
        onChange={pickTab}
        racing={!!race}
        options={[
          { value: 'home', label: 'Home', hint: race ? race.name : 'How the week’s going' },
          ...(bookShown() ? [{ value: 'book' as const, label: 'Book', hint: openBets > 0 ? `${openBets} ${openBets === 1 ? 'bet' : 'bets'} on the race` : race ? 'Odds on the bike splits' : 'Opens with a race' }] : []),
          { value: 'board', label: 'Board', hint: 'Who’s riding most' },
          { value: 'smack', label: 'Smack board', hint: 'Posts, stickers and trash talk' },
        ]}
      />
      <div className="mt-4" hidden={tab !== 'home'} role="tabpanel" id={crewPanelId('home')} aria-labelledby="crew-tab-home">
        {tab === 'home' && <RaceTab crew={crew} me={me} avatars={avatars} riders={board ? riders : null} joinAskedAt={joinAskedAt} onJoinAsked={() => setJoinAskedAt(0)} data={raceData} onTab={pickTab} />}
        {tab === 'home' && <CrewHogbucksPanel crew={crew} me={me} people={people} avatars={avatars} data={crewHog} race={raceData.state} onPaid={() => void crewHog.reload()} />}
      </div>
      <div className="mt-4" hidden={tab !== 'book'} role="tabpanel" id={crewPanelId('book')} aria-labelledby="crew-tab-book">
        {tab === 'book' && <BookTab crew={crew} me={me} people={people} data={raceData} />}
      </div>
      <div className="mt-4" hidden={tab !== 'smack'} role="tabpanel" id={crewPanelId('smack')} aria-labelledby="crew-tab-smack">
        {tab === 'smack' && <SmackBoard crew={crew} me={me} people={people} avatars={avatars} />}
      </div>
      <div className="mt-4 space-y-4" hidden={tab !== 'board'} role="tabpanel" id={crewPanelId('board')} aria-labelledby="crew-tab-board">
        <CrewJourney crew={crew} owner={owner} busy={busy} onSet={(id) => void act(() => community.setCrewJourney(crew.id, id), () => setPeriod(id ? 'journey' : 'week'))} />

        <Card>
          <CardHeader
            title="Board"
            subtitle={total > 0 ? `${formatMetric(metric, total, units)} between you` : 'Nothing ridden yet'}
            actions={
              <div className="flex flex-wrap gap-2">
                <Segmented
                  ariaLabel="Period"
                  value={period}
                  onChange={setPeriod}
                  options={[
                    { value: 'week', label: 'This week' },
                    { value: 'month', label: 'This month' },
                    ...(crew.journeyCourse && crew.journeyStartedAt ? [{ value: 'journey' as const, label: 'The journey' }] : []),
                  ]}
                />
                <Select value={metric} onChange={(e) => setMetric(e.target.value as SocialMetric)} aria-label="What counts" className="w-auto">
                  {BOARD.map((m) => (
                    <option key={m} value={m}>
                      {METRIC_LABEL[m]}
                    </option>
                  ))}
                </Select>
              </div>
            }
          />
          <CardBody>
            {!board ? (
              <div className="py-6 text-center text-sm text-ink-dim">Loading…</div>
            ) : (
              <ol className="divide-y divide-line">
                {ranked.map((m, i) => (
                  <li key={m.userId} className="flex items-center gap-3 py-2" data-testid="crew-member">
                    <span className="w-5 text-right font-display text-sm text-ink-faint">{valueOf(m) > 0 ? i + 1 : ''}</span>
                    {/* friends get their dot: riding, or on CrankHog */}
                    <RiderFace rider={m} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {m.userId === me ? (
                        'You'
                      ) : isFriend(m.userId) ? (
                        <Link to="/community/rider/$userId" params={{ userId: m.userId }} className="hover:text-accent">
                          {m.name}
                        </Link>
                      ) : (
                        m.name
                      )}
                      {m.userId === crew.owner && <span className="ml-2 rounded-full border border-line px-1.5 py-0.5 text-[11px] text-ink-dim">Captain</span>}
                    </span>
                    {/* the rides count gives way to the name on a phone */}
                    <span className="hidden text-xs text-ink-faint sm:inline">
                      {m.rides} {m.rides === 1 ? 'ride' : 'rides'}
                    </span>
                    <span className="w-20 text-right font-display tabular-nums sm:w-24">{formatMetric(metric, valueOf(m), units)}</span>
                    {m.userId === me ? (
                      // as wide as the menu on the rows around it, so the totals line up
                      <span className="w-8 shrink-0 pointer-coarse:w-11" aria-hidden />
                    ) : (
                      <SafetyMenu
                        rider={{ userId: m.userId, name: m.name }}
                        onReported={reload}
                        onBlocked={reload}
                        // the captain's choices in the same menu: one control on a row, so a phone keeps the name
                        choices={[
                          ...friendChoice(m.userId),
                          ...(owner
                            ? [
                                { label: `Make ${m.name} captain`, icon: <Crown className="size-4 text-ink-faint" />, onSelect: () => setConfirm({ act: 'captain', userId: m.userId, name: m.name }), testId: 'make-captain' },
                                { label: `Take ${m.name} out of the crew`, icon: <UserMinus className="size-4" />, danger: true, onSelect: () => setConfirm({ act: 'remove', userId: m.userId, name: m.name }), testId: 'remove-from-crew' },
                              ]
                            : []),
                        ]}
                      />
                    )}
                  </li>
                ))}
              </ol>
            )}
            {invited.length > 0 && (
              <div className="mt-3">
                <div className="text-xs text-ink-faint">Asked and not joined yet</div>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {invited.map((m) => (
                    <li key={m.userId} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-2.5 pr-0.5 text-xs text-ink-dim" data-testid="crew-invited">
                      {m.userId === me ? 'You' : m.name}
                      {m.userId !== me && (
                        <SafetyMenu
                          rider={{ userId: m.userId, name: m.name }}
                          onReported={reload}
                          onBlocked={reload}
                          choices={owner ? [{ label: 'Take back the ask', icon: <UserMinus className="size-4" />, danger: true, onSelect: () => setConfirm({ act: 'withdraw', userId: m.userId, name: m.name }), testId: 'withdraw-ask' }] : []}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {board && <CrewFriends mates={members} me={me} asking={asking} />}
          </CardBody>
        </Card>
        <GarminTotalsCredit />

        <p className="text-sm text-ink-dim">
          Getting more people in: <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => (setAdding(true), setAddFocus((n) => n + 1))}>Add people</button>, at the top of the page.
        </p>
      </div>
    </>,
  )
}

/** The journey a crew rides together, with every member's distance since it began counting. */
function CrewJourney({ crew, owner, busy, onSet }: { crew: Crew; owner: boolean; busy: boolean; onSet: (courseId: string | null) => void }) {
  const units = useSettings((s) => s.units)
  const outline = useCourseOutline(crew.journeyCourse)
  const [pick, setPick] = useState('')
  const [total, setTotal] = useState<{ key: string; m: number } | null>(null)
  const journeyKey = `${crew.id}|${crew.journeyCourse}|${crew.journeyStartedAt}`
  const distanceM = total?.key === journeyKey ? total.m : null
  useEffect(() => {
    if (!crew.journeyCourse || !crew.journeyStartedAt) return
    let live = true
    community
      .crewBoard(crew.id, crew.journeyStartedAt, Date.now() + 86_400_000)
      .then((b) => live && setTotal({ key: journeyKey, m: b.filter((m) => m.status === 'member').reduce((s, m) => s + m.distanceM, 0) }))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [crew.id, crew.journeyCourse, crew.journeyStartedAt, journeyKey])
  const course = JOURNEY_CHOICES.find((c) => c.id === crew.journeyCourse) ?? null
  const share = course && distanceM !== null ? Math.min(1, distanceM / course.lengthM) : null
  const pts = (xs: [number, number][]) => xs.map(([x, y]) => `${(4 + x * 92).toFixed(1)},${(4 + y * 92).toFixed(1)}`).join(' ')
  const cut = outline && share !== null ? Math.max(1, Math.round(share * (outline.length - 1))) : 0
  return (
    <Card>
      <CardHeader title="Crew journey" subtitle={
          course && crew.journeyStartedAt
            ? `Since ${new Date(crew.journeyStartedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: everyone’s distance moves one dot`
            : 'Ride a journey together: everyone’s distance counts towards it'
        } />
      <CardBody className="flex flex-wrap items-center gap-5">
        {course ? (
          <>
            <svg viewBox="0 0 100 100" className="size-28 shrink-0" role="img" aria-label={`${course.name} route`}>
              {outline && <polyline points={pts(outline)} fill="none" className="stroke-line-strong" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />}
              {outline && share !== null && <polyline points={pts(outline.slice(0, cut + 1))} fill="none" stroke="var(--color-speed)" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />}
            </svg>
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-bold">{course.name}</div>
              {share !== null && distanceM !== null ? (
                <div className="text-sm text-ink-dim">
                  {formatMetric('distance', distanceM, units)} of {formatMetric('distance', course.lengthM, units)} ({Math.floor(share * 100)} %){share >= 1 ? '. Finished, together.' : ''}
                </div>
              ) : (
                <div className="text-sm text-ink-dim">Adding up the crew’s distance…</div>
              )}
            </div>
            {owner && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet(null)}>
                Stop the journey
              </Button>
            )}
          </>
        ) : owner ? (
          <div className="flex flex-wrap gap-2">
            <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Journey" className="w-auto min-w-56">
              <option value="">Choose a journey</option>
              {JOURNEY_CHOICES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatMetric('distance', c.lengthM, units)})
                </option>
              ))}
            </Select>
            <Button size="md" variant="primary" disabled={busy || !pick} onClick={() => onSet(pick)}>
              <MapPinned className="size-4" /> Set off
            </Button>
          </div>
        ) : (
          <p className="text-sm text-ink-dim">Whoever started the crew can pick one.</p>
        )}
      </CardBody>
    </Card>
  )
}
