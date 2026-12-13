// The crew's book on the race's bike splits. Play money: CrankHog never holds
// or moves any, and riders settle up between themselves. Or Hogbucks (Ray's
// tweak: dollars stay, as the book had them): held as a bet is placed and
// taken, and graded and paid by the database when the results are in, so they
// never go into who owes whom; a Hogbucks bet never names either party, and
// the bookie takes them only once they say so. The odds come from
// each rider's line (their own device's prediction and their coach's take),
// which moves on Mondays; the board shows what each price was before the
// move, and where the most money is. A bet goes to the crew's bookie when
// there is one, or is offered to the crew for anyone to take. Nobody is paid
// by their own slow ride on a line that names them (core/crew-race/book.ts
// checkBet, and the database again). After the race the app grades every bet
// (a stamp on each) and nets what each pair owes; whoever is owed marks it
// settled.
import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, HandCoins, Plus, X } from 'lucide-react'
import type { Crew } from '@cloud/community'
import type { CrewRace } from '@cloud/crew-race'
import { BOOK_MAX_ON_RIDER, BOOK_MAX_ON_RIDER_HOG, BOOK_MAX_PAYOUT, BOOK_MAX_PAYOUT_HOG, bookCapProblem, checkBet, describeBet, describeLeg, formatSplit, gradeBet, hogProfit, ledger, legRiders, STAKE_MAX_HOG, STAKE_MAX_USD, withMissingAsDns } from '@core/crew-race/book'
import { lineMove, lineOf, previousLine, resultsDueAt } from '@core/crew-race/card'
import { americanFromProb, fastestOdds, formatOdds, h2hOdds, lineMenu, parlayOdds, probUnder, profit, type Offer } from '@core/crew-race/odds'
import type { Bet, Leg, Line, Outcome, RaceResult } from '@core/crew-race/types'
import { HOG_CAP_LINE, stakeProblem, TAKER_MAX, WAGERABLE_LINE } from '@core/hogbucks/bets'
import { hogbucks } from '@core/hogbucks/ranks'
import { useCloud } from '../../../cloud/runtime'
import { community } from '../../../community/client'
import { refreshBets, useBets } from '../../../hogbucks/bets'
import { refreshHogbucks } from '../../../hogbucks/runtime'
import { tapKey } from '../../../hogbucks/shop'
import { useHogbucks } from '../../../hogbucks/store'
import { Switch } from '../../../ui/form'
import { Segmented } from '../../../ui/Segmented'
import { Button } from '../../../ui/Button'
import { Card, CardBody, CardHeader } from '../../../ui/Card'
import { cn } from '../../../ui/cn'
import { Input, Select } from '../../../ui/form'
import { useNow } from '../../../ui/useNow'
import { LiveFigure } from './LiveFigure'
import { changeTone, coachSays, money, signedTime, stakeWords } from './format'
import { Empty } from '../shared'
import type { CrewRaceState, useCrewRace } from './use-crew-race'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The alternative lines nearest the main one, three either side, in order. */
const nearest = (offers: readonly Offer[], mainS: number) => {
  const below = offers.filter((o) => o.lineS < mainS).slice(-3)
  const above = offers.filter((o) => o.lineS > mainS).slice(0, 3)
  return [...below, ...above]
}

/** Two legs are the same bet line (to swap one for the other on the slip). */
const sameLine = (a: Leg, b: Leg) => JSON.stringify({ ...a, odds: 0 }) === JSON.stringify({ ...b, odds: 0 })

/** A bet line's key, whatever its odds: where the money on it is added up. */
const legKey = (l: Leg) => (l.market === 'ou' ? `ou|${l.rider}|${l.side}|${l.lineS}` : l.market === 'h2h' ? `h2h|${l.rider}|${l.other}` : `fastest|${l.rider}`)

