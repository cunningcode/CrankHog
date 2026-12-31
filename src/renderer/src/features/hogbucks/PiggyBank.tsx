import { gameBonusWords } from '@game/state'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { HeartPulse, Info } from 'lucide-react'
import type { LedgerRow } from '@cloud/hogbucks'
import { hogState, utcDay } from '@core/hogbucks/hungry'
import { ledgerWorkout } from '@core/hogbucks/plan'
import { shopItem } from '@core/hogbucks/shop'
import { hogDayDouble, hogDayNow } from '@core/hogbucks/big-hog-unlocks'
import { HYPE_ITEM } from '@core/hogbucks/hype'
import { SHAVE_ITEM, trayItem } from '@core/hogbucks/tray'
import { isLineItem, itemName } from '@core/hogbucks/dares'
import { hogbucks, nextRank } from '@core/hogbucks/ranks'
import { coversThisWeek, earnedByWeek } from '@core/hogbucks/weeks'
import { DEFAULT_RATES, ZONE_SHORT } from '@core/hogbucks/rates'
import { lowerWaitsUntil, ZONE_SOURCE_WORDS, wantsBirthday } from '@core/hogbucks/zones'
import { useCloud } from '../../cloud/runtime'
import { bookShown } from '../../community/crew-race'
import { useCommunity } from '../../community/runtime'
import { currentProfile, saveMaxHr, updateProfile } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { moreLedger } from '../../hogbucks/earn-pass'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { daresShown } from '../../hogbucks/dares-shown'
import { useHogbucks } from '../../hogbucks/store'
import { useUnlocks } from '../../hogbucks/big-hog-unlocks'
import { seenMax, SEEN_KEY, type SeenMax } from '../../hogbucks/zone-inputs'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Dialog } from '../../ui/Dialog'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { BetsCard } from './Bets'
import { HogAmount, HogCoin, Odometer, RankLine } from './HogCoin'
import { hrZoneVar } from '../../ui/zones'

// The piggy bank (You → Piggy bank): what the rider can spend, the lifetime
// meter (earned from minutes, never what was spent), their rank, the zones
// their minutes are paid by, and everything that came in and went out. Hogbucks
// need an account, like Community.

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const shortDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function PiggyBank() {
  const signedIn = useCloud((s) => s.status.signedIn)
  const available = useCloud((s) => s.status.available)
  const navigate = useNavigate()
  const me = useHogbucks((s) => s.me)
  const loaded = useHogbucks((s) => s.loaded)
  const error = useHogbucks((s) => s.error)
  useEffect(() => {
    if (signedIn) void refreshHogbucks()
  }, [signedIn])

  if (!available) return <Note>Hogbucks come with a CrankHog account, which this build doesn’t have.</Note>
  if (!signedIn)
    return (
      <Card className="mt-4 max-w-3xl" data-testid="piggy-bank-signed-out">
        <CardBody className="space-y-3 py-6">
          <div className="flex items-center gap-2 font-display text-xl font-semibold">
            <HogCoin className="size-6" /> Hogbucks
          </div>
          <p className="text-ink-dim">Every minute you train pays Hogbucks, more in the harder zones. They live in your CrankHog account, so sign in to start earning.</p>
          <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })}>
            Sign in or sign up
          </Button>
        </CardBody>
      </Card>
    )
  if (!me) return <Note>{error ? `Your piggy bank couldn’t load: ${error}` : loaded ? 'Your piggy bank isn’t there yet. It comes with your next sync.' : 'Loading…'}</Note>

  return (
    <div className="mt-4 max-w-5xl space-y-4" data-testid="piggy-bank">
      <Header />
      <HungryHog />
      <div className="grid gap-4 lg:grid-cols-2">
        <Zones />
        <Weeks />
      </div>
      {/* bets are left out of the iPhone build, for App Review */}
      {bookShown() && <BetsCard />}
      <Ledger />
      <RideScreen />
      <HowItWorks />
      <BirthdayQuestion />
    </div>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="py-16 text-center text-sm text-ink-dim">{children}</div>
}

