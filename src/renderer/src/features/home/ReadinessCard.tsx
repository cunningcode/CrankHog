import { useEffect, useState } from 'react'
import { bodyBatteryWords, hm, learningWords, READINESS_WORDS, type HealthSource, type Readiness } from '@core/health/readiness'
import { dateKey } from '@core/workout/schedule'
import { todaysReadiness } from '../../health/recovery'
import { hardToday, keepPlan, keptToday, SwapChanged, swapMade, swapToday, undoSwap, type SwapDone, type SwapOffer } from '../../health/readiness-swap'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'

// Home's readiness card: last night's sleep, HRV and resting heart rate from the rider's WHOOP or Garmin against their
// own last week (core/health/readiness.ts), WHOOP's recovery score, and Body Battery's level on waking. Only while one
// of them is connected and sharing, and credited under its title, as Garmin's brand rules ask. Until three nights are in it shows
// last night's numbers without a verdict (`learningWords`), unless something like a short night pulled it down.

const TONE = { ready: 'border-good/50', steady: 'border-warn/50', rest: 'border-bad/50' } as const
export function ReadinessCard() {
  const [r, setR] = useState<Readiness | null>(null)
  const [source, setSource] = useState<HealthSource>('garmin')
  // read again on a new day: Home left open overnight shows this morning's, not yesterday's
  const today = dateKey(useNow())
  // on a low day, today's hard session swapped for an easier one, with one tap and an undo (as a coach card does it)
  const [offer, setOffer] = useState<SwapOffer | null>(null)
  const [applied, setApplied] = useState<SwapDone | null>(null)
  // the rider's own call to keep it as planned: no more offers today
  const [kept, setKept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void todaysReadiness().then(async (x) => {
      if (!live) return
      setR(x?.readiness ?? null)
      if (x) setSource(x.source)
      // a swap made earlier today keeps its Undo, after leaving Home and coming back
      const made = await swapMade().catch(() => null)
      if (!live) return
      setApplied(made)
      setKept(await keptToday().catch(() => false))
      if (!made && x) setOffer(await hardToday(x.readiness.level).catch(() => null))
    })
    return () => {
      live = false
    }
  }, [today])
  const swap = async () => {
    if (!offer) return
    setBusy(true)
    setProblem(null)
    try {
      setApplied(await swapToday(offer))
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const undo = async () => {
    if (!applied) return
    setBusy(true)
    setProblem(null)
    try {
      await undoSwap()
      setApplied(null)
      setOffer(r ? await hardToday(r.level).catch(() => null) : null)
    } catch (e) {
      if (e instanceof SwapChanged) {
        // edited or removed since: nothing to undo any more
        setApplied(null)
        setProblem(e.message)
        return
      }
      // kept, so Undo can be tried again
      setProblem(e instanceof Error ? `Couldn’t put it back: ${e.message}` : 'Couldn’t put it back.')
    } finally {
      setBusy(false)
    }
  }
  if (!r) return null
  const words = READINESS_WORDS[r.level]
  const learning = learningWords(r)
  const facts = [
    r.today.recovery != null ? `Recovery ${Math.round(r.today.recovery)} %` : null,
    r.today.sleepS !== null ? `Sleep ${hm(r.today.sleepS)}${r.today.sleepScore !== null ? ` · score ${Math.round(r.today.sleepScore)}` : ''}` : null,
    r.today.hrv !== null ? `HRV ${Math.round(r.today.hrv)} ms${r.baseline.hrv !== null ? ` (week ${r.baseline.hrv})` : ''}` : null,
    r.today.restingHr !== null ? `Resting HR ${Math.round(r.today.restingHr)}${r.baseline.restingHr !== null ? ` (usual ${r.baseline.restingHr})` : ''}` : null,
    bodyBatteryWords(r.today),
  ].filter((x): x is string => x !== null)
  return (
    <section className={cn('mt-4 rounded-2xl border bg-panel px-5 py-4', learning?.title ? 'border-line' : TONE[r.level])} aria-label="Readiness" data-testid="readiness-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-lg font-semibold">{learning?.title ?? words.title}</h2>
        <span className="text-xs text-ink-faint">From your {source === 'whoop' ? 'WHOOP' : 'Garmin'}, last night</span>
      </div>
      <p className="mt-1 text-sm text-ink-dim">
        {r.reasons.length > 0 ? `${r.reasons.join('; ').replace(/^./, (c) => c.toUpperCase())}. ` : ''}
        {learning?.title ? learning.note : words.advice}
      </p>
      {facts.length > 0 && <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular text-ink-dim">{facts.map((f) => <span key={f}>{f}</span>)}</p>}
      {learning && !learning.title && <p className="mt-1 text-xs text-ink-faint" data-testid="readiness-learning">{learning.note}</p>}
      {(offer || applied) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {applied ? (
            <>
              <span className="text-good" data-testid="readiness-swapped">
                Today’s {applied.name} is now {applied.to}.
              </span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void undo()}>
                Undo
              </Button>
            </>
          ) : offer ? (
            <>
              <Button size="sm" disabled={busy} onClick={() => void swap()} data-testid="readiness-swap">
                Make today’s {offer.name} {r.level === 'rest' ? (offer.sport === 'ride' ? 'an easy spin' : 'easy') : 'steady'}
              </Button>
              {kept ? (
                <span className="text-ink-dim">Kept as planned.</span>
              ) : (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void keepPlan().then(() => setKept(true))} data-testid="readiness-keep">
                  Keep it as planned
                </Button>
              )}
            </>
          ) : null}
          {problem && <span className="text-bad">{problem}</span>}
        </div>
      )}
    </section>
  )
}
