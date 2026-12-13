// A crew's Hogbucks on its Home tab: hog of the week (everywhere, the iPhone
// too), and where the book is (not the iPhone, `bookShown`) the crew pot with
// its dues and the banner upgrades the captain buys from it, and the bounties.
// The database works out hog of the week when it's due as the crew is read,
// holds every stake, and settles every bounty itself (core/hogbucks/crew-pot.ts,
// bets.ts). It also asks the database for this rider's crew race finish once
// they've given a finishing result: 500 when it can back it with a paid
// workout, and a line on the smack board with the bike split. The pot only
// ever buys crew cosmetics: nothing in it goes back to anyone.
import { useEffect, useRef, useState } from 'react'
import { resultsFinalUtcAt } from '@core/crew-race/card'
import { Coins, Trophy } from 'lucide-react'
import type { AvatarCard } from '@core/avatar/card'
import type { Crew } from '@cloud/community'
import { BOUNTY_METRICS, betState, betWinners, HOG_CAP_LINE, METRIC_WORDS, scoreText, stakeProblem, WAGERABLE_LINE, type BetMetric, type HogBet } from '@core/hogbucks/bets'
import { CREW_ITEMS, crewBuyProblem, duesProblem, EMPTY_CREW_HOGBUCKS, HOG_WEEK_PAY, type CrewHogbucks } from '@core/hogbucks/crew-pot'
import { hogbucks } from '@core/hogbucks/ranks'
import { useCloud } from '../../../cloud/runtime'
import { hogbucksCloud } from '../../../hogbucks/client'
import { refreshBets, useBets } from '../../../hogbucks/bets'
import { refreshHogbucks } from '../../../hogbucks/runtime'
import { tapKey } from '../../../hogbucks/shop'
import { useHogbucks } from '../../../hogbucks/store'
import { Button } from '../../../ui/Button'
import { Card, CardBody, CardHeader } from '../../../ui/Card'
import { Dialog } from '../../../ui/Dialog'
import { Field, Input } from '../../../ui/form'
import { Segmented } from '../../../ui/Segmented'
import { cn } from '../../../ui/cn'
import { useNow } from '../../../ui/useNow'
import { HogAmount } from '../../hogbucks/HogCoin'
import { PixelCrown } from '../../hogbucks/PixelCrown'
import { LiveFigure } from './LiveFigure'
import { bookShown, type CrewRaceState } from './use-crew-race'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const digits = (v: string, n = 4) => v.replace(/\D/g, '').slice(0, n)

/**
 * Asks once a visit for this rider's crew race finish, once they've given a finishing result and results are final (a
 * week after race day): the database pays it when it can back it, and puts the finish on the smack board.
 */
function useRaceFinish(race: CrewRaceState | null | undefined, me: string | null, onPaid: () => void) {
  const asked = useRef<string | null>(null)
  const raceId = race?.race?.id ?? null
  const raceOn = race?.race?.raceOn ?? null
  const finished = !!me && !!race?.entries.find((e) => e.userId === me && e.result?.status === 'finished')
  useEffect(() => {
    if (!raceId || !raceOn || !finished || asked.current === raceId) return
    if (Date.now() < resultsFinalUtcAt(raceOn)) return
    asked.current = raceId
    void hogbucksCloud
      .raceFinish(raceId)
      .then(async (r) => {
        if (r.paid <= 0) return
        onPaid()
        await refreshHogbucks()
      })
      .catch(() => undefined)
  }, [raceId, raceOn, finished, onPaid])
}

export function CrewHogbucksPanel({
  crew,
  me,
  people,
  avatars,
  data,
  race,
  onPaid,
}: {
  crew: Crew
  me: string | null
  people: ReadonlyMap<string, string>
  avatars: ReadonlyMap<string, AvatarCard | null>
  data: { data: CrewHogbucks | null; reload: () => Promise<void> }
  race: CrewRaceState | null | undefined
  /** Something the smack board or the pot shows changed. */
  onPaid: () => void
}) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const reload = data.reload
  useRaceFinish(race, me, onPaid)
  if (!signedIn) return null
  const c = data.data ?? EMPTY_CREW_HOGBUCKS
  return (
    <div className="mt-4 space-y-4" data-testid="crew-hogbucks">
      <HogOfTheWeek data={c} me={me} people={people} avatars={avatars} />
      {/* the pot and the bounties are left out of the iPhone build with the bets */}
      {bookShown() && (
        <div className="grid gap-4 lg:grid-cols-2">
          <CrewPot crew={crew} me={me} data={c} reload={reload} />
          <Bounties crew={crew} me={me} data={c} reload={reload} />
        </div>
      )}
    </div>
  )
}

