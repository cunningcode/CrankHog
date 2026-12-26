import { useEffect, useState } from 'react'
import { easedWords, planWords, type DayCall, type PlannedToday } from '@core/home/day-call'
import { bodyBatteryWords, hm, learningWords, READINESS_WORDS } from '@core/health/readiness'
import type { TodaysReadiness } from '../../health/recovery'
import { hardToday, keepPlan, keptToday, SwapChanged, swapMade, swapToday, undoSwap, type SwapDone, type SwapOffer } from '../../health/readiness-swap'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'

// Home's readiness card: last night's sleep, HRV and resting heart rate from the rider's WHOOP or Garmin against their
// own last week (core/health/readiness.ts), WHOOP's recovery score, and Body Battery's level on waking. Only while one
// of them is connected and sharing, and credited under its title, as Garmin's brand rules ask. Until three nights are in it shows
// last night's numbers without a verdict (`learningWords`), unless something like a short night pulled it down.

const TONE = { ready: 'border-good/50', steady: 'border-warn/50', rest: 'border-bad/50' } as const

/**
 * `read` is Home's one read of last night (`useReadiness`), and `day` the call its headline and suggestion go by: a good
 * night under a lot of fatigue doesn't say go hard here either. `plan` is today's session, which the advice is about.
 */
export function ReadinessCard({ read, day = null, plan = null }: { read: TodaysReadiness | null; day?: DayCall | null; plan?: PlannedToday | null }) {
  const r = read?.readiness ?? null
  // an easy day for fatigue or the last ride, whatever last night was: the swap offers an easy session then too
  const tired = day?.call === 'easy' && day.why !== 'recovery'
  const level = tired ? 'rest' : (r?.level ?? 'ready')
  // on a low day, today's hard session swapped for an easier one, with one tap and an undo (as a coach card does it)
  const [offer, setOffer] = useState<SwapOffer | null>(null)
  const [applied, setApplied] = useState<SwapDone | null>(null)
  // the rider's own call to keep it as planned: no more offers today
  const [kept, setKept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!read) return
    let live = true
    void (async () => {
      // a swap made earlier today keeps its Undo, after leaving Home and coming back
      const made = await swapMade().catch(() => null)
      if (!live) return
      setApplied(made)
      const keep = await keptToday().catch(() => false)
      if (!live) return
      setKept(keep)
      const hard = made ? null : await hardToday(level, Date.now(), tired).catch(() => null)
      if (live) setOffer(hard)
    })()
    return () => {
      live = false
    }
  }, [read, level, tired])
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
      setOffer(r ? await hardToday(level, Date.now(), tired).catch(() => null) : null)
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
  if (!read || !r) return null
  const learning = learningWords(r)
  const eased = day && easedWords(r.level, day, plan)
  // an easier call for other reasons is a verdict of its own, even while it's still learning the rider's normal
  const learningTitle = eased ? null : (learning?.title ?? null)
  // a low night with something planned: what to do about that session, not a bike workout nobody planned
  const low = plan && r.level !== 'ready' ? { title: READINESS_WORDS[r.level].title, advice: `${r.reasons.length > 0 ? '' : 'Recovery looks low. '}${planWords(r.level === 'rest' ? 'easy' : 'steady', plan)}` } : null
  const words = eased ?? low ?? READINESS_WORDS[r.level]
  const facts = [
    r.today.recovery != null ? `Recovery ${Math.round(r.today.recovery)} %` : null,
    r.today.sleepS !== null ? `Sleep ${hm(r.today.sleepS)}${r.today.sleepScore !== null ? ` · score ${Math.round(r.today.sleepScore)}` : ''}` : null,
    r.today.hrv !== null ? `HRV ${Math.round(r.today.hrv)} ms${r.baseline.hrv !== null ? ` (week ${r.baseline.hrv})` : ''}` : null,
    r.today.restingHr !== null ? `Resting HR ${Math.round(r.today.restingHr)}${r.baseline.restingHr !== null ? ` (usual ${r.baseline.restingHr})` : ''}` : null,
    bodyBatteryWords(r.today),
  ].filter((x): x is string => x !== null)
  return (
    <section className={cn('mt-4 rounded-2xl border bg-panel px-5 py-4', learningTitle ? 'border-line' : TONE[eased && r.level === 'ready' ? 'steady' : level])} aria-label="Readiness" data-testid="readiness-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-lg font-semibold">{learningTitle ?? words.title}</h2>
        <span className="text-xs text-ink-faint">From your {read.source === 'whoop' ? 'WHOOP' : 'Garmin'}, last night</span>
      </div>
      <p className="mt-1 text-sm text-ink-dim">
        {r.reasons.length > 0 ? `${r.reasons.join('; ').replace(/^./, (c) => c.toUpperCase())}. ` : ''}
        {learning && learningTitle ? learning.note : words.advice}
      </p>
      {facts.length > 0 && <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular text-ink-dim">{facts.map((f) => <span key={f}>{f}</span>)}</p>}
      {learning && !learningTitle && <p className="mt-1 text-xs text-ink-faint" data-testid="readiness-learning">{learning.note}</p>}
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
                Make today’s {offer.name} {level === 'rest' ? (offer.sport === 'ride' ? 'an easy spin' : 'easy') : 'steady'}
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
