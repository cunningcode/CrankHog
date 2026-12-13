// The piggy bank's bets (left out of the iPhone build, `bookShown`): what the
// rider can stake (tips can't go on a bet) and what's held, the house hog, the
// head to heads, bounties and called shots they're in, a friend's challenge to
// answer, and the ways to make one. The database holds every stake and settles
// every bet from what it can see (core/hogbucks/bets.ts says what each
// measures); the bounties themselves live on a crew's Home.
import { useEffect, useState } from 'react'
import { Swords, Target } from 'lucide-react'
import { betState, betTitle, CALL_WITHIN, H2H_METRICS, HOG_CAP_LINE, HOUSE_SHARE, KIND_WORDS, METRIC_WORDS, stakeProblem, STAKE_MAX, WAGERABLE_LINE, waitingOnMe, type BetMetric, type HogBet } from '@core/hogbucks/bets'
import { hogbucks } from '@core/hogbucks/ranks'
import { useCommunity } from '../../community/runtime'
import { hogbucksCloud } from '../../hogbucks/client'
import { refreshBets, useBets } from '../../hogbucks/bets'
import { refreshHogbucks } from '../../hogbucks/runtime'
import { tapKey } from '../../hogbucks/shop'
import { useHogbucks } from '../../hogbucks/store'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Dialog } from '../../ui/Dialog'
import { Field, Input, Select, Switch } from '../../ui/form'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { HogAmount } from './HogCoin'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const digits = (v: string, n = 4) => v.replace(/\D/g, '').slice(0, n)

export function BetsCard() {
  const mine = useBets((s) => s.mine)
  const error = useBets((s) => s.error)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const now = useNow(60_000)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [making, setMaking] = useState<'h2h' | 'call' | null>(null)
  useEffect(() => {
    void refreshBets().then((moved) => (moved ? refreshHogbucks() : undefined))
  }, [])

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      await refreshBets()
      await refreshHogbucks()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const asked = me && mine ? waitingOnMe(mine.bets, me) : []
  const rest = mine ? mine.bets.filter((b) => !asked.includes(b)) : []
  return (
    <Card data-testid="hogbucks-bets">
      <CardHeader
        title="Bets"
        subtitle={mine ? `${hogbucks(mine.wagerable)} you can stake · ${hogbucks(mine.held)} held` : 'Head to heads, bounties and called shots, settled by CrankHog from your training'}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setMaking('h2h')} disabled={!me} data-testid="bets-challenge">
              <Swords className="size-3.5" /> Challenge a friend
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMaking('call')} disabled={!me} data-testid="bets-call">
              <Target className="size-3.5" /> Call your shot
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-4">
        {asked.length > 0 && (
          <ul className="space-y-2" data-testid="bets-asked">
            {asked.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent/40 bg-accent/5 p-3 text-sm">
                <span className="min-w-0 flex-1">
                  <b>{b.riders.find((r) => r.userId === b.owner)?.name ?? 'A friend'}</b> challenged you: {METRIC_WORDS[b.metric].challenge.toLowerCase()}
                  {b.metric === 'ftp20' && b.target ? ` (${Math.round(b.target)} W)` : ''}, {hogbucks(b.stake)} each, to the end of the week.
                </span>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => hogbucksCloud.answerChallenge(b.id, true))} data-testid="bet-accept">
                  Take it
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => hogbucksCloud.answerChallenge(b.id, false))}>
                  No thanks
                </Button>
              </li>
            ))}
          </ul>
        )}
        {rest.length === 0 && asked.length === 0 ? (
          <p className="text-sm text-ink-dim">{error ? `Your bets couldn’t load: ${error}` : mine ? 'No bets yet. Challenge a friend, or call your shot before your next workout.' : 'Loading…'}</p>
        ) : (
          <ul className="divide-y divide-line">
            {rest.map((b) => (
              <BetRow key={b.id} bet={b} me={me ?? ''} now={now} busy={busy} onCancel={() => void act(() => hogbucksCloud.cancelBet(b.id))} />
            ))}
          </ul>
        )}
        {msg && <p className="text-sm text-bad">{msg}</p>}
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <Switch checked={!!mine?.house} onChange={(v) => void act(() => hogbucksCloud.setHouse(v))} disabled={busy || !mine} label="The house hog" />
          <div className="text-sm">
            <div>The house hog</div>
            <div className="text-xs text-ink-faint">{Math.round(HOUSE_SHARE * 100)} % of what you win goes to feed the Big Hog.</div>
          </div>
        </div>
        <p className="text-xs text-ink-faint">
          Stakes are held when a bet is made, up to {hogbucks(STAKE_MAX)} a bet. {WAGERABLE_LINE} {HOG_CAP_LINE} CrankHog settles everything from the training it paid for, two days after a week ends for late uploads.
        </p>
      </CardBody>
      <ChallengeDialog open={making === 'h2h'} onClose={() => setMaking(null)} />
      <CallShotDialog open={making === 'call'} onClose={() => setMaking(null)} />
    </Card>
  )
}