function OddsButton({ leg, label, said, slip, onToggle, blocked, was = null, hot = false }: { leg: Leg; label: string; said: string; slip: readonly Leg[]; onToggle: (l: Leg) => void; blocked: string | null; was?: number | null; hot?: boolean }) {
  const on = slip.some((l) => sameLine(l, leg))
  const moved = was !== null && was !== leg.odds
  return (
    <button
      type="button"
      disabled={!!blocked}
      title={blocked ?? undefined}
      onClick={() => onToggle(leg)}
      className={cn(
        'relative flex min-w-[7.5rem] items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-35',
        on ? 'border-board bg-board text-night' : 'border-board/25 text-board hover:bg-board/10',
      )}
      aria-pressed={on}
      aria-label={`${said} at ${formatOdds(leg.odds)}${moved ? `, was ${formatOdds(was)}` : ''}${hot ? ', most money' : ''}${blocked ? `. ${blocked}` : ''}`}
    >
      <span className="truncate">{label}</span>
      <span className="flex flex-col items-end leading-tight">
        <span className="font-display tabular-nums">{formatOdds(leg.odds)}</span>
        {moved && (
          <span className={cn('text-[9px] tabular-nums', on ? 'text-night/60' : 'text-board/55')} title="The price at last week’s line">
            was {formatOdds(was)}
          </span>
        )}
      </span>
      {hot && <span className="absolute -right-1.5 -top-2 rounded border border-night bg-board px-1 text-[9px] font-bold uppercase tracking-wide text-night">Most money</span>}
    </button>
  )
}

/** A bet's outcome, stamped on it. */
function Stamp({ outcome, profit: won, open, hog = false }: { outcome: Outcome; profit: number; open: boolean; hog?: boolean }) {
  const [text, tone] =
    outcome === 'won'
      ? [`Won ${hog ? hogbucks(won) : money(won)}`, 'border-good text-good']
      : outcome === 'lost'
        ? ['Lost', 'border-bad text-bad']
        : outcome === 'push'
          ? ['Push', 'border-ink-faint text-ink-faint']
          : outcome === 'void'
            ? ['Void', 'border-ink-faint text-ink-faint']
            : open
              ? ['On', 'border-accent text-accent']
              : ['Waiting', 'border-ink-faint text-ink-faint']
  return <span className={cn('inline-block -rotate-3 rounded border-2 px-1.5 py-0.5 font-display text-[11px] font-bold uppercase tracking-wider', tone)}>{text}</span>
}

