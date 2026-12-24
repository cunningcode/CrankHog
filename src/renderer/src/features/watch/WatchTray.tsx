import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { COMPLIMENT_GAP_MS, COMPLIMENT_WAIT, readTossPrice, readTrayPrices, sendCost, sendProblem, TIP_MAX, TIP_MIN, TOSS_PRICE, tossProblem, TRAY, trayShows, type TrayId, type TrayItem } from '@core/hogbucks/tray'
import { HYPE_CHIP_MAX, HYPE_POT_MAX, HYPE_READY, hypeLengthS, hypeProblem } from '@core/hogbucks/hype'
import { TOSS_ICON, TRAY_ICONS } from '@core/hogbucks/tray-icons'
import { PET_FULL, petNoun } from '@core/wardrobe'
import type { PixelBlock } from '@core/pixel-road/raster'
import { riderPetNow, riderPetSeated, sendFromTray, tossFromTray, useWatchView, watchViewStore } from '../../community/watch-view'
import { hogbucksCloud } from '../../hogbucks/client'
import { daresShown } from '../../hogbucks/dares-shown'
import { refreshBets, useBets } from '../../hogbucks/bets'
import { tapKey } from '../../hogbucks/shop'
import { hogbucksStore, useHogbucks } from '../../hogbucks/store'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { HogAmount } from '../hogbucks/HogCoin'
import { BoarTray } from './BoarTray'
import { DareTray } from './DareTray'

// The watch tray (core/hogbucks/tray.ts): gifts and pranks for a friend riding
// now, paid from this rider's piggy bank. The database charges and checks
// everything again (hogbucks_send); the tray says why first, when it can. Each
// tap carries its own key, so a double tap or a retry sends once. What's sent
// lands on the rider's road above, for everyone watching.

/** The clock, for the pace and the "Sent" note (read in handlers and timers, never while drawing). */
const nowMs = (): number => Date.now()

/** What the button says in place of its price while it waits: the compliment's gap, a ride's last coach swap. */
function waitLabel(problem: string | null): string | null {
  if (problem === COMPLIMENT_WAIT) return COMPLIMENT_WAIT
  if (problem?.startsWith('They’ve had all the coach swaps')) return 'None left this ride'
  return null
}

/** Quick tips, Hogbucks. */
const TIPS = [10, 50, 100] as const