function Header() {
  const me = useHogbucks((s) => s.me)!
  const next = nextRank(me.earned)
  const unlocks = useUnlocks((s) => s.unlocks)
  const now = useNow(60_000)
  const hogDay = hogDayNow(unlocks, now)
  return (
    <Card>
      <CardBody className="grid gap-5 py-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="min-w-0">
          <div className="eyebrow text-ink-faint">Piggy bank</div>
          <HogAmount n={me.balance} className={cn('mt-1 text-5xl font-bold', me.balance < 0 && 'text-bad')} />
          <div className="mt-1 text-sm text-ink-dim">
            {me.balance < 0 ? (daresShown() ? 'You lost a dare: earn it back before you can buy anything.' : 'Below zero: earn it back before you can buy anything.') : 'What you can spend.'} Earning since {day(me.startedAt)}.
          </div>
          {me.owed > 0 && (
            <div className="mt-1 text-sm text-ink-dim" data-testid="hogbucks-owed">
              You owe {hogbucks(me.owed)} from a deleted workout. Your next workouts pay it off before anything reaches the piggy bank.
            </div>
          )}
          {hogDay && (
            <div className="mt-1 text-sm font-semibold text-accent" data-testid="hogbucks-hog-day">
              Hog Day: the Big Hog grew, so hog of the week, a crew race finish and the {bookShown() ? 'FTP jackpot' : 'FTP bonus'} pay double this weekend (UTC).
            </div>
          )}
        </div>
        <div className="min-w-0 border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <div className="eyebrow text-ink-faint">Lifetime meter</div>
          <div className="mt-1 flex flex-wrap items-center gap-4">
            <Odometer n={me.earned} />
            <RankLine earned={me.earned} />
          </div>
          <div className="mt-1 text-sm text-ink-dim">
            Earned from minutes, and spending never touches it. <b className="font-display text-ink">{hogbucks(me.earnedYear)}</b> this year.
          </div>
          {next && (
            <div className="mt-2 max-w-sm">
              <div className="h-1.5 overflow-hidden rounded-full bg-panel-3">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(next.share * 100)}%` }} />
              </div>
              <div className="mt-1 text-xs text-ink-faint">
                {hogbucks(next.toGo)} to {next.rank.name}
              </div>
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

/** The hungry hog: a warning in the last four days before it wakes, and what it's eating once awake. */
function HungryHog() {
  const me = useHogbucks((s) => s.me)!
  const ledger = useHogbucks((s) => s.ledger)
  const now = useNow(60_000)
  if (!me.lastWorkout || me.balance <= 0) return null
  const last = utcDay(Date.parse(`${me.lastWorkout}T00:00:00Z`))
  const today = utcDay(now)
  const eaten = me.hungryFrom ? -ledger.filter((r) => r.kind === 'hungry' && r.dated !== null && new Date(r.dated).toISOString().slice(0, 10) >= me.hungryFrom!).reduce((a, r) => a + r.amount, 0) : 0
  const s = hogState(last, today, me.hungryBase, eaten, me.balance)
  if (!s.awake && s.wakesInDays > 4) return null
  return (
    <div className="rounded-2xl border border-warn/50 bg-warn/10 px-5 py-3 text-sm" data-testid="hungry-hog">
      {s.awake ? (
        <>
          <b>The hungry hog is eating your Hogbucks.</b> It’s had {hogbucks(s.eaten)} so far{s.nextBite > 0 ? ` and takes ${hogbucks(s.nextBite)} tomorrow` : ''}. Any workout puts it back to sleep.
        </>
      ) : (
        <>
          <b>The hungry hog wakes in {s.wakesInDays === 1 ? 'a day' : `${s.wakesInDays} days`}.</b> Two weeks without a workout and it starts nibbling your piggy bank: 1, then 2, then 4 a day, up to half. Any workout keeps it asleep.
        </>
      )}
    </div>
  )
}

/** The zones minutes are paid by: where they come from, the bpm of each, and what a minute in each pays. */
function Zones() {
  const pay = useHogbucks((s) => s.payZones)
  const best = useHogbucks((s) => s.bestZones)
  const rates = useHogbucks((s) => s.me?.rates ?? DEFAULT_RATES)
  const [seen, setSeen] = useState<{ maxHr: number; rides: number } | null>(null)
  const [profileMax, setProfileMax] = useState<number | null>(null)
  useEffect(() => {
    void db()
      .kv.get(SEEN_KEY)
      .then((r) => setSeen(seenMax((r?.value as SeenMax[] | undefined) ?? [], Date.now())))
    void currentProfile().then((p) => setProfileMax(p?.maxHr ?? null))
  }, [pay])
  if (!pay) return null
  const waits = best ? lowerWaitsUntil(pay, best) : null
  const worn = pay.source === 'garmin' || pay.source === 'whoop'
  // what rides have seen raises only the zones pay uses, never the ones shown (a typed max aside), so it's offered as
  // the rider's max, over the one in use (a typed max only counts when it's the one used); a Garmin's or WHOOP's come first
  const typed = pay.source === 'set' ? profileMax : null
  const offer = !worn && seen && ((typed === null && pay.floored) || seen.maxHr > (typed ?? pay.maxHr) + 2) ? seen.maxHr : null
  const rows = pay.bottoms.map((lo, i) => ({ short: ZONE_SHORT[i], lo, hi: i < pay.bottoms.length - 1 ? pay.bottoms[i + 1]! - 1 : null, rate: rates[i] ?? DEFAULT_RATES[i] ?? i + 1, i }))
  return (
    <Card data-testid="hogbucks-zones">
      <CardHeader
        title="Your zones"
        subtitle={`${ZONE_SOURCE_WORDS[pay.source]} · Max ${pay.maxHr} bpm${pay.floored ? ' (raised to fit what your strap has seen)' : ''}`}
        actions={
          // the rider's Garmin's or WHOOP's come first, and a max of their own overrules them (Settings)
          <Link to="/settings" search={{ tab: 'athlete', field: 'maxHr' }} className="text-sm font-semibold text-accent hover:underline">
            {pay.source === 'set' ? 'Change' : worn ? 'Use your own' : 'Set yours'}
          </Link>
        }
      />
      <CardBody>
        <table className="w-full text-sm">
          <thead>
            <tr className="eyebrow text-left text-ink-faint">
              <th className="py-1 font-normal">Zone</th>
              <th className="py-1 font-normal">Heart rate</th>
              <th className="py-1 text-right font-normal">A minute pays</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.i} className="border-t border-line">
                <td className="py-1">
                  <span className="inline-flex items-center gap-2">
                    <span className="size-2.5 rounded-sm" style={{ background: hrZoneVar(r.i) }} aria-hidden />
                    {r.short}
                  </span>
                </td>
                <td className="py-1 tabular-nums text-ink-dim">{r.hi === null ? `${r.lo}+` : `${r.lo}–${r.hi}`} bpm</td>
                <td className="py-1 text-right">
                  <HogAmount n={r.rate} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-ink-faint">
          {pay.own ? 'Your Garmin’s own zones, from its FIT files. ' : 'Garmin’s zones, from 50 % of your max heart rate up. '}
          Anything under Zone 1 pays as Zone 1. Rides without heart rate pay by your power zones, and anything with neither at the Zone 2 rate.
        </p>
        {waits && (
          <p className="mt-2 text-xs text-ink-dim">Your newest numbers would pay more. Zones that pay more change at most once every 30 days, so they apply on {shortDay(waits)}.</p>
        )}
        {offer && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm">
            <HeartPulse className="size-4 text-hr" />
            <span className="flex-1">
              Your rides have held {offer} bpm for 10 seconds. Use {offer} as your max heart rate?
            </span>
            <Button size="sm" variant="secondary" onClick={() => void saveMaxHr(offer).then(() => refreshHogbucks())}>
              Use {offer}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  )
}

/** Hogbucks earned from minutes each week, for the weeks the loaded list covers. */
function Weeks() {
  const ledger = useHogbucks((s) => s.ledger)
  const more = useHogbucks((s) => s.more)
  const earned = useHogbucks((s) => s.me?.earned ?? 0)
  const today = useNow(60_000)
  // the same weeks the top bar's "this week" counts (core/hogbucks/weeks.ts), and by the same rule only the weeks the
  // pages read hold all of (no list read yet holds none): a week partly read shows no figure, as the top bar's card
  const weeks = useMemo(() => {
    const read = ledger.length > 0 || earned === 0
    return earnedByWeek(ledger, today, 8).map((w) => ({ ...w, known: read && coversThisWeek(ledger, more, w.at) }))
  }, [ledger, more, earned, today])
  const top = Math.max(1, ...weeks.map((w) => (w.known ? w.n : 0)))
  return (
    <Card>
      <CardHeader title="Earned each week" subtitle="From minutes, the last eight weeks" />
      <CardBody>
        <div className="flex h-36 items-end gap-2" role="img" aria-label={weeks.map((w) => `${shortDay(w.at)}: ${w.known ? hogbucks(w.n) : 'not read yet'}`).join(', ')}>
          {weeks.map((w) => (
            <div key={w.at} className="flex flex-1 flex-col items-center gap-1" data-testid="week-bar">
              <div className="font-display text-[11px] tabular-nums text-ink-dim">{w.known && w.n > 0 ? hogbucks(w.n) : ''}</div>
              <div className={cn('w-full rounded-t', w.known ? 'bg-accent' : 'bg-line')} style={{ height: `${w.known ? Math.max(w.n > 0 ? 3 : 1, (w.n / top) * 100) : 1}px` }} />
              <div className="text-[10px] text-ink-faint">{shortDay(w.at)}</div>
            </div>
          ))}
        </div>
      </CardBody>
    </Card>
  )
}

/** The workout a row is for: a payment Garmin's row took over from intervals.icu's copy names the Garmin row. */
function rowWorkout(r: LedgerRow) {
  return ledgerWorkout(r)
}

/** Each row of the piggy bank's list, in words. `bets` false (the iPhone build): a bet's rows in plain words, never betting's. */
function rowWords(r: LedgerRow, names: Map<string, string>, friends: Map<string, string>, bets = true): string {
  const w = rowWorkout(r)
  const name = w ? (names.get(`${w.kind}:${w.key}`) ?? (w.kind === 'db:rides' ? 'A ride' : 'A workout')) : ''
  // Garmin's brand rules: a payment for a Garmin Connect activity credits "Garmin [device model]"
  const credit = typeof r.detail?.credit === 'string' ? ` · ${r.detail.credit}` : ''
  switch (r.kind) {
    case 'earn':
      return `${name} · zone minutes${credit}`
    case 'clawback':
      return `${name} deleted · taken back`
    case 'floor':
      return 'Kept at zero after a deleted workout (the rest is owed)'
    case 'repay':
      return 'Paying back a deleted workout'
    case 'ftp': {
      const d = r.detail as { from?: number; to?: number } | null
      return hogDayDouble(r.detail, d?.from && d.to ? `${bets ? 'FTP jackpot' : 'FTP bonus'} · ${d.from} W to ${d.to} W` : bets ? 'FTP jackpot' : 'FTP bonus')
    }
    case 'hungry':
      return 'The hungry hog ate'
    case 'fed':
      return 'The hungry hog gave it back (a workout turned up)'
    case 'adjust':
      return 'A correction'
    case 'buy': {
      const item = typeof r.detail?.item === 'string' ? r.detail.item : ''
      if (item === SHAVE_ITEM) return 'Shaved off the mustache'
      return `Bought ${shopItem(item)?.name ?? 'something in the shop'}`
    }
    case 'burn':
      return 'Set on fire on the burn pile'
    case 'send': {
      // a gift or prank from the watch tray, for a friend riding
      if (r.detail?.item === 'gift-tailwind') return `A tailwind for ${(typeof r.detail?.rider === 'string' ? friends.get(r.detail.rider) : undefined) ?? 'a friend'}, watching them ride`
      // a treat tossed to their pet (hogbucks_toss_treat)
      if (r.detail?.item === 'pet-treat') return `A treat for ${(typeof r.detail?.rider === 'string' ? friends.get(r.detail.rider) : undefined) ?? 'a friend'}’s pet, watching them ride`
      const item = trayItem(typeof r.detail?.item === 'string' ? r.detail.item : '')
      const rider = typeof r.detail?.rider === 'string' ? friends.get(r.detail.rider) : undefined
      return `${item?.name ?? 'A gift'} for ${rider ?? 'a friend'}, watching them ride`
    }
    case 'tip': {
      const item = trayItem(typeof r.detail?.item === 'string' ? r.detail.item : '')
      const from = typeof r.detail?.from === 'string' ? friends.get(r.detail.from) : undefined
      if (r.detail?.item === HYPE_ITEM) return 'The hype train: you finished the workout'
      return `${item?.id === 'gift-bottle' ? 'A water bottle' : 'A tip'} from ${from ?? 'a friend'}, watching you ride`
    }
    // dares (core/hogbucks/dares.ts): a stake held, given back, won or lost
    case 'pool':
    case 'stake_back':
    case 'dare_won':
    case 'dare_lost':
      return bets ? dareWords(r, friends) : plainDareWords(r)
    case 'stake':
      if (typeof r.detail?.dare === 'string') return bets ? dareWords(r, friends) : plainDareWords(r)
      // a friend's hype train is on the iPhone too, and says so; a bet's stake there is only "Held"
      return bets || r.ref.startsWith('stake:hype:') ? stakeWords(r) : 'Held'
    case 'refund':
      // a roast that couldn't play (the coach shelf's, *_hogbucks_shop_coach.sql): not a bet's, so the same words everywhere
      if (r.detail?.item === 'coach-roast') return 'A roast that couldn’t play · back'
      if (!bets) return 'Back'
      return r.detail?.why === 'declined'
        ? 'A challenge turned down · stake back'
        : r.detail?.why === 'cancelled'
          ? 'A bet called off · stake back'
          : r.detail?.why === 'called it'
            ? 'Called your shot and landed it · stake back'
            : r.detail?.why === 'cap'
              ? 'Back: past what they could win today'
              : 'A stake back'
    case 'win':
      if (!bets) return 'Won'
      return r.detail?.kind === 'bounty' ? 'Won a bounty' : r.detail?.kind === 'h2h' ? 'Won a head to head' : 'Won a bet on the crew race'
    case 'bighog':
      return r.detail?.house === true ? (bets ? 'The house hog’s cut, to the Big Hog' : 'To the Big Hog') : 'Fed the Big Hog'
    case 'dues':
      return 'Chipped into the crew pot'
    case 'side': {
      // a Hog Day double's ref is `hogday:` + the first payment's
      const ref = r.ref.replace(/^hogday:/, '')
      // *_friend_invites.sql
      const friend = (typeof r.detail?.friend === 'string' ? friends.get(r.detail.friend) : undefined) ?? 'a friend'
      if (ref.startsWith('invite:')) return `Brought ${friend} to CrankHog`
      if (ref === 'invited') return `Joined by ${friend}’s invite`
      return hogDayDouble(r.detail, ref.startsWith('hogweek:') ? 'Hog of the week' : ref.startsWith('race:') ? `Finished ${typeof r.detail?.name === 'string' ? r.detail.name : 'the crew race'}` : (gameBonusWords(ref) ?? 'A bonus'))
    }
  }
}

/** A dare's row (core/hogbucks/dares.ts): a stake held, given back, won or lost. */
function dareWords(r: LedgerRow, friends: Map<string, string>): string {
  const item = typeof r.detail?.item === 'string' && isLineItem(r.detail.item) ? itemName(r.detail.item) : 'A dare'
  const who = (k: string) => (typeof r.detail?.[k] === 'string' ? friends.get(r.detail[k] as string) : undefined) ?? 'a friend'
  if (r.kind === 'stake') return typeof r.detail?.rider === 'string' ? `${item} for ${who('rider')} · stake held` : `${item} from ${who('from')} · stake held`
  if (r.kind === 'pool') return `Chipped into ${who('rider')}’s thunderstorm`
  if (r.kind === 'stake_back') return `${item} · stake back`
  if (r.kind === 'dare_won') return `${item} · won${typeof r.detail?.from === 'string' ? ` from ${who('from')}` : ''}`
  return `${item} · lost${typeof r.detail?.to === 'string' ? ` to ${who('to')}` : ''}`
}

/** A dare's row in the iPhone app, which has no dares: one from the rider's Mac is still in the list, so its sum adds up. */
function plainDareWords(r: LedgerRow): string {
  return r.kind === 'stake' ? 'With friends on another device · held' : r.kind === 'stake_back' ? 'With friends on another device · back' : 'With friends on another device'
}

/** A stake held: on a bet, the crew book, or a friend's hype train. */
function stakeWords(r: LedgerRow): string {
  if (r.ref.startsWith('stake:hype:')) return 'On a friend’s hype train · held'
  if (r.ref.startsWith('stake:crewbet:')) return 'On the crew race · held'
  const kind = r.detail?.kind
  return kind === 'call' ? 'Called a shot · held' : kind === 'bounty' ? 'Into a bounty · held' : 'On a head to head · held'
}

function Ledger() {
  const ledger = useHogbucks((s) => s.ledger)
  const more = useHogbucks((s) => s.more)
  // friends' names for gifts sent and tips in (a friend no longer one is "a friend")
  const list = useCommunity((s) => s.friends)
  const friends = useMemo(() => new Map(list.map((f) => [f.userId, f.name])), [list])
  const [names, setNames] = useState(new Map<string, string>())
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const want = ledger.flatMap((r) => {
      const w = rowWorkout(r)
      return w && !names.has(`${w.kind}:${w.key}`) ? [w] : []
    })
    if (want.length === 0) return
    void (async () => {
      const next = new Map(names)
      for (const w of want) {
        if (w.kind === 'db:rides') next.set(`${w.kind}:${w.key}`, (await db().rides.get(w.key))?.name ?? 'A ride')
        else {
          const a = await db().activities.get(w.key)
          next.set(`${w.kind}:${w.key}`, a?.label ?? a?.name ?? 'A workout')
        }
      }
      setNames(next)
    })()
  }, [ledger, names])
  return (
    <Card data-testid="hogbucks-ledger">
      <CardHeader title="In and out" subtitle="Newest first" />
      <CardBody>
        {ledger.length === 0 ? (
          <p className="py-4 text-sm text-ink-dim">Nothing yet. Your next workout pays, once it has synced.</p>
        ) : (
          <ul className="divide-y divide-line">
            {ledger.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-16 shrink-0 text-xs text-ink-faint">{shortDay(r.dated ?? r.at)}</span>
                <span className="min-w-0 flex-1 truncate">{rowWords(r, names, friends, bookShown())}</span>
                <HogAmount n={r.amount} sign coin={false} className={cn('text-base', r.amount > 0 ? 'text-good' : r.amount < 0 ? 'text-bad' : 'text-ink-dim')} />
              </li>
            ))}
          </ul>
        )}
        {more && (
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            disabled={loading}
            onClick={() => {
              setLoading(true)
              void moreLedger().finally(() => setLoading(false))
            }}
          >
            Show more
          </Button>
        )}
      </CardBody>
    </Card>
  )
}

/** Where the ride screen's counter shows (per device): with the controls, always, or never. */
function RideScreen() {
  const mode = useSettings((s) => s.hogbucks.liveChip)
  return (
    <Card>
      <CardHeader title="On the ride screen" subtitle="A small counter of this ride’s Hogbucks and what a minute pays now" />
      <CardBody>
        <Segmented<'peek' | 'always' | 'off'>
          ariaLabel="Hogbucks counter on the ride screen"
          value={mode}
          onChange={(v) => void patchSettings({ hogbucks: { ...settingsStore.getState().hogbucks, liveChip: v } })}
          options={[
            { value: 'peek', label: 'With the controls' },
            { value: 'always', label: 'Always' },
            { value: 'off', label: 'Off' },
          ]}
        />
        <p className="mt-2 text-xs text-ink-faint">With the controls, it shows when you move the pointer and fades with them.</p>
      </CardBody>
    </Card>
  )
}

function HowItWorks() {
  return (
    <Card>
      <CardHeader title="How Hogbucks work" />
      <CardBody className="space-y-2 text-sm text-ink-dim">
        <p>
          <Info className="mr-1 inline size-3.5 align-[-2px]" />
          Every workout pays for its minutes: 1 a minute in Zone 1 up to 7 in Zone 5, by your heart rate in Garmin’s five zones (power on rides without a strap). Rides here, FIT files and intervals.icu all count, every sport, once each.
        </p>
        <p>Everyone starts from zero: only workouts from the day you started earning count, but one done since then pays whenever it arrives, so connecting intervals.icu later still pays.</p>
        <p>The lifetime meter only ever counts minutes trained, so it’s the number friends see on your profile. Your piggy bank is what you can spend.</p>
        <p>Deleting a workout takes its Hogbucks back. Two weeks with no workout wakes the hungry hog, which eats a little of your piggy bank each day until you train again.</p>
      </CardBody>
    </Card>
  )
}

/**
 * The one-time question, when nothing better than a guess sets the zones (no heart rate numbers set, no Garmin or
 * intervals.icu, too few rides with heart rate): the birthday, which goes in Athlete & FTP and is only used for zones.
 */
function BirthdayQuestion() {
  const pay = useHogbucks((s) => s.payZones)
  const asked = useSettings((s) => s.hogbucks.birthdayAsked)
  const [date, setDate] = useState('')
  const open = !!pay && wantsBirthday(pay) && !asked
  const close = () => void patchSettings({ hogbucks: { ...settingsStore.getState().hogbucks, birthdayAsked: true } })
  const save = async () => {
    const y = Number(date.slice(0, 4))
    if (date && y > 1900) await updateProfile({ birthDate: date, birthYear: y })
    close()
    await refreshHogbucks()
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title="When’s your birthday?"
      description="It only sets your starting heart-rate zones, until your Garmin or your own numbers know better. Friends never see it."
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Skip
          </Button>
          <Button variant="primary" disabled={!date} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-line bg-panel-2 px-3 py-2" aria-label="Birthday" data-testid="birthday-input" />
      <p className="mt-2 text-xs text-ink-faint">You can change it, or set your heart-rate numbers, in Settings → Athlete &amp; FTP.</p>
    </Dialog>
  )
}
