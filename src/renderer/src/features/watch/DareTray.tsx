import { useEffect, useState } from 'react'
import { Bug, Camera, CloudLightning, Feather, MountainSnow, PiggyBank, Wind, Zap, type LucideIcon } from 'lucide-react'
import type { ChaseItem } from '@core/hogbucks/boars'
import { DARES, dareProblem, isLineItem, itemName, STORM, STORM_CHIP_MIN, STORM_POOL, TAILWIND, type LineItem } from '@core/hogbucks/dares'
import { chipIntoStorm, dareFromTray, useWatchView } from '../../community/watch-view'
import { hogbucksCloud } from '../../hogbucks/client'
import { tapKey } from '../../hogbucks/shop'
import { useHogbucks } from '../../hogbucks/store'
import { cn } from '../../ui/cn'
import { HogAmount } from '../hogbucks/HogCoin'

// Dares on the watch tray (core/hogbucks/dares.ts): the six dares, a double for
// twice the stakes, the tailwind and the thunderstorm's pool. The rider's app
// says which fit how they're riding and whether they've opened up to dares
// (the room's `dares`); the database holds both stakes and checks it all again
// (hogbucks_dare), including whether the rider can cover it. Each tap carries
// its own key.

/** The dare line's own items (the boars have their tray, BoarTray.tsx). */
type TrayLine = Exclude<LineItem, ChaseItem>

const ICONS: Readonly<Record<TrayLine, LucideIcon>> = {
  'dare-bolt': Zap,
  'dare-headwind': Wind,
  'dare-wall': MountainSnow,
  'dare-hitch': PiggyBank,
  'dare-mosquito': Bug,
  'dare-paparazzi': Camera,
  'gift-tailwind': Feather,
  'counter-storm': CloudLightning,
}

const nowMs = (): number => Date.now()