export function WatchTray({ name }: { name: string }) {
  const status = useWatchView((s) => s.status)
  const gifts = useWatchView((s) => (s.hello ? (s.hello.gifts ?? null) : undefined))
  const me = useHogbucks((s) => s.me)
  // what the room has heard: the last compliment anyone sent and this ride's coach swaps (the database holds to both)
  const complimentAt = useWatchView((s) => s.complimentAt)
  const swaps = useWatchView((s) => s.swaps)
  const [prices, setPrices] = useState(() => readTrayPrices(null))
  const [tossPrice, setTossPrice] = useState(TOSS_PRICE)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<{ id: TrayId; at: number } | null>(null)
  const [busy, setBusy] = useState<TrayId | null>(null)
  const [tip, setTip] = useState('10')
  const lastSent = useRef(0)
  const [now, setNow] = useState(nowMs)

  // the piggy bank and the database's prices, read as the tray opens
  useEffect(() => {
    let live = true
    void hogbucksCloud
      .me()
      .then((m) => live && m && hogbucksStore.setState({ me: m }))
      .catch(() => undefined)
    void hogbucksCloud
      .prices()
      .then((rows) => {
        if (!live) return
        setPrices(readTrayPrices(rows))
        setTossPrice(readTossPrice(rows))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  // the "Sent" note and the pace, worked out again as the seconds go by
  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setNow(nowMs()), 2_100)
    return () => clearTimeout(t)
  }, [sent])
  // and the compliment open again once the rider's coach has passed the last one on
  useEffect(() => {
    if (complimentAt === null) return
    const left = complimentAt + COMPLIMENT_GAP_MS - nowMs()
    if (left <= 0) return
    const t = setTimeout(() => setNow(nowMs()), left + 50)
    return () => clearTimeout(t)
  }, [complimentAt])

  if (status !== 'watching' || gifts === undefined) return null
  if (gifts === null) return <Note>{name}’s CrankHog is too old for gifts and pranks. They can still hear your cheers.</Note>
  if (!gifts) return <Note>{name} has gifts and pranks turned off for this ride. Cheer them on instead.</Note>

  const owed = me?.owed ?? 0
  const balance = me?.balance ?? null
  const shown = TRAY.filter(trayShows)
  const tipAmount = Number(tip)
  const problemOf = (item: TrayItem) =>
    sendProblem(item, prices.get(item.id) ?? null, item.kind === 'tip' ? tipAmount : 0, { watching: true, takes: true, balance, owed, earned: me?.earned ?? null, complimentAt, swaps, lastSentAt: 0, now })

  const go = async (item: TrayItem) => {
    const price = prices.get(item.id) ?? null
    const amount = item.kind === 'tip' ? tipAmount : price
    const problem = sendProblem(item, price, item.kind === 'tip' ? tipAmount : 0, { watching: true, takes: true, balance, owed, earned: me?.earned ?? null, complimentAt, swaps, lastSentAt: lastSent.current, now: nowMs() })
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setBusy(item.id)
    lastSent.current = nowMs()
    try {
      // a fresh key for this tap: the database sends once for it, however many times it hears it
      await sendFromTray(item.id, amount, tapKey())
      const at = nowMs()
      setSent({ id: item.id, at })
      setNow(at)
      // what can go on the hype train, read again: a send just took from the piggy bank
      void refreshBets()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      // a price tuned since the tray read it: read them again, so the next tap shows the new one
      void hogbucksCloud
        .prices()
        .then((rows) => setPrices(readTrayPrices(rows)))
        .catch(() => undefined)
    } finally {
      setBusy(null)
    }
  }

  const tipItem = shown.find((i) => i.kind === 'tip')
  const others = shown.filter((i) => i.kind !== 'tip')
  const tipCost = tipItem ? sendCost(tipItem, null, tipAmount) : null
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel px-4 py-3" aria-label={`Send ${name} something`} data-testid="watch-tray">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold">Send {name} something</h2>
          <p className="text-xs text-ink-dim">Paid from your piggy bank. Everyone watching sees it land.</p>
        </div>
        <span className="flex items-center gap-1.5 text-sm text-ink-dim" data-testid="watch-tray-balance">
          You have {balance === null ? '…' : <HogAmount n={balance} className="text-base font-semibold text-ink" />}
        </span>
      </header>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Gifts and pranks">
        {others.map((item) => {
          const price = prices.get(item.id) ?? null
          const problem = problemOf(item)
          const wasSent = sent?.id === item.id && now - sent.at < 2_000
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => void go(item)}
              disabled={busy !== null || (problem !== null && problem !== 'Slow down a little.')}
              title={problem ? `${item.blurb} ${problem}` : item.blurb}
              className={cn(
                'flex min-h-16 items-center gap-2.5 rounded-xl border bg-panel-2 px-2.5 py-2 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line',
                wasSent ? 'border-good' : 'border-line',
              )}
              data-testid={`watch-tray-${item.id}`}
            >
              <PixelIcon block={TRAY_ICONS[item.id]} />
              <span className="flex min-w-0 flex-col">
                <span className="line-clamp-2 text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{wasSent ? 'Sent' : item.name}</span>
                <span className="text-xs text-ink-dim">{waitLabel(problem) ?? (price === null ? '–' : <HogAmount n={price} />)}</span>
              </span>
            </button>
          )
        })}
      </div>
      <TossTreat
        name={name}
        price={tossPrice}
        balance={balance}
        owed={owed}
        now={now}
        sentAt={() => lastSent.current}
        markSent={(at) => {
          lastSent.current = at
        }}
        busy={busy !== null}
      />
      {tipItem && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Tip ${name}`} data-testid="watch-tray-tip">
          <PixelIcon block={TRAY_ICONS['gift-tip']} />
          <span className="text-sm font-semibold">Tip {name}</span>
          {TIPS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTip(String(t))}
              className={cn('h-8 rounded-lg border px-2.5 font-display text-sm tabular-nums', Number(tip) === t ? 'border-accent bg-accent/10 text-ink' : 'border-line bg-panel-2 text-ink-dim hover:text-ink')}
              aria-pressed={Number(tip) === t}
            >
              {t}
            </button>
          ))}
          <input
            type="number"
            inputMode="numeric"
            min={TIP_MIN}
            max={TIP_MAX}
            step={1}
            value={tip}
            onChange={(e) => setTip(e.target.value)}
            aria-label="Tip amount, Hogbucks"
            className="h-8 w-24 rounded-lg border border-line bg-panel-2 px-2 font-display text-sm tabular-nums text-ink"
            data-testid="watch-tray-tip-amount"
          />
          <Button size="sm" variant="primary" disabled={busy !== null || tipCost === null} onClick={() => void go(tipItem)} data-testid="watch-tray-send-tip">
            <Send className="size-3.5" aria-hidden />
            {sent?.id === 'gift-tip' && now - sent.at < 2_000 ? 'Sent' : tipCost === null ? `Tip ${TIP_MIN}–${TIP_MAX.toLocaleString('en-US')}` : `Send ${tipCost.toLocaleString('en-US')}`}
          </Button>
        </div>
      )}
      {/* left out of the iPhone build, for App Review */}
      {daresShown() && (
        <>
          <DareTray name={name} />
          <BoarTray name={name} />
          {HYPE_READY && <HypeTrain name={name} />}
        </>
      )}
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="watch-tray-error">
          {error}
        </p>
      )}
    </section>
  )
}

/**
 * A treat for the rider's pet (core/hogbucks/tray.ts TOSS_ITEM, Ray: watchers can feed): shown while their avatar card has
 * a pet with them, its treats as the room last said, "Full" at 50. The database charges and checks it all again
 * (hogbucks_toss_treat), and the room's `treat` plays it for everyone watching. Shares the tray's pace (`lastSent`).
 */
function TossTreat({
  name,
  price,
  balance,
  owed,
  now,
  sentAt,
  markSent,
  busy: trayBusy,
}: {
  name: string
  price: number
  balance: number | null
  owed: number
  /** The tray's clock (worked out again as the seconds go by), and its pace: when it last sent anything, and saying it just did. */
  now: number
  sentAt: () => number
  markSent: (at: number) => void
  busy: boolean
}) {
  // (two plain values, never a fresh object, so the store's snapshot stays the same while nothing changes)
  const kind = useWatchView((s) => riderPetNow(s)?.pet ?? null)
  const fed = useWatchView((s) => riderPetNow(s)?.fed ?? 0)
  // only a rider's app that plays a toss is offered one (its hello says so), and never a pet riding on the bike
  const catches = useWatchView((s) => s.hello?.treats === true)
  const seated = useWatchView(riderPetSeated)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  if (!kind || !catches) return null
  const pet = { pet: kind, fed }
  const noun = petNoun(`pet.${pet.pet}`)
  const full = pet.fed >= PET_FULL
  const problem = tossProblem(price, { watching: true, takes: true, pet: true, seated, fed: pet.fed, balance, owed, lastSentAt: 0, now })
  const go = async () => {
    const at = nowMs()
    const p = tossProblem(price, { watching: true, takes: true, pet: true, seated, fed: pet.fed, balance, owed, lastSentAt: sentAt(), now: at })
    if (p) {
      setSaid(p)
      return
    }
    setSaid(null)
    setBusy(true)
    markSent(at)
    try {
      await tossFromTray(price, tapKey())
      setSaid(`On its way to ${name}’s ${noun}.`)
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`A treat for ${name}’s ${noun}`} data-testid="watch-tray-toss">
      <button
        type="button"
        onClick={() => void go()}
        disabled={busy || trayBusy || full || (problem !== null && problem !== 'Slow down a little.')}
        title={full ? `${name}’s ${noun} can’t eat another bite.` : problem ? `Lob their ${noun} a treat from your cloud. ${problem}` : `Lob their ${noun} a treat from your cloud. It counts toward its 50.`}
        className="flex min-h-16 items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-2.5 py-2 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line"
        data-testid="watch-tray-toss-button"
      >
        <PixelIcon block={TOSS_ICON} />
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-semibold leading-tight">Treat for their {noun}</span>
          <span className="text-xs text-ink-dim">{full ? 'Full' : <HogAmount n={price} />}</span>
        </span>
      </button>
      <span className="text-xs text-ink-dim" data-testid="watch-tray-toss-count">
        {pet.fed} of {PET_FULL} treats
      </span>
      {said && (
        <span className="w-full text-xs text-ink-dim" role="status">
          {said}
        </span>
      )}
    </div>
  )
}

/**
 * The hype train (core/hogbucks/hype.ts): watchers chip into a pot while the rider rides a workout they share; it's
 * theirs if CrankHog sees them ride it out, and every chip comes back if not.
 */
function HypeTrain({ name }: { name: string }) {
  const rider = useWatchView((s) => s.rider)
  const plan = useWatchView((s) => s.hello?.plan ?? null)
  const pot = useWatchView((s) => s.hype)
  const me = useHogbucks((s) => s.me)
  const wagerable = useBets((s) => s.mine?.wagerable ?? null)
  const [amount, setAmount] = useState('20')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  useEffect(() => {
    void refreshBets()
  }, [])
  const lengthS = hypeLengthS(plan)
  const n = Number(amount)
  const problem = hypeProblem(n, { lengthS, pot, wagerable, balance: me?.balance ?? null, owed: me?.owed ?? 0, earned: me?.earned ?? null })
  if (!rider) return null
  const go = async () => {
    setBusy(true)
    setSaid(null)
    try {
      const r = await hogbucksCloud.hypeChip(rider, n, lengthS, tapKey())
      // the pot as the database summed it, in case the room's message is still on its way
      watchViewStore.setState({ hype: Math.max(watchViewStore.getState().hype, r.pot) })
      setSaid(`On the train. If ${name} rides the workout out, it’s theirs, up to the 1,500 a day they can get in tips; the rest comes back.`)
      await refreshBets()
      const m = await hogbucksCloud.me().catch(() => null)
      if (m) hogbucksStore.setState({ me: m })
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" role="group" aria-label={`Hype train for ${name}`} data-testid="watch-tray-hype">
      <PixelIcon block={TRAY_ICONS['gift-tip']} />
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold">Hype train</span>
        <span className="text-xs text-ink-dim">
          {lengthS === null ? `Only on a workout ${name} shares.` : `${pot.toLocaleString('en-US')} of ${HYPE_POT_MAX.toLocaleString('en-US')} on it. ${name} gets it if they finish, up to 1,500 a day in tips; the rest comes back, and all of it if they don’t.`}
        </span>
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={HYPE_CHIP_MAX}
        step={1}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        aria-label="Hype train amount, Hogbucks"
        className="h-8 w-24 rounded-lg border border-line bg-panel-2 px-2 font-display text-sm tabular-nums text-ink"
      />
      <Button size="sm" disabled={busy || problem !== null} title={problem ?? undefined} onClick={() => void go()} data-testid="watch-tray-hype-send">
        Chip in
      </Button>
      {(said ?? (problem && lengthS !== null ? problem : null)) && <span className="w-full text-xs text-ink-dim">{said ?? problem}</span>}
    </div>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-line bg-panel px-4 py-3 text-sm text-ink-dim" data-testid="watch-tray-note">
      {children}
    </p>
  )
}

/** A tray item's picture, in whole pixels (core/hogbucks/tray-icons.ts). */
function PixelIcon({ block }: { block: PixelBlock }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const img = new ImageData(block.w, block.h)
    new Uint32Array(img.data.buffer).set(block.px)
    ctx.putImageData(img, 0, 0)
  }, [block])
  const scale = Math.max(2, Math.floor(30 / Math.max(block.w, block.h)))
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-panel-3">
      <canvas ref={canvas} width={block.w} height={block.h} aria-hidden className="[image-rendering:pixelated]" style={{ width: block.w * scale, height: block.h * scale }} />
    </span>
  )
}
