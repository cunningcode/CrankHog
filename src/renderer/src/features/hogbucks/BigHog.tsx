import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { bigHogSize, feedProblem, FEED_MAX, type BigHog } from '@core/hogbucks/big-hog'
import { unlockState, unlockWords } from '@core/hogbucks/big-hog-unlocks'
import { BIG_HOG_H, BIG_HOG_W, BigHogPainter } from '@core/hogbucks/big-hog-art'
import { hogbucks } from '@core/hogbucks/ranks'
import { quietly } from '../../app/stale-build'
import { refreshUnlocks, useUnlocks } from '../../hogbucks/big-hog-unlocks'
import { hogbucksCloud } from '../../hogbucks/client'
import { refreshLedger } from '../../hogbucks/earn-pass'
import { tapKey } from '../../hogbucks/shop'
import { hogbucksStore, useHogbucks } from '../../hogbucks/store'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { useNow } from '../../ui/useNow'
import { paintArtWithPhotos } from '../../wardrobe/photo-head'
import { onFrame } from '../community/crew/figure-loop'
import type { BigHog3D } from './big-hog-3d'
import { HogAmount, HogCoin } from './HogCoin'

// Feed the Big Hog (the shop's Silly shelf): the community's one giant hog,
// as big as everything everyone has fed it, in pixels or in 3D as this device
// draws avatars (`avatar.view`, flipped by the small tag in its corner), with
// what everyone has given it, the next size, what this rider has given, and a
// box to feed it any amount (hogbucks_big_hog_feed: never more than the piggy
// bank, never while a deleted workout is owed for). It's also where the house
// hog's 5 % of bet winnings goes. Not a bet, so on the iPhone too.

/** How long it chews after a feed, ms. */
const CHEW_FOR_MS = 2_400

/** The Big Hog in pixels at `total`, alive at the Pixel Road's pace (one still picture under Reduce Motion or `still`). */
export function BigHogPixels({ total, chewUntil = 0, still = false, className }: { total: number; chewUntil?: number; still?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const reduced = useReducedMotion()
  const quiet = still || reduced
  const [painter] = useState(() => new BigHogPainter())
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const draw = (t: number) => {
      const art = painter.draw(total, t, t < chewUntil, quiet)
      paintArtWithPhotos(canvas.current, art.px, art.w, art.h)
    }
    draw(performance.now())
    if (quiet) return
    let visible = true
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)) : null
    io?.observe(el)
    const off = onFrame((t) => visible && draw(t))
    return () => {
      off()
      io?.disconnect()
    }
  }, [painter, total, chewUntil, quiet])
  return <canvas ref={canvas} width={BIG_HOG_W} height={BIG_HOG_H} className={cn('h-auto max-w-full', className)} style={{ imageRendering: 'pixelated', aspectRatio: `${BIG_HOG_W} / ${BIG_HOG_H}` }} aria-hidden />
}

/** The Big Hog in 3D: built once, sized and fed as things change; back to pixels where it can't be drawn. */
function BigHogThree({ total, fedAt, onFail }: { total: number; fedAt: number; onFail: () => void }) {
  const holder = useRef<HTMLDivElement>(null)
  const scene = useRef<BigHog3D | null>(null)
  const reduced = useReducedMotion()
  const latest = useRef({ total, onFail })
  useLayoutEffect(() => {
    latest.current = { total, onFail }
  })
  useEffect(() => {
    const box = holder.current
    if (!box) return
    let live = true
    const el = document.createElement('canvas')
    el.className = 'absolute inset-0 block size-full'
    el.setAttribute('aria-hidden', 'true')
    box.appendChild(el)
    const lost = () => live && latest.current.onFail()
    el.addEventListener('webglcontextlost', lost)
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => scene.current?.setPaused(!e?.isIntersecting)) : null
    io?.observe(box)
    void (async () => {
      const m = await quietly(() => import('./big-hog-3d'))
      if (!live) return
      const s = await m.createBigHog3D(el, { reduceMotion: reduced, total: latest.current.total })
      if (!live) return s.dispose()
      scene.current = s
    })().catch((e: unknown) => {
      console.error('[big hog] the 3D hog could not be drawn', e)
      if (live) latest.current.onFail()
    })
    return () => {
      live = false
      el.removeEventListener('webglcontextlost', lost)
      io?.disconnect()
      scene.current?.dispose()
      scene.current = null
      el.remove()
    }
  }, [reduced])
  useEffect(() => {
    scene.current?.setTotal(total)
  }, [total])
  useEffect(() => {
    if (fedAt > 0) scene.current?.chew()
  }, [fedAt])
  return <div ref={holder} className="relative w-full" style={{ aspectRatio: `${BIG_HOG_W} / ${BIG_HOG_H}` }} data-testid="big-hog-3d" aria-hidden />
}

