import { useEffect, useRef, useState } from 'react'
import { PawPrint } from 'lucide-react'
import { BOARS, boarLabel, gapShare, STAMPEDE, STAMPEDE_CHIP_MIN, STAMPEDE_POOL, type BoarSize, type ChaseItem } from '@core/hogbucks/boars'
import { dareProblem } from '@core/hogbucks/dares'
import { chaseNow } from '@core/hogbucks/moments'
import { boarFrames } from '@core/pixel-road/boar-art'
import { boarFromTray, chipIntoHerd, useWatchView, watchViewStore } from '../../community/watch-view'
import { hogbucksCloud } from '../../hogbucks/client'
import { tapKey } from '../../hogbucks/shop'
import { useHogbucks } from '../../hogbucks/store'
import { cn } from '../../ui/cn'
import { HogAmount } from '../hogbucks/HogCoin'

// Boars on the watch tray (core/hogbucks/boars.ts): the piglet, the wild boar,
// the razorback and the Hogfather, a double for twice the stakes, and the
// stampede's pool. The same checks as the dares (dareProblem: the rider's
// Dares, shields, what fits how they ride, the grace and the cooldown, the
// sender's bar); the database holds both stakes and checks it all again
// (hogbucks_boar), including whether the rider can cover it and their dare
// budget (a 90-second Hogfather needs a budget of 90 seconds or more). While a
// chase plays, how far back the boar is, from the rider's own say.

const nowMs = (): number => Date.now()