export function Book({ crew, race, state, me, people, reload }: { crew: Crew; race: CrewRace; state: CrewRaceState; me: string | null; people: ReadonlyMap<string, string>; reload: () => Promise<void> }) {
  const now = useNow(30_000)
  /** The riders whose extra lines are open. */
  const [more, setMore] = useState<ReadonlySet<string>>(new Set())
  const toggleMore = (id: string) =>
    setMore((m) => {
      const next = new Set(m)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const [slip, setSlip] = useState<Leg[]>([])
  const [stake, setStake] = useState('10')
  const [via, setVia] = useState<Bet['via'] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  /** The bet just placed, and the odds the slip showed: the database stores its own price, which can be a step off. */
  const [placed, setPlaced] = useState<{ id: string; shown: number } | null>(null)
  const [askWho, setAskWho] = useState('')
  // dollars (play money, settled outside the app) or Hogbucks (held, and paid by CrankHog), where there's a piggy bank
  const hogOk = useCloud((s) => s.status.signedIn && s.status.available)
  const [currency, setCurrency] = useState<'usd' | 'hog'>('usd')
  const hog = hogOk && currency === 'hog'
  const [key, setKey] = useState(tapKey)
  const wallet = useHogbucks((s) => s.me)
  const myBets = useBets((s) => s.mine)

  const entries = state.entries
  // the book's lines as the database prices them (crew_race_field): before the start, everyone in the book now with
  // a line that isn't stale, riders kept apart from this one too; from the start, the field written down at the gun,
  // the same for everyone. Without it (not loaded yet), the lines on the cards
  const bookLines = useMemo(
    () =>
      state.field
        ? state.field.riders.map((r): Line => ({ userId: r.userId, centerS: r.centerS, sigmaS: r.sigmaS }))
        : entries.map((e) => lineOf(e.userId, e.shares && e.inBook ? e.card : null)).filter((l): l is Line => l !== null),
    [state.field, entries],
  )
  // the rows: the riders on this rider's page
  const lines = useMemo(() => bookLines.filter((l) => entries.some((e) => e.userId === l.userId)), [bookLines, entries])
  const fieldIds = useMemo(() => bookLines.map((l) => l.userId), [bookLines])
  const inBook = useMemo(() => new Set(fieldIds), [fieldIds])
  // who's fastest is priced over the whole book, as the database prices it
  const fastestAll = useMemo(() => fastestOdds(bookLines), [bookLines])
  const name = (id: string) => (id === me ? 'You' : (entries.find((e) => e.userId === id)?.name ?? people.get(id) ?? 'Rider'))
  /** A rider's name inside a sentence. */
  const inner = (id: string) => (id === me ? 'you' : name(id))
  // betting closes at the start, or at the first result if one comes in early
  const anyResult = entries.some((e) => e.result) || !!state.field?.riders.some((r) => r.result)
  const open = now < race.startsAt && !anyResult
  const bookie = race.bookieStatus === 'accepted' ? race.bookie : null
  const owner = crew.owner === me
  // Hogbucks go to the book only once its bookie takes them
  const usingVia: Bet['via'] = via ?? (bookie && bookie !== me && (!hog || state.hogBook) ? 'book' : 'offer')

  const bets = state.bets
  const closedField = !!state.field?.closed
  const results = useMemo(() => {
    const m = new Map<string, RaceResult>()
    // only the field's results, the same for every viewer: a rider kept apart from this one still counts
    for (const r of state.field?.riders ?? []) if (r.result) m.set(r.userId, r.result)
    // every rider in the field or named on a bet: one who never gave a result counts as not starting once results are due
    const named = new Set([...fieldIds, ...bets.flatMap((b) => b.legs.flatMap(legRiders))])
    return withMissingAsDns(m, [...named], now, resultsDueAt(race.raceOn))
  }, [state.field, fieldIds, bets, now, race.raceOn])
  const field = fieldIds
  const grade = (b: Bet) => gradeBet(b, results, field, { now, closesAt: race.startsAt, closed: closedField })

  // where the money is: every stake on a line, single bets and parlay legs alike
  const hot = useMemo(() => {
    const sums = new Map<string, number>()
    // dollars only: Hogbucks are left out, as the wire leaves them out of its "Most money"
    for (const b of bets) if (b.currency !== 'hog') for (const l of b.legs) sums.set(legKey(l), (sums.get(legKey(l)) ?? 0) + b.stake)
    let best: string | null = null
    for (const [k, v] of sums) if (v > 0 && (best === null || v > sums.get(best)!)) best = k
    return best
  }, [bets])

  const blockedFor = (leg: Leg): string | null => (me ? checkBet({ legs: [leg], bettor: me, via: 'offer', counter: null, bookie, inBook, currency: hog ? 'hog' : 'usd', hogBook: state.hogBook }) : 'Sign in to bet.')
  const toggle = (leg: Leg) => {
    setMsg(null)
    setPlaced(null)
    setSlip((s) => {
      if (s.some((l) => sameLine(l, leg))) return s.filter((l) => !sameLine(l, leg))
      // a fastest bike split goes on its own: it replaces the slip, and anything added after replaces it
      if (leg.market === 'fastest') return [leg]
      s = s.filter((l) => l.market !== 'fastest')
      // a rider's line replaces any other leg about them: a parlay's legs are each about a different rider
      const riders = new Set([leg.rider, ...(leg.market === 'h2h' ? [leg.other] : [])])
      const kept = s.filter((l) => !riders.has(l.rider) && !(l.market === 'h2h' && riders.has(l.other)))
      return [...kept, leg].slice(-6)
    })
  }

  const stakeN = Math.round(Number(stake))
  const stakeMax = hog ? STAKE_MAX_HOG : STAKE_MAX_USD
  const stakeOk = stakeN >= 1 && stakeN <= stakeMax
  const odds = slip.length > 0 ? parlayOdds(slip.map((l) => l.odds)) : 0
  const win = slip.length > 0 && stakeN >= 1 ? (hog ? hogProfit(stakeN, odds) : profit(stakeN, odds)) : 0
  const cur = hog ? 'hog' : 'usd'
  const amount = (x: number) => (hog ? hogbucks(x) : money(x))
  const slipProblem =
    me && slip.length > 0
      ? (checkBet({ legs: slip, bettor: me, via: usingVia, counter: null, bookie, inBook, currency: cur, hogBook: state.hogBook }) ??
        (usingVia === 'book' && stakeN >= 1 ? bookCapProblem(slip, odds, stakeN, state.bets, cur) : null) ??
        (hog && stakeN >= 1 ? (wallet && myBets ? stakeProblem(stakeN, { wagerable: myBets.wagerable, balance: wallet.balance, owed: wallet.owed, earned: wallet.earned }) : 'Finding your piggy bank…') : null) ??
        (hog && stakeN >= 1 && win < 1 ? 'Stake more: at these odds, whoever takes it would risk nothing.' : null) ??
        (hog && win > TAKER_MAX ? `A Hogbucks bet can win ${hogbucks(TAKER_MAX)} at most. Stake less.` : null))
      : null

  const act = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      after?.()
      await reload()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const place = () => {
    if (!stakeOk) return setMsg(hog ? 'A bet is 1 to 1,000 Hogbucks.' : 'A bet is $1 to $100.')
    if (slipProblem) return setMsg(slipProblem)
    setPlaced(null)
    void act(
      async () => {
        setPlaced({ id: await community.placeBet(race.id, usingVia, slip, odds, stakeN, cur, hog ? key : undefined), shown: odds })
        if (hog) {
          setKey(tapKey())
          await refreshBets()
          await refreshHogbucks()
        }
      },
      () => setSlip([]),
    )
  }

  const placedBet = placed ? (bets.find((b) => b.id === placed.id) ?? null) : null
  const offers = bets.filter((b) => b.via === 'offer' && b.counter === null && open)
  const matched = bets.filter((b) => b.counter !== null)
  // dollar bets only: Hogbucks bets are paid by CrankHog (ledger leaves them out too)
  const owed = ledger(matched, grade)
  // settled only for the amount owed now: a result changed since makes it a new debt
  const squared = (from: string, to: string, amount: number) => state.squares.find((s) => s.payer === from && s.payee === to && Math.abs(s.amount - amount) < 0.005)
  const allIn = matched.length > 0 && matched.filter((b) => b.currency !== 'hog').every((b) => grade(b).outcome !== 'pending')
  const crewIds = [...new Set([...entries.map((e) => e.userId), ...people.keys()])]
  const closed = now < race.startsAt ? 'Betting closed when the first result came in.' : 'Betting closed when the race started.'

  const offerRow = (o: Offer, l: Line, prev: Line | null) => {
    const under: Leg = { market: 'ou', rider: l.userId, side: 'under', lineS: o.lineS, odds: o.under }
    const over: Leg = { market: 'ou', rider: l.userId, side: 'over', lineS: o.lineS, odds: o.over }
    const p = prev ? probUnder(prev, o.lineS) : null
    return (
      <div key={o.lineS} className="flex flex-wrap items-center gap-2">
        <span className="w-14 font-display text-sm tabular-nums text-board/70">{formatSplit(o.lineS)}</span>
        <OddsButton leg={under} label="Under" said={describeLeg(under, name)} slip={slip} onToggle={toggle} blocked={open ? blockedFor(under) : closed} was={p === null ? null : americanFromProb(p)} hot={hot === legKey(under)} />
        <OddsButton leg={over} label="Over" said={describeLeg(over, name)} slip={slip} onToggle={toggle} blocked={open ? blockedFor(over) : closed} was={p === null ? null : americanFromProb(1 - p)} hot={hot === legKey(over)} />
      </div>
    )
  }

  return (
    <Card data-testid="race-book">
      <CardHeader
        title="The book"
        subtitle="Dollars are play money: CrankHog never holds or moves money, so settle up between yourselves. Hogbucks bets are held, and paid by CrankHog when the results are in."
        actions={
          <span className="inline-flex items-center gap-1.5 text-sm text-ink-dim">
            <HandCoins className="size-4" />
            {bookie ? `${name(bookie)} ${bookie === me ? 'run' : 'runs'} the book` : 'No bookie: bets go person to person'}
          </span>
        }
      />
      <CardBody className="space-y-5">
        {/* the bookie */}
        {race.bookieStatus === 'asked' && race.bookie === me && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent/40 bg-accent/5 p-3 text-sm">
            <span className="flex-1">You’ve been asked to run the book: every bet placed with the book is against you.</span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => community.answerBookie(race.id, true))}>
              Run the book
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.answerBookie(race.id, false))}>
              No thanks
            </Button>
          </div>
        )}
        {bookie === me && open && hogOk && (
          <div className="flex items-center gap-3 text-sm" data-testid="book-hogbucks">
            <Switch
              checked={state.hogBook}
              onChange={(v) =>
                void act(async () => {
                  await community.setBookHogbucks(race.id, v)
                  await refreshBets()
                })
              }
              disabled={busy}
              label="Take bets in Hogbucks"
            />
            <span>
              Take bets in Hogbucks <span className="text-ink-faint">· what each could pay is held from your piggy bank as it’s placed, up to {hogbucks(BOOK_MAX_PAYOUT_HOG)} a bet and {hogbucks(BOOK_MAX_ON_RIDER_HOG)} on any one rider</span>
            </span>
          </div>
        )}
        {owner && open && !bets.some((b) => b.via === 'book') && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {race.bookieStatus === 'asked' && race.bookie !== me && <span className="text-ink-dim">Waiting for {race.bookieName ?? 'them'} to say yes.</span>}
            <Select value={askWho} onChange={(e) => setAskWho(e.target.value)} aria-label="Bookie" className="w-auto">
              <option value="">{race.bookie ? 'Someone else' : 'Pick a bookie'}</option>
              {crewIds.map((id) => (
                <option key={id} value={id}>
                  {id === me ? 'Me' : name(id)}
                </option>
              ))}
            </Select>
            <Button size="sm" disabled={busy || !askWho} onClick={() => void act(() => community.askBookie(race.id, askWho), () => setAskWho(''))} data-testid="ask-bookie">
              {askWho === me ? 'Run it myself' : 'Ask them'}
            </Button>
            {race.bookie && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.dropBookie(race.id))}>
                No bookie
              </Button>
            )}
          </div>
        )}

        {!open ? (
          <p className="text-sm text-ink-dim">{closed}</p>
        ) : lines.length === 0 ? (
          <p className="text-sm text-ink-dim">Nothing to bet on yet: lines open once riders who share their prediction have one.</p>
        ) : (
          <div className="space-y-3 rounded-2xl border border-line-strong bg-night p-4 text-board" data-testid="book-board">
            <div className="flex items-baseline justify-between gap-3">
              <span className="eyebrow text-board/70">The board</span>
              <span className="text-xs text-board/60">Lines move as riders train</span>
            </div>
            {lines.map((l) => {
              const menu = lineMenu(l)
              const e = entries.find((x) => x.userId === l.userId)!
              const prev = previousLine(l.userId, e.card)
              const move = lineMove(e.card)
              const opened = more.has(l.userId)
              // this rider against each of the others, and their chance of the fastest split
              const rivals = lines
                .filter((b) => b.userId !== l.userId)
                .map((b) => {
                  const h = h2hOdds(l, b)
                  return h ? ({ market: 'h2h', rider: l.userId, other: b.userId, odds: h.a } satisfies Leg) : null
                })
                .filter((x): x is Extract<Leg, { market: 'h2h' }> => x !== null)
              const fastest = fastestAll.find((f) => f.userId === l.userId)
              const fastestLeg: Leg | null = fastest ? { market: 'fastest', rider: l.userId, odds: fastest.odds } : null
              const extras = menu.more.length > 0 || rivals.length > 0 || fastestLeg !== null
              return (
                <div key={l.userId} className="space-y-2 border-t border-board/15 pt-3" data-testid="book-rider">
                  <div className="flex flex-wrap items-center gap-2">
                    <LiveFigure card={e.avatar} seed={e.userId} crop="head" className="rounded-md bg-board/10" style={{ width: 28, height: 28 }} />
                    <span className="font-semibold">{name(l.userId)}</span>
                    <span className="text-sm text-board/60">predicted {formatSplit(l.centerS, true)}</span>
                    {move !== null && (
                      <span className={cn('font-display text-[11px] tabular-nums', changeTone(move).replace('text-ink-faint', 'text-board/50'))} title="How far the line has moved this week">
                        {signedTime(move)}
                      </span>
                    )}
                    {extras && (
                      <button
                        type="button"
                        className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-board/80 hover:bg-board/10"
                        onClick={() => toggleMore(l.userId)}
                        aria-expanded={opened}
                        aria-label={`${opened ? 'Fewer' : 'More'} lines on ${name(l.userId)}`}
                        data-testid="book-more"
                      >
                        {opened ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />} {opened ? 'Fewer lines' : 'More lines'}
                      </button>
                    )}
                    {e.card?.line && coachSays(e.card.line) && <span className="w-full text-xs italic text-board/70">{coachSays(e.card.line)}</span>}
                  </div>
                  {menu.main && offerRow(menu.main, l, prev)}
                  {opened && (
                    <div className="space-y-3 border-t border-dashed border-board/15 pt-2" data-testid="book-more-lines">
                      {menu.more.length > 0 && <div className="space-y-1.5">{nearest(menu.more, menu.main?.lineS ?? l.centerS).map((o) => offerRow(o, l, prev))}</div>}
                      {rivals.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="eyebrow text-board/60">Head to head</div>
                          <div className="flex flex-wrap gap-2">
                            {rivals.map((leg) => (
                              <OddsButton key={leg.other} leg={leg} label={`To beat ${name(leg.other)}`} said={describeLeg(leg, name)} slip={slip} onToggle={toggle} blocked={open ? blockedFor(leg) : closed} hot={hot === legKey(leg)} />
                            ))}
                          </div>
                        </div>
                      )}
                      {fastestLeg && (
                        <div className="space-y-1.5">
                          <div className="eyebrow text-board/60">Fastest bike split</div>
                          <OddsButton leg={fastestLeg} label="Fastest of all" said={describeLeg(fastestLeg, name)} slip={slip} onToggle={toggle} blocked={open ? blockedFor(fastestLeg) : closed} hot={hot === legKey(fastestLeg)} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* the bet slip, as a ticket */}
        {slip.length > 0 && open && (
          <div className="relative mx-auto max-w-md rounded-xl border border-line-strong bg-panel-2" data-testid="bet-slip">
            <div className="space-y-2 p-4">
              <div className="flex items-baseline justify-between">
                <span className="eyebrow">{slip.length > 1 ? `Parlay · ${slip.length} legs` : 'Bet slip'}</span>
                <span className="font-display text-2xl font-bold tabular-nums">{formatOdds(odds)}</span>
              </div>
              <ul className="space-y-1 text-sm">
                {slip.map((l) => (
                  <li key={JSON.stringify(l)} className="flex items-center gap-2">
                    <span className="flex-1">{describeLeg(l, name)}</span>
                    <span className="font-display tabular-nums text-ink-dim">{formatOdds(l.odds)}</span>
                    <button type="button" className="p-1 text-ink-faint hover:text-ink" aria-label="Take it off the slip" onClick={() => toggle(l)}>
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            {/* the tear line, with a notch either side */}
            <div className="relative border-t-2 border-dashed border-line-strong" aria-hidden>
              <span className="absolute -left-2.5 -top-2.5 size-5 rounded-full border border-line-strong bg-panel" />
              <span className="absolute -right-2.5 -top-2.5 size-5 rounded-full border border-line-strong bg-panel" />
            </div>
            <div className="space-y-3 p-4">
              {hogOk && (
                <Segmented<'usd' | 'hog'>
                  ariaLabel="Dollars or Hogbucks"
                  value={currency}
                  onChange={(v) => {
                    setCurrency(v)
                    setVia(null)
                    setStake(v === 'hog' ? '100' : '10')
                  }}
                  options={[
                    { value: 'usd', label: 'Dollars' },
                    { value: 'hog', label: 'Hogbucks' },
                  ]}
                />
              )}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>Stake{hog ? '' : ' $'}</span>
                <Input
                  className="w-20 tabular-nums"
                  inputMode="numeric"
                  value={stake}
                  onChange={(e) => setStake(e.target.value.replace(/\D/g, '').slice(0, hog ? 4 : 3))}
                  aria-label={hog ? 'Stake in Hogbucks' : 'Stake in dollars'}
                  data-testid="bet-stake"
                />
                {stakeN >= 1 && (
                  <span className="text-ink-dim">
                    wins <span className="font-semibold text-ink">{amount(win)}</span> · back <span className="font-semibold text-ink">{amount(stakeN + win)}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-ink-faint">
                {hog ? `Held from your piggy bank now, and paid by CrankHog when the results are in. It can’t be on you or whoever takes it. ${WAGERABLE_LINE} ${HOG_CAP_LINE}` : 'Settled between you outside the app.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {bookie && bookie !== me && (!hog || state.hogBook) && (
                  <Select value={usingVia} onChange={(e) => setVia(e.target.value as Bet['via'])} aria-label="Who takes it" className="w-auto">
                    <option value="book">With the bookie ({name(bookie)})</option>
                    <option value="offer">Offer it to the crew</option>
                  </Select>
                )}
                <Button variant="primary" disabled={busy || !!slipProblem || !stakeOk} onClick={place} data-testid="place-bet">
                  <Plus className="size-4" /> Place bet
                </Button>
              </div>
              {usingVia === 'book' && !slipProblem && (
                <p className="text-xs text-ink-faint">
                  The book pays up to {hog ? hogbucks(BOOK_MAX_PAYOUT_HOG) : money(BOOK_MAX_PAYOUT)} on a bet, and takes up to {hog ? hogbucks(BOOK_MAX_ON_RIDER_HOG) : money(BOOK_MAX_ON_RIDER)} on any one rider.
                </p>
              )}
              {slipProblem && <p className="text-sm text-bad">{slipProblem}</p>}
            </div>
          </div>
        )}
        {msg && <p className="text-sm text-bad">{msg}</p>}
        {placedBet && (
          <p className="text-sm text-ink-dim" data-testid="bet-placed">
            {placedBet.odds === placed!.shown
              ? `Placed at ${formatOdds(placedBet.odds)}.`
              : `Placed at ${formatOdds(placedBet.odds)}, the book’s own price for it (the slip showed ${formatOdds(placed!.shown)}).`}
          </p>
        )}

        {offers.length > 0 && (
          <div className="space-y-2">
            <div className="eyebrow">Waiting for a taker</div>
            <ul className="divide-y divide-line">
              {offers.map((b) => {
                const bh = b.currency === 'hog'
                const risk = bh ? hogProfit(b.stake, b.odds) : profit(b.stake, b.odds)
                const takeProblem =
                  me && b.bettor !== me
                    ? (checkBet({ legs: b.legs, bettor: b.bettor, via: 'offer', counter: me, bookie, inBook, currency: b.currency ?? 'usd', hogBook: state.hogBook }) ??
                      (bh && wallet && myBets ? stakeProblem(risk, { wagerable: myBets.wagerable, balance: wallet.balance, owed: wallet.owed, earned: wallet.earned }, TAKER_MAX) : null))
                    : null
                const sum = (x: number) => (bh ? hogbucks(x) : money(x))
                return (
                  <li key={b.id} className="flex flex-wrap items-center gap-2 py-2 text-sm" data-testid="bet-offer">
                    <span className="flex-1">
                      {name(b.bettor)} put {stakeWords(b)} on {describeBet(b, inner)} ({formatOdds(b.odds)})
                    </span>
                    {b.bettor === me ? (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.cancelBet(b.id))}>
                        Withdraw
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={busy || !!takeProblem}
                        title={takeProblem ?? undefined}
                        onClick={() =>
                          void act(async () => {
                            await community.takeBet(b.id)
                            if (bh) {
                              await refreshBets()
                              await refreshHogbucks()
                            }
                          })
                        }
                        data-testid="take-bet"
                      >
                        Take it: risk {sum(risk)} to win {sum(b.stake)}
                      </Button>
                    )}
                    {/* why not, and the day's cap, as text: a touch screen has no tooltip */}
                    {b.bettor !== me && takeProblem && (
                      <span className="w-full text-xs text-ink-faint" data-testid="take-bet-why">
                        {takeProblem}
                      </span>
                    )}
                    {b.bettor !== me && bh && !takeProblem && <span className="w-full text-xs text-ink-faint">{HOG_CAP_LINE}</span>}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {matched.length > 0 && (
          <div className="space-y-2">
            <div className="eyebrow">Bets on</div>
            <ul className="divide-y divide-line">
              {[...matched]
                .sort((a, b) => Number(b.bettor === me || b.counter === me) - Number(a.bettor === me || a.counter === me) || b.at - a.at)
                .map((b) => {
                  const g = grade(b)
                  const bh = b.currency === 'hog'
                  // a Hogbucks bet shows how the database paid it; until then it waits
                  const outcome = bh ? (b.hogOutcome ?? 'pending') : g.outcome
                  // what the ledger paid the winner, and whether the day's cap cut it
                  const winner = outcome === 'won' ? b.bettor : outcome === 'lost' ? b.counter : null
                  const capped = bh && winner && b.hogPaid != null && b.hogWanted != null && b.hogPaid < b.hogWanted
                  return (
                    <li key={b.id} className="flex flex-wrap items-center gap-3 py-2 text-sm" data-testid="bet-matched">
                      <span className="flex-1">
                        {name(b.bettor)} put {stakeWords(b)} on {describeBet(b, inner)} ({formatOdds(b.odds)}) · {b.via === 'book' ? 'with the book' : `taken by ${inner(b.counter!)}`}
                        {bh && !b.hogOutcome && !open ? ' · CrankHog pays it once the results are in' : ''}
                        {capped ? ` · ${winner === me ? 'You' : inner(winner!)} won ${hogbucks(b.hogPaid!)} of ${hogbucks(b.hogWanted!)} today; the rest went back` : ''}
                      </span>
                      <Stamp outcome={outcome} profit={bh ? (b.hogPaid ?? hogProfit(b.stake, g.odds)) : g.profit} open={open} hog={bh} />
                    </li>
                  )
                })}
            </ul>
          </div>
        )}

        {!open && !closedField && matched.length > 0 && (
          <p className="text-sm text-ink-dim" data-testid="settle-waits">
            Settling up opens once the field from the start is in.
          </p>
        )}

        {!open && closedField && owed.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-line p-3" data-testid="settle-up">
            <div className="eyebrow">Settle up{allIn ? '' : ' (so far: some results aren’t in)'}</div>
            <ul className="space-y-2 text-sm">
              {owed.map((o) => {
                const sq = squared(o.from, o.to, o.amount)
                return (
                  <li key={`${o.from}-${o.to}`} className="flex flex-wrap items-center gap-3">
                    <span className="flex-1">
                      {o.from === me ? `You owe ${inner(o.to)}` : o.to === me ? `${name(o.from)} owes you` : `${name(o.from)} owes ${inner(o.to)}`} <span className="font-semibold">{money(o.amount)}</span>
                    </span>
                    {sq ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="inline-block -rotate-3 rounded border-2 border-good px-1.5 py-0.5 font-display text-[11px] font-bold uppercase tracking-wider text-good">Settled</span>
                        {o.to === me && (
                          <button type="button" className="text-xs text-ink-faint underline" onClick={() => void act(() => community.markSquare(race.id, o.from, o.amount, false))}>
                            Undo
                          </button>
                        )}
                      </span>
                    ) : o.to === me ? (
                      <Button size="sm" disabled={busy} onClick={() => void act(() => community.markSquare(race.id, o.from, o.amount, true))} data-testid="mark-settled">
                        Mark settled
                      </Button>
                    ) : (
                      <span className="text-xs text-ink-faint">Not settled yet</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  )
}

/** The Book tab: the crew's book on its race, or why there isn't one yet. */
export function BookTab({ crew, me, people, data }: { crew: Crew; me: string | null; people: ReadonlyMap<string, string>; data: ReturnType<typeof useCrewRace> }) {
  const { state, error, reload } = data
  if (error) return <Empty title="Couldn’t load the book">{error}</Empty>
  if (state === undefined) return <div className="py-16 text-center text-sm text-ink-dim">Loading…</div>
  if (!state?.race) return <Empty title="No race, no book">The book opens on the crew’s race. {crew.owner === me ? 'Set one on the Home tab.' : 'Whoever runs the crew sets it on the Home tab.'}</Empty>
  return <Book crew={crew} race={state.race} state={state} me={me} people={people} reload={reload} />
}