function HogOfTheWeek({ data, me, people, avatars }: { data: CrewHogbucks; me: string | null; people: ReadonlyMap<string, string>; avatars: ReadonlyMap<string, AvatarCard | null> }) {
  const hw = data.hogWeek
  const winners = hw?.winners ?? []
  const week = hw ? new Date(`${hw.week}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }) : null
  const name = (id: string) => (id === me ? 'You' : (people.get(id) ?? 'A crew-mate'))
  return (
    <Card data-testid="hog-of-the-week">
      <CardBody className="flex flex-wrap items-center gap-4 py-4">
        <div className="flex items-center gap-2">
          {winners.slice(0, 3).map((id) => (
            <div key={id} className="relative">
              <PixelCrown className="absolute -top-3 left-1/2 h-4 -translate-x-1/2" />
              <LiveFigure card={avatars.get(id) ?? null} seed={id} crop="head" className="rounded-lg bg-panel-2" style={{ width: 44, height: 44 }} title={name(id)} />
            </div>
          ))}
          {winners.length === 0 && <PixelCrown className="h-6 opacity-40" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-ink-faint">Hog of the week{week ? ` · week of ${week}` : ''}</div>
          {winners.length > 0 ? (
            <p className="text-sm">
              <b className="font-display text-base">{winners.map(name).join(' and ')}</b> had the most zone minutes in the crew: {hogbucks(HOG_WEEK_PAY)} and the crown on the banner
              until the next one.
            </p>
          ) : (
            <p className="text-sm text-ink-dim">
              {hw ? 'Nobody took it last week.' : 'The first one is worked out the Wednesday after a week ends.'} It goes to the most zone minutes among crew-mates who show their meter, once three of you train in a week.
            </p>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

function CrewPot({ crew, me, data, reload }: { crew: Crew; me: string | null; data: CrewHogbucks; reload: () => Promise<void> }) {
  const wallet = useHogbucks((s) => s.me)
  const bets = useBets((s) => s.mine)
  const [amount, setAmount] = useState('50')
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const captain = crew.owner === me
  const n = Number(amount)
  const problem = wallet && bets ? duesProblem(n, { wagerable: bets.wagerable, balance: wallet.balance, owed: wallet.owed, earned: wallet.earned }) : 'Finding your piggy bank…'
  useEffect(() => {
    if (!bets) void refreshBets()
  }, [bets])
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      await reload()
      await refreshBets()
      await refreshHogbucks()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card data-testid="crew-pot">
      <CardHeader title="Crew pot" subtitle="Dues and missed stakes. It only buys the crew’s banner things. Nobody’s paid back from it." actions={<HogAmount n={data.pot} className="text-xl font-bold" />} />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Input className="w-24 tabular-nums" inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} aria-label="Hogbucks to chip in" />
          <Button
            size="sm"
            disabled={busy || !!problem}
            title={problem ?? undefined}
            onClick={() =>
              void act(async () => {
                await hogbucksCloud.crewDues(crew.id, n, key)
                setKey(tapKey())
              })
            }
            data-testid="crew-dues"
          >
            <Coins className="size-3.5" /> Chip in
          </Button>
          {problem && n > 0 && <span className="text-xs text-ink-faint">{problem}</span>}
        </div>
        <ul className="space-y-2">
          {CREW_ITEMS.filter((i) => i.ready).map((item) => {
            const owned = data.owned.includes(item.id)
            const why = crewBuyProblem(item, data.pot, data.owned, captain)
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="crew-upgrade">
                <span className="min-w-0 flex-1">
                  <b>{item.name}</b> <span className="text-ink-dim">{item.blurb}</span>
                </span>
                {owned ? (
                  <span className="text-xs text-good">On the banner</span>
                ) : captain ? (
                  <Button size="sm" variant="ghost" disabled={busy || !!why} title={why ?? undefined} onClick={() => void act(() => hogbucksCloud.crewBuy(crew.id, item.id, tapKey()))}>
                    Buy for {hogbucks(item.price)}
                  </Button>
                ) : (
                  <span className="text-xs text-ink-faint">{hogbucks(item.price)} · the captain buys it</span>
                )}
              </li>
            )
          })}
        </ul>
        {data.potRows.length > 0 && (
          <ul className="divide-y divide-line border-t border-line text-xs text-ink-dim">
            {data.potRows.slice(0, 6).map((r, i) => (
              <li key={`${r.at}-${i}`} className="flex items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 truncate">
                  {r.kind === 'dues' ? `${r.userId === me ? 'You' : (r.name ?? 'A crew-mate')} chipped in` : r.kind === 'missed' ? 'A missed stake' : `Bought the ${CREW_ITEMS.find((x) => x.id === r.item)?.name.toLowerCase() ?? 'upgrade'}`}
                </span>
                <HogAmount n={r.amount} sign coin={false} className={cn('text-sm', r.amount > 0 ? 'text-good' : 'text-bad')} />
              </li>
            ))}
          </ul>
        )}
        {msg && <p className="text-sm text-bad">{msg}</p>}
      </CardBody>
    </Card>
  )
}

function Bounties({ crew, me, data, reload }: { crew: Crew; me: string | null; data: CrewHogbucks; reload: () => Promise<void> }) {
  const wallet = useHogbucks((s) => s.me)
  const bets = useBets((s) => s.mine)
  const now = useNow(60_000)
  const [posting, setPosting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      await reload()
      await refreshBets()
      await refreshHogbucks()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card data-testid="crew-bounties">
      <CardHeader
        title="Bounties"
        subtitle="A head to head anyone in the crew can enter by putting up the same stake. The winner gets the pot, up to what they can take today."
        actions={
          <Button size="sm" onClick={() => setPosting(true)} disabled={!me}>
            <Trophy className="size-3.5" /> Put one up
          </Button>
        }
      />
      <CardBody className="space-y-3">
        {data.bounties.length === 0 ? (
          <p className="text-sm text-ink-dim">No bounties. Put one up for next week: most zone minutes, or most kilojoules.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.bounties.map((b) => (
              <BountyRow key={b.id} bet={b} me={me ?? ''} now={now} busy={busy} problem={wallet && bets ? stakeProblem(b.stake, { wagerable: bets.wagerable, balance: wallet.balance, owed: wallet.owed }) : 'Finding your piggy bank…'} onEnter={() => void act(() => hogbucksCloud.enterBounty(b.id))} />
            ))}
          </ul>
        )}
        {msg && <p className="text-sm text-bad">{msg}</p>}
        <p className="text-xs text-ink-faint" data-testid="hog-cap-line">
          {HOG_CAP_LINE} {WAGERABLE_LINE}
        </p>
      </CardBody>
      <PostBounty open={posting} crew={crew} onClose={() => setPosting(false)} onPosted={() => void act(async () => undefined)} />
    </Card>
  )
}

function BountyRow({ bet, me, now, busy, problem, onEnter }: { bet: HogBet; me: string; now: number; busy: boolean; problem: string | null; onEnter: () => void }) {
  const ins = bet.riders.filter((r) => r.status === 'in')
  const mineIn = ins.some((r) => r.userId === me)
  const done = bet.status === 'settled' || bet.status === 'void'
  const canEnter = bet.status === 'open' && !mineIn && now < bet.startsAt
  const winners = betWinners(bet)
  return (
    <li className="space-y-1 py-2 text-sm" data-testid="bounty-row">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          <b>{METRIC_WORDS[bet.metric].challenge}</b> · {new Date(bet.startsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })} week · {hogbucks(bet.stake)} each, {hogbucks(bet.stake * ins.length)} in it
        </span>
        {canEnter && (
          <Button size="sm" disabled={busy || !!problem} title={problem ?? undefined} onClick={onEnter} data-testid="bounty-enter">
            Get in for {hogbucks(bet.stake)}
          </Button>
        )}
      </div>
      {/* why not, as text too: a touch screen has no tooltip */}
      {canEnter && problem && (
        <div className="text-xs text-ink-faint" data-testid="bounty-enter-why">
          {problem}
        </div>
      )}
      <div className="text-xs text-ink-dim">
        {done
          ? // the order for everyone; a number only where the database gives it (the rider's own, and friends')
            ins
              .filter((r) => r.rank !== null)
              .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
              .map((r) => `${r.rank}. ${r.userId === me ? 'You' : r.name}${r.score !== null ? ` ${scoreText(bet.metric, r.score)}` : ''}${winners.includes(r.userId) ? ' (won)' : ''}`)
              .join(' · ') || betState(bet, me, now)
          : `${ins.map((r) => (r.userId === me ? 'You' : r.name)).join(', ')} · ${betState(bet, me, now)}`}
      </div>
    </li>
  )
}

function PostBounty({ open, crew, onClose, onPosted }: { open: boolean; crew: Crew; onClose: () => void; onPosted: () => void }) {
  const wallet = useHogbucks((s) => s.me)
  const bets = useBets((s) => s.mine)
  const [metric, setMetric] = useState<BetMetric>('zone')
  const [stake, setStake] = useState('200')
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const n = Number(stake)
  const problem = wallet && bets ? stakeProblem(n, { wagerable: bets.wagerable, balance: wallet.balance, owed: wallet.owed }) : 'Finding your piggy bank…'
  const post = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await hogbucksCloud.postBounty(crew.id, metric as 'zone' | 'kj', n, key)
      setKey(tapKey())
      onPosted()
      onClose()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Put up a bounty"
      description="Next week, Monday to Sunday (UTC). Anyone in the crew gets in with the same stake until it starts; the most takes everything in it."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !!problem} onClick={() => void post()} data-testid="bounty-post">
            Put it up
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="On" hint={`${METRIC_WORDS[metric].blurb} Once it’s settled the crew sees who came where; only friends see the numbers.`}>
          <Segmented<BetMetric> ariaLabel="What the bounty is on" value={metric} onChange={setMetric} options={BOUNTY_METRICS.map((m) => ({ value: m, label: METRIC_WORDS[m].challenge }))} />
        </Field>
        <Field label="Stake" hint={problem ?? 'Held now; back to you if nobody gets in.'}>
          <Input className="w-28 tabular-nums" inputMode="numeric" value={stake} onChange={(e) => setStake(digits(e.target.value))} aria-label="Stake in Hogbucks" />
        </Field>
        <p className="text-xs text-ink-faint">
          {HOG_CAP_LINE} {WAGERABLE_LINE}
        </p>
        {msg && <p className="text-sm text-bad">{msg}</p>}
      </div>
    </Dialog>
  )
}