export function BoarTray({ name }: { name: string }) {
  const room = useWatchView((s) => s.dares)
  const takes = useWatchView((s) => s.hello?.gifts ?? false)
  const joinedAt = useWatchView((s) => s.joinedAt)
  const daredAt = useWatchView((s) => s.daredAt)
  const me = useHogbucks((s) => s.me)
  const [prices, setPrices] = useState<Map<string, number>>(() => new Map([...BOARS.map((b) => [b.id, b.price] as const), [STAMPEDE.id, STAMPEDE.price]]))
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
        for (const r of rows) if (r.item.startsWith('boar-') && typeof r.price === 'number') m.set(r.item, r.price)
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

  const ask = { name, room, takes, balance: me?.balance ?? null, rode: me?.rode ?? null, owed: me?.owed ?? 0, joinedAt, daredAt, now }

  const send = async (item: ChaseItem) => {
    const stake = (prices.get(item) ?? 0) * (double ? 2 : 1)
    const problem = dareProblem(item, stake, { ...ask, now: nowMs() })
    if (problem) return setSaid({ text: problem, bad: true })
    setBusy(true)
    setSaid(null)
    try {
      const r = await boarFromTray(item, double, stake, tapKey())
      const who = r.boar ? boarLabel(r.boar) : 'The boar'
      setSaid({
        text:
          r.counter === 'decoy'
            ? `${name}’s bacon decoy sent ${r.boar ? boarLabel(r.boar) : 'it'} off the road. Stakes back.`
            : r.capped
              ? `${who} is on the way, but it plays for nothing: one of you has won all they can from friends today. Stakes back after.`
              : `${who} is on the way. ${stake.toLocaleString('en-US')} each is held until it’s over.`,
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

  const stampede = async () => {
    const left = STAMPEDE_POOL - (room?.herd ?? 0)
    const amount = Math.min(left, Math.max(STAMPEDE_CHIP_MIN, chip))
    const problem = dareProblem(STAMPEDE.id, amount, { ...ask, now: nowMs() })
    if (problem) return setSaid({ text: problem, bad: true })
    setBusy(true)
    setSaid(null)
    try {
      const r = await chipIntoHerd(amount, tapKey())
      setSaid({ text: r.full ? 'That filled it. The stampede’s on its way.' : `In. ${r.pooled} of ${STAMPEDE_POOL} so far.`, bad: false })
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), bad: true })
    } finally {
      setBusy(false)
    }
  }

  // one reason stopping every boar (no wave yet, shields up) is said once, over them; otherwise each says its own
  const problems = BOARS.filter((b) => b.ready).map((b) => dareProblem(b.id, (prices.get(b.id) ?? b.price) * (double ? 2 : 1), ask))
  const shared = problems[0] && problems.every((p) => p === problems[0]) ? problems[0] : null
  const herdWhy = dareProblem(STAMPEDE.id, Math.max(STAMPEDE_CHIP_MIN, chip), ask)

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3" role="group" aria-label={`Send ${name} a boar`} data-testid="boar-tray">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold">Send a boar</h3>
          <p className="text-xs text-ink-dim">It bursts out of the hedge behind {name}. They escape it and keep your stake; it catches them and you get yours back plus theirs.</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={double} onChange={(e) => setDouble(e.target.checked)} data-testid="boar-double" />
          Double (twice the stakes; they wave to take it)
        </label>
      </div>
      <ChaseGap name={name} />
      {shared && (
        <p className="text-sm text-warn" role="status" data-testid="boar-locked">
          {shared}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {BOARS.filter((b) => b.ready).map((b) => {
          const price = (prices.get(b.id) ?? b.price) * (double ? 2 : 1)
          const problem = dareProblem(b.id, price, ask)
          return (
            <button
              key={b.id}
              type="button"
              disabled={busy || problem !== null}
              onClick={() => void send(b.id)}
              title={problem ? `${b.blurb} ${problem}` : b.blurb}
              className="flex min-h-14 items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-2.5 py-2 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line"
              data-testid={`boar-${b.id}`}
            >
              <BoarPortrait size={b.size} className="h-7 w-10 shrink-0" />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold leading-tight">{b.name}</span>
                <span className="text-xs text-ink-dim">
                  <HogAmount n={price} /> each
                </span>
                {/* why it's greyed out, as words, as the dares say it (an iPhone never shows a hover title) */}
                {problem && !shared && (
                  <span className="line-clamp-2 text-xs text-ink-dim" data-testid={`boar-why-${b.id}`}>
                    {problem}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="boar-stampede">
        <PawPrint className="size-5 text-accent" aria-hidden />
        <span className="font-semibold">Stampede</span>
        <span className="text-ink-dim">
          {room?.herd ?? 0} of {STAMPEDE_POOL} pooled
        </span>
        <input type="number" min={STAMPEDE_CHIP_MIN} max={STAMPEDE_POOL} step={10} value={chip} onChange={(e) => setChip(Number(e.target.value))} aria-label="Chip in, Hogbucks" className="h-8 w-20 rounded-lg border border-line bg-panel-2 px-2 font-display tabular-nums" />
        <button type="button" disabled={busy || herdWhy !== null} onClick={() => void stampede()} className="h-8 rounded-lg border border-line bg-panel-2 px-3 font-semibold hover:border-accent disabled:opacity-50" title={STAMPEDE.blurb} data-testid="boar-stampede-chip">
          Chip in
        </button>
        {herdWhy && herdWhy !== shared && <span className="basis-full text-xs text-ink-dim">{herdWhy}</span>}
      </div>
      {said && (
        <p className={cn('text-sm', said.bad ? 'text-bad' : 'text-good')} role={said.bad ? 'alert' : 'status'} data-testid="boar-said">
          {said.text}
        </p>
      )}
    </div>
  )
}

/** While a chase plays on the rider's road: how far back the boar is, as the rider's app says it (about once a second). */
function ChaseGap({ name }: { name: string }) {
  const [gap, setGap] = useState<{ m: number; label: string } | null>(null)
  useEffect(() => {
    const t = setInterval(() => {
      const now = nowMs()
      const c = chaseNow(watchViewStore.getState().moments, now)
      if (!c || c.p.phase !== 'chase' || !c.m.track) return setGap((g) => (g ? null : g))
      const tag = c.m.herd?.[0] ?? c.m.boar
      const m = Math.round(c.m.track.gapAt(now))
      const label = c.m.kind === 'stampede' ? 'The stampede' : tag ? tag.name : 'The boar'
      setGap((g) => (g && g.m === m && g.label === label ? g : { m, label }))
    }, 500)
    return () => clearInterval(t)
  }, [])
  if (!gap) return null
  return (
    <p className="flex items-center gap-2 text-sm text-ink-dim" role="status" data-testid="boar-gap">
      {gap.label} is {gap.m} m behind {name}
      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-panel-3" aria-hidden>
        <span className="block h-full bg-accent" style={{ width: `${Math.round(gapShare(gap.m) * 100)}%` }} />
      </span>
    </p>
  )
}

/** A boar as the Pixel Road draws it, galloping frame one, sharp at any size. */
export function BoarPortrait({ size, className }: { size: BoarSize; className?: string }) {
  return <BlockPicture block={boarFrames(size).run[1]!} className={className} />
}

/** A block of the Pixel Road's pixels (a boar, the rasher) as a picture, sharp at any size. */
export function BlockPicture({ block, className }: { block: { w: number; h: number; px: Uint32Array }; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    c.width = block.w
    c.height = block.h
    const img = g.createImageData(block.w, block.h)
    new Uint32Array(img.data.buffer).set(block.px)
    g.putImageData(img, 0, 0)
  }, [block])
  return <canvas ref={ref} className={cn('object-contain [image-rendering:pixelated]', className)} aria-hidden />
}
