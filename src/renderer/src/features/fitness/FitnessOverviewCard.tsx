import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from '@tanstack/react-router'
import { MessageSquare, RefreshCw, Sparkles, Square } from 'lucide-react'
import { fitnessOverview, type FitnessFacts } from '@core/metrics'
import { coachVoiceKey, coachVoiceNow, fitnessContext, fitnessFacts, streamAi, type StreamHandle } from '../../ai/client'
import { handToCoach } from '../../ai/handoff'
import { aiReady } from '../../coach/quips'
import { db } from '../../db/db'
import { useCoachPack } from '../../coach/custom'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'

const KV_KEY = 'fitness.overview'

/** One request per overview key across mounts, so leaving and coming back never pays twice. */
const inFlight = new Set<string>()
/** Keys already written or attempted this session: an error is not retried on its own, only with Rewrite. */
const tried = new Set<string>()

interface CachedOverview {
  /** The facts and coach settings it was written from: a change means it's stale. */
  key: string
  text: string
}

/**
 * The Fitness page in words. The app writes a plain read of the numbers
 * itself; with an AI provider the coach writes one in their own voice, once
 * per change in the data or the coach. Either can go to the coach chat.
 */
export function FitnessOverviewCard({ rideCount }: { rideCount: number | undefined }) {
  const otherSports = (useLiveQuery(() => db().activities.count(), []) ?? 0) > 0
  const ftp = useLiveQuery(() => db().ftpHistory.count(), [])
  const lastRide = useLiveQuery(() => db().rides.orderBy('startedAt').last().then((r) => r?.id ?? null), [rideCount])
  const facts = useLiveQuery(() => fitnessFacts(), [rideCount, ftp])
  const cached = useLiveQuery(() => db().kv.get(KV_KEY).then((r) => (r?.value as CachedOverview | undefined) ?? null), [])
  const coach = useSettings((s) => s.coach)
  const persona = useCoachPack(coach.personaId).meta
  const [ai, setAi] = useState(false)
  const [streamed, setStreamed] = useState<{ key: string; text: string } | null>(null)
  const [running, setRunning] = useState<StreamHandle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const stream = useRef<StreamHandle | null>(null)
  const navigate = useNavigate()

  const hasData = !!facts && facts.ctl !== null
  // stale when a ride, the FTP or the coach changes, not every day as fitness decays
  const key = facts && lastRide !== undefined ? `${rideCount}|${lastRide}|${ftp}|${facts.ftpW}|${coachVoiceKey()}` : null

  const write = async (f: FitnessFacts, k: string) => {
    if (inFlight.has(k)) return
    inFlight.add(k)
    try {
      await writeOnce(f, k)
    } finally {
      inFlight.delete(k)
      stream.current = null
    }
  }

  const writeOnce = async (f: FitnessFacts, k: string) => {
    setError(null)
    let acc = ''
    const h = streamAi('fitness-summary', [{ role: 'user', content: `${coachVoiceNow()}\n\nWrite my fitness overview.\n${await fitnessContext(f)}` }], (d) => {
      acc += d
      setStreamed({ key: k, text: acc })
    })
    stream.current = h
    setRunning(h)
    const res = await h.done
    setRunning(null)
    if (res.error) {
      setStreamed(null)
      // cancelled by leaving the page: write it next visit
      if (res.code === 'cancelled') tried.delete(k)
      // no AI, or no OK yet to send to it (the overview never asks: it writes itself): nothing to say here
      else setError(res.code === 'not-configured' || res.code === 'consent' ? null : res.error)
      return
    }
    const text = (res.text ?? acc).trim()
    setStreamed({ key: k, text })
    await db().kv.put({ key: KV_KEY, value: { key: k, text } satisfies CachedOverview })
  }

  // With an AI provider, the coach writes a fresh overview whenever the numbers (or the coach) change.
  useEffect(() => {
    if (!facts || !key || !hasData || cached === undefined || cached?.key === key || tried.has(key)) return
    let live = true
    void aiReady().then((ok) => {
      if (!live) return
      setAi(ok)
      if (ok && !tried.has(key)) {
        tried.add(key)
        void write(facts, key)
      }
    })
    return () => {
      live = false
    }
    // write is recreated every render; the key decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hasData, cached])
  useEffect(() => {
    let live = true
    void aiReady().then((ok) => live && setAi(ok))
    return () => {
      live = false
      // leaving the page stops the writing; it resumes next visit
      stream.current?.cancel()
    }
  }, [])

  const coachText = streamed?.key === key ? streamed.text : cached?.key === key ? cached.text : null
  const local = facts ? fitnessOverview(facts) : null
  const shown = coachText || local
  const byCoach = !!coachText

  const ask = () => {
    if (!shown) return
    handToCoach({ title: 'Fitness overview', text: shown })
    void navigate({ to: '/coach' })
  }

  return (
    <Card data-testid="fitness-overview">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="size-4 text-accent" /> Overview
          </span>
        }
        subtitle={
          // the overview (and the coach) reads rides recorded here only; the tiles below count every sport
          otherSports
            ? `${byCoach ? `${persona.name}'s read` : 'A plain read'} of your rides only. The numbers below count every sport, so they can be higher.`
            : byCoach
              ? `${persona.name}'s read of the numbers below.`
              : 'A plain read of the numbers below.'
        }
        actions={
          <>
            {running ? (
              <Button size="sm" variant="ghost" onClick={() => running.cancel()}>
                <Square className="size-3.5" /> Stop
              </Button>
            ) : (
              ai &&
              hasData &&
              facts &&
              key && (
                <Button size="sm" variant="ghost" onClick={() => void write(facts, key)} data-testid="fitness-overview-rewrite">
                  <RefreshCw className="size-3.5" /> {byCoach ? 'Rewrite' : "Coach's take"}
                </Button>
              )
            )}
            {ai && hasData && (
              <Button size="sm" onClick={ask} disabled={!!running} data-testid="fitness-overview-ask">
                <MessageSquare className="size-3.5" /> Ask the coach
              </Button>
            )}
          </>
        }
      />
      <CardBody>
        {shown ? (
          <p className="max-w-prose text-sm leading-relaxed" data-testid="fitness-overview-text">
            {shown}
            {running && <span className="text-ink-faint"> …</span>}
          </p>
        ) : (
          <div className="h-10" />
        )}
        {error && <div className="mt-2 text-xs text-bad">The coach couldn't write this one ({error}). The plain read is above.</div>}
        {!ai && hasData && (
          <div className="mt-2 text-xs text-ink-faint">
            Turn on an AI provider in{' '}
            <Link to="/settings" className="text-accent underline">
              Settings → AI
            </Link>{' '}
            for your coach's take, and to ask them about it.
          </div>
        )}
      </CardBody>
    </Card>
  )
}