function BetRow({ bet, me, now, busy, onCancel }: { bet: HogBet; me: string; now: number; busy: boolean; onCancel: () => void }) {
  const done = bet.status === 'settled' || bet.status === 'void' || bet.status === 'declined' || bet.status === 'cancelled'
  const won = (bet.riders.find((r) => r.userId === me)?.payout ?? 0) > 0 || (bet.kind === 'call' && bet.result?.won === true)
  const cancellable = bet.owner === me && (bet.status === 'asked' || (bet.status === 'open' && !bet.riders.some((r) => r.userId !== me && r.status === 'in')))
  return (
    <li className="flex flex-wrap items-center gap-3 py-2 text-sm" data-testid="bet-row">
      <span className="eyebrow w-24 shrink-0 text-ink-faint">{KIND_WORDS[bet.kind]}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{betTitle(bet, me)}</span>
        <span className={cn('block text-xs', done ? (won ? 'text-good' : 'text-ink-faint') : 'text-ink-dim')}>{betState(bet, me, now)}</span>
      </span>
      <HogAmount n={bet.stake} className="text-base text-ink-dim" />
      {cancellable && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Call it off
        </Button>
      )}
    </li>
  )
}

/** Stake and what stops it, as the database will say it. */
function useStakeProblem(stake: number): string | null {
  const me = useHogbucks((s) => s.me)
  const mine = useBets((s) => s.mine)
  if (!me || !mine) return 'Finding your piggy bank…'
  return stakeProblem(stake, { wagerable: mine.wagerable, balance: me.balance, owed: me.owed, earned: me.earned })
}

function ChallengeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const friends = useCommunity((s) => s.friends).filter((f) => f.direction === 'friend')
  const [who, setWho] = useState('')
  const [metric, setMetric] = useState<BetMetric>('zone')
  const [stake, setStake] = useState('100')
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const n = Number(stake)
  const problem = useStakeProblem(n)
  const send = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await hogbucksCloud.challenge(who, metric as 'zone' | 'days' | 'longest' | 'ftp20', n, key)
      setKey(tapKey())
      await refreshBets()
      await refreshHogbucks()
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
      title="Challenge a friend"
      description="You both put up the same stake, held until it’s settled. The winner gets both stakes, up to what they can take today."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !who || !!problem} onClick={() => void send()} data-testid="challenge-send">
            Challenge them
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Who">
          <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Friend to challenge">
            <option value="">Pick a friend</option>
            {friends.map((f) => (
              <option key={f.userId} value={f.userId}>
                {f.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What" hint={METRIC_WORDS[metric].blurb}>
          <Segmented<BetMetric> ariaLabel="What the head to head is on" value={metric} onChange={setMetric} options={H2H_METRICS.map((m) => ({ value: m, label: METRIC_WORDS[m].challenge }))} />
        </Field>
        <Field label="Stake each" hint={problem ?? 'From when they take it to the end of the week (UTC).'}>
          <Input className="w-28 tabular-nums" inputMode="numeric" value={stake} onChange={(e) => setStake(digits(e.target.value))} aria-label="Stake in Hogbucks" />
        </Field>
        <p className="text-xs text-ink-faint" data-testid="hog-cap-line">
          {HOG_CAP_LINE} {WAGERABLE_LINE}
        </p>
        {msg && <p className="text-sm text-bad">{msg}</p>}
      </div>
    </Dialog>
  )
}

function CallShotDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const crews = useCommunity((s) => s.crews).filter((c) => c.myStatus === 'member')
  const [metric, setMetric] = useState<'zone' | 'power'>('zone')
  const [value, setValue] = useState('')
  const [stake, setStake] = useState('50')
  const [crew, setCrew] = useState('')
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const n = Number(stake)
  const v = Number(value)
  const problem = useStakeProblem(n)
  const valueOk = metric === 'zone' ? v >= 10 && v <= 5000 : v >= 30 && v <= 600
  const send = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await hogbucksCloud.callShot(metric, v, n, crew || null, key)
      setKey(tapKey())
      await refreshBets()
      await refreshHogbucks()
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
      title="Call your shot"
      description={`Before your next workout, call it, for pride. Land within ${Math.round(CALL_WITHIN * 100)} % and your stake comes back; miss and it goes to the crew’s pot, or the Big Hog with no crew. Nobody bets against you, so it never pays more.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !valueOk || !!problem} onClick={() => void send()} data-testid="call-send">
            Call it
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="Call"
          hint={metric === 'zone' ? 'Counts only on a workout paid by heart rate, which ERG doesn’t fix: a minute counts what it pays, 3 in Zone 3 and 7 in Zone 5.' : 'Counts only on an outdoor ride from intervals.icu. Indoors, ERG would hand you your average.'}
        >
          <Segmented<'zone' | 'power'>
            ariaLabel="What you call"
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'zone', label: 'Zone minutes' },
              { value: 'power', label: 'Average power, outdoors' },
            ]}
          />
        </Field>
        <Field label={metric === 'zone' ? 'Zone minutes' : 'Average power (W)'}>
          <Input className="w-28 tabular-nums" inputMode="numeric" value={value} onChange={(e) => setValue(digits(e.target.value))} aria-label="Your call" />
        </Field>
        <Field label="Stake" hint={problem ?? 'The first workout you start in the next day decides it.'}>
          <Input className="w-28 tabular-nums" inputMode="numeric" value={stake} onChange={(e) => setStake(digits(e.target.value))} aria-label="Stake in Hogbucks" />
        </Field>
        {crews.length > 0 && (
          <Field label="Tell a crew" hint="Its smack board shows your call and what you got, numbers and all, to everyone in the crew. A miss goes into its pot.">
            <Select value={crew} onChange={(e) => setCrew(e.target.value)} aria-label="Crew to tell">
              <option value="">Nobody</option>
              {crews.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {msg && <p className="text-sm text-bad">{msg}</p>}
      </div>
    </Dialog>
  )
}