/** The shop's Big Hog: the hog, its size and the community's total, and the feed box. */
export function BigHogPanel() {
  const view = useSettings((s) => s.avatar.view)
  const balance = useHogbucks((s) => s.me?.balance ?? 0)
  const owed = useHogbucks((s) => s.me?.owed ?? 0)
  const [hog, setHog] = useState<BigHog | null>(null)
  const [failed3d, setFailed3d] = useState(false)
  const [amount, setAmount] = useState('')
  // one key per feed: a double tap or a retry feeds once; a new one after each feed that went in
  const [key, setKey] = useState(tapKey)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [fedAt, setFedAt] = useState(0)
  useEffect(() => {
    let live = true
    hogbucksCloud
      .bigHog()
      .then((h) => live && setHog(h))
      .catch((e: unknown) => live && setSaid(`The Big Hog couldn’t be found: ${e instanceof Error ? e.message : String(e)}`))
    // what its sizes unlock, read again (the database marks any it has reached)
    void refreshUnlocks()
    return () => {
      live = false
    }
  }, [])
  const total = hog?.total ?? 0
  const size = bigHogSize(total)
  const n = Math.floor(Number(amount))
  const problem = amount.trim() === '' ? null : feedProblem(n, balance, owed)
  const three = view === '3d' && !failed3d
  const feed = async () => {
    setBusy(true)
    setSaid(null)
    try {
      const r = await hogbucksCloud.feedBigHog(n, key)
      setKey(tapKey())
      setAmount('')
      setHog((h) => ({ total: r.total, feeds: (h?.feeds ?? 0) + 1, mine: (h?.mine ?? 0) + n }))
      setFedAt(performance.now())
      setSaid(`It ate ${hogbucks(n)}.`)
      void refreshUnlocks()
      // the piggy bank and its list, read again
      const me = await hogbucksCloud.me().catch(() => null)
      if (me) hogbucksStore.setState({ me })
      await refreshLedger().catch(() => undefined)
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3" data-testid="big-hog">
      <div className="relative grid place-items-center overflow-hidden rounded-xl bg-panel-2 px-4 py-4">
        {three ? <BigHogThree total={total} fedAt={fedAt} onFail={() => setFailed3d(true)} /> : <BigHogPixels total={total} chewUntil={fedAt ? fedAt + CHEW_FOR_MS : 0} className="w-full" />}
        <button
          type="button"
          className="absolute right-1.5 top-1.5 rounded border border-line bg-panel px-1.5 py-px font-display text-[11px] font-bold text-ink-dim hover:text-ink"
          onClick={() => {
            setFailed3d(false)
            void patchSettings({ avatar: { view: three ? '2d' : '3d' } })
          }}
          aria-label={three ? 'Show the Big Hog in 2D' : 'Show the Big Hog in 3D'}
          title={failed3d ? 'This device couldn’t draw the hog in 3D' : undefined}
          data-testid="big-hog-view"
        >
          {three ? '2D' : '3D'}
        </button>
      </div>
      <div className="grid gap-1 text-sm">
        <div className="font-display text-lg font-semibold" data-testid="big-hog-stage">
          {size.stage.name}
        </div>
        <div className="text-ink-dim">
          Everyone has fed it <HogAmount n={total} className="font-semibold text-ink" />
          {hog && hog.feeds > 0 ? `, ${hogbucks(hog.feeds)} ${hog.feeds === 1 ? 'time' : 'times'}` : ''}.
        </div>
        {size.next && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-panel-3">
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(size.share * 100)}%` }} />
            </div>
            <div className="mt-1 text-xs text-ink-faint">
              Next size at {hogbucks(size.next.from)}: {hogbucks(size.toGo)} to go.
            </div>
          </div>
        )}
        <div className="text-ink-dim">{hog && hog.mine > 0 ? `You’ve fed it ${hogbucks(hog.mine)}.` : 'You haven’t fed it yet.'}</div>
      </div>
      <Unlocks total={total} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          min={1}
          max={Math.min(FEED_MAX, Math.max(1, balance))}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-line bg-panel-2 px-3 py-2"
          placeholder="How many Hogbucks"
          aria-label="Hogbucks to feed the Big Hog"
        />
        <Button variant="primary" disabled={busy || amount.trim() === '' || problem !== null} onClick={() => void feed()} data-testid="big-hog-feed">
          <HogCoin className="size-4" /> Feed it{n >= 1 ? ` ${hogbucks(n)}` : ''}
        </Button>
      </div>
      <p className="text-xs text-ink-faint">You have {hogbucks(balance)}. What it eats is gone for good, and makes it bigger for everyone.</p>
      {(problem ?? said) && (
        <p className="text-sm font-semibold" role="status">
          {problem ?? said}
        </p>
      )}
    </div>
  )
}

/** What the Big Hog's sizes unlock for everyone, and where each stands (the database decides when one is reached). */
function Unlocks({ total }: { total: number }) {
  const unlocks = useUnlocks((s) => s.unlocks)
  const now = useNow(60_000)
  return (
    <div className="grid gap-1.5" data-testid="big-hog-unlocks">
      <div className="eyebrow text-ink-faint">What it unlocks for everyone</div>
      {unlocks.map((u) => (
        <div key={u.id} className="flex items-baseline gap-2 text-sm" data-testid={`big-hog-unlock-${u.id}`}>
          <span className={cn('size-2 shrink-0 rounded-full', u.reachedAt !== null ? 'bg-accent' : 'bg-panel-3')} aria-hidden />
          <div className="min-w-0">
            <div className={u.reachedAt !== null ? 'text-ink' : 'text-ink-dim'}>{unlockWords(u)}</div>
            <div className="text-xs text-ink-faint">{unlockState(u, total, now)}</div>
          </div>
        </div>
      ))}
    </div>
  )
}