export function DareTray({ name }: { name: string }) {
  const room = useWatchView((s) => s.dares)
  const takes = useWatchView((s) => s.hello?.gifts ?? false)
  const joinedAt = useWatchView((s) => s.joinedAt)
  const daredAt = useWatchView((s) => s.daredAt)
  const me = useHogbucks((s) => s.me)
  const [prices, setPrices] = useState<Map<string, number>>(() => new Map([...DARES.map((d) => [d.id, d.price] as const), [TAILWIND.id, TAILWIND.price], [STORM.id, STORM.price]]))
  const [double, setDouble] = useState(false)
  const [chip, setChip] = useState(50)
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(nowMs)

  useEffect(() => {
    let live = true
    void hogbucksCloud
      .prices()
      .then((rows) => {
        if (!live) return
        const m = new Map<string, number>()
        for (const r of rows) if (isLineItem(r.item) && typeof r.price === 'number') m.set(r.item, r.price)
        setPrices((p) => new Map([...p, ...m]))
      })
      .catch(() => undefined)
    // the grace and the cooldown run out by the clock
    const t = setInterval(() => setNow(nowMs()), 5_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [])

  const ask = { name, room, takes, balance: me?.balance ?? null, earned: me?.earned ?? null, owed: me?.owed ?? 0, joinedAt, daredAt, now }
  const shown = DARES.filter((d) => d.ready)

  const dare = async (item: LineItem) => {
    const stake = (prices.get(item) ?? 0) * (double && item !== 'gift-tailwind' ? 2 : 1)
    const problem = dareProblem(item, stake, { ...ask, now: nowMs() })
    if (problem) return setSaid({ text: problem, bad: true })
    setBusy(true)
    setSaid(null)
    try {
      const r = await dareFromTray(item, double && item !== 'gift-tailwind', stake, tapKey())
      setSaid({
        text: r.counter === 'rod' ? `${name}’s lightning rod sent it straight back.` : r.counter === 'umbrella' ? `${name}’s umbrella blocked it. Stakes back.` : r.capped ? `Sent. One of you has won all you can from friends today, so it plays for nothing: stakes back after.` : item === 'gift-tailwind' ? 'Sent.' : `Sent. ${stake.toLocaleString('en-US')} each is held until it’s ridden.`,
        bad: false,
      })
      setDouble(false)
      setNow(nowMs())
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), bad: true })
    } finally {
      setBusy(false)
    }
  }

  const storm = async () => {
    const left = STORM_POOL - (room?.pool ?? 0)
    const amount = Math.min(left, Math.max(STORM_CHIP_MIN, chip))
    const problem = dareProblem('counter-storm', amount, { ...ask, now: nowMs() })
    if (problem) return setSaid({ text: problem, bad: true })
    setBusy(true)
    setSaid(null)
    try {
      const r = await chipIntoStorm(amount, tapKey())
      setSaid({ text: r.full ? 'That filled it. The storm’s on its way.' : `In. ${r.pooled} of ${STORM_POOL} so far.`, bad: false })
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), bad: true })
    } finally {
      setBusy(false)
    }
  }

  const line = room?.line ?? []
  const stormWhy = dareProblem('counter-storm', Math.max(STORM_CHIP_MIN, chip), ask)
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3" role="group" aria-label={`Dare ${name}`} data-testid="dare-tray">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold">Dare {name}</h3>
          <p className="text-xs text-ink-dim">You both put up the stake. They ride it and keep yours, or miss it and you get yours back plus theirs.</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={double} onChange={(e) => setDouble(e.target.checked)} data-testid="dare-double" />
          Double dare (twice the stakes; they wave to take it)
        </label>
      </div>
      {line.length > 0 && (
        <p className="text-xs text-ink-dim" data-testid="dare-queue">
          Up now: {line.map((x) => (isLineItem(x.item) ? itemName(x.item) : 'a dare')).join(', then ')}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {[...shown.map((d) => d.id as TrayLine), TAILWIND.id as TrayLine].map((item) => {
          const price = (prices.get(item) ?? 0) * (double && item !== 'gift-tailwind' ? 2 : 1)
          const problem = dareProblem(item, price, ask)
          const Icon = ICONS[item]
          const blurb = item === 'gift-tailwind' ? TAILWIND.blurb : (DARES.find((d) => d.id === item)?.blurb ?? '')
          return (
            <button
              key={item}
              type="button"
              disabled={busy || problem !== null}
              onClick={() => void dare(item)}
              title={problem ? `${blurb} ${problem}` : blurb}
              className="flex min-h-14 items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-2.5 py-2 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line"
              data-testid={`dare-${item}`}
            >
              <Icon className="size-5 shrink-0 text-accent" aria-hidden />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold leading-tight">{itemName(item)}</span>
                {/* why it's greyed out, as words (an iPhone never shows a hover title) */}
                {problem ? (
                  <span className="line-clamp-2 text-xs text-ink-dim" data-testid={`dare-why-${item}`}>
                    {problem}
                  </span>
                ) : (
                  <span className="text-xs text-ink-dim">
                    <HogAmount n={price} />
                    {item === 'gift-tailwind' ? ' · a gift' : ' each'}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="dare-storm">
        <CloudLightning className="size-5 text-accent" aria-hidden />
        <span className="font-semibold">Thunderstorm</span>
        <span className="text-ink-dim">
          {room?.pool ?? 0} of {STORM_POOL} pooled
        </span>
        <input type="number" min={STORM_CHIP_MIN} max={STORM_POOL} step={10} value={chip} onChange={(e) => setChip(Number(e.target.value))} aria-label="Chip in, Hogbucks" className="h-8 w-20 rounded-lg border border-line bg-panel-2 px-2 font-display tabular-nums" />
        <button type="button" disabled={busy || stormWhy !== null} onClick={() => void storm()} className="h-8 rounded-lg border border-line bg-panel-2 px-3 font-semibold hover:border-accent disabled:opacity-50" data-testid="dare-storm-chip">
          Chip in
        </button>
        {stormWhy && <span className="basis-full text-xs text-ink-dim">{stormWhy}</span>}
      </div>
      {said && (
        <p className={cn('text-sm', said.bad ? 'text-bad' : 'text-good')} role={said.bad ? 'alert' : 'status'} data-testid="dare-said">
          {said.text}
        </p>
      )}
    </div>
  )
}
