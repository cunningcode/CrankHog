import { useEffect, useRef, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { PRIORITY } from '@core/persona'
import { CLIMB_FTP, clipS, GUST_FTP, MISSION_S, overlayAt, REWARD_ITEMS, REWARD_TITLE, STEALTH_QUIET_FTP, type DirectorView } from '@core/missions/hoarfrost'
import { useCoachTalk } from '../../coach/talk'
import { clipUrl, hoarfrostClipEnded, useHoarfrost } from '../../missions/hoarfrost'
import { getRuntime } from '../../runtime/composition'
import { useLive } from '../../stores/live'
import { useRide } from '../../stores/ride'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { formatDuration } from '../../ui/format'
import { useReducedMotion } from '../../ui/use-reduced-motion'

// Operation Hoarfrost's screen: the footage over the whole window, two video
// players taking turns so a clip starts on the last one's final frame (both are
// the same key frame), the words over it, and a strip of the live ride along
// the bottom. Under Reduce Motion each clip is a still of its first frame, a key
// frame of the scene, up for as long as the clip would have played. Photoreal video is the mission's own exception to the brand
// (BRAND.md, Imagery); everything else wears the app's tokens.

/** How loud the footage's own sound plays under Snowcap and the coach. */
const FOOTAGE_VOLUME = 0.6
/** How long Snowcap's subtitle stays up, ms. */
const SUBTITLE_MS = 6000

export function HoarfrostScreen() {
  const view = useHoarfrost((s) => s.view)
  const t = useHoarfrost((s) => s.t)
  const saving = useRide((s) => s.saving)
  const still = useReducedMotion()
  if (!view) return null
  // over the toasts too: one over End mission would hide the way out
  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-night text-board" data-testid="hoarfrost-screen">
      {still ? <Stills view={view} /> : <Player view={view} />}
      <Words view={view} t={t} />
      <SafetyLine />
      <RideStrip t={t} finished={view.finished} saving={saving} />
    </div>
  )
}

function Player({ view }: { view: DirectorView }) {
  const a = useRef<HTMLVideoElement>(null)
  const b = useRef<HTMLVideoElement>(null)
  // which player is showing, and the clip start each is on
  const [front, setFront] = useState<0 | 1>(0)
  const loaded = useRef<[number, number]>([-1, -1])
  const seqOf = useRef<[number, number]>([-1, -1])

  // a new clip: load it into the player behind, start it, and bring it forward once it's playing
  useEffect(() => {
    const players = [a.current, b.current]
    const backIndex: 0 | 1 = loaded.current[front] === -1 ? front : front === 0 ? 1 : 0
    const back = players[backIndex]
    const url = clipUrl(view.clip)
    if (!back || !url || loaded.current[backIndex] === view.seq) return
    loaded.current[backIndex] = view.seq
    seqOf.current[backIndex] = view.seq
    back.src = url
    back.volume = FOOTAGE_VOLUME
    back.playbackRate = view.rate > 0 ? view.rate : 1
    const show = () => {
      setFront(backIndex)
      const other = players[backIndex === 0 ? 1 : 0]
      other?.pause()
    }
    back.addEventListener('playing', show, { once: true })
    back.play().catch(() => {
      // a browser that won't play sound unasked: play it muted rather than not at all
      back.muted = true
      void back.play().catch(() => show())
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.seq, view.clip])

  // the rate follows the rider's power; paused, the picture holds
  useEffect(() => {
    const p = [a.current, b.current][front]
    if (!p) return
    if (view.rate === 0) p.pause()
    else {
      p.playbackRate = view.rate
      if (p.paused && !p.ended && !view.holding) void p.play().catch(() => undefined)
    }
  }, [view.rate, view.holding, front])

  const ended = (i: 0 | 1) => {
    if (i === front) hoarfrostClipEnded(seqOf.current[i])
  }
  const shown = (i: 0 | 1) => cn('absolute inset-0 size-full object-cover', i === front ? 'opacity-100' : 'opacity-0')

  // a clip that can't play moves on (onError) rather than hold the mission up
  return (
    <>
      <video ref={a} playsInline preload="auto" onEnded={() => ended(0)} onError={() => ended(0)} className={shown(0)} />
      <video ref={b} playsInline preload="auto" onEnded={() => ended(1)} onError={() => ended(1)} className={shown(1)} />
    </>
  )
}

const STILL_TICK_MS = 100

/** The footage held still: each clip's first frame, and the clip's end said when it would have come at the rider's pace. */
function Stills({ view }: { view: DirectorView }) {
  const url = clipUrl(view.clip)
  const rate = useRef(view.rate)
  useEffect(() => {
    rate.current = view.rate
  }, [view.rate])
  useEffect(() => {
    let played = 0
    let last = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      played += ((now - last) / 1000) * rate.current
      last = now
      if (played < clipS(view.clip)) return
      clearInterval(id)
      hoarfrostClipEnded(view.seq)
    }, STILL_TICK_MS)
    return () => clearInterval(id)
  }, [view.seq, view.clip])
  // a moment in: a browser may paint nothing for a video that's never been played or sought
  return url && <video key={url} src={`${url}#t=0.01`} muted playsInline preload="auto" className="absolute inset-0 size-full object-cover" data-testid="hoarfrost-still-frame" />
}

function Words({ view, t }: { view: DirectorView; t: number }) {
  const radio = useHoarfrost((s) => s.radio)
  const simulated = useLive((f) => f.simulated)
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 500)
    return () => clearInterval(id)
  }, [])
  const o = overlayAt(t, view)
  const subtitle = radio && now - radio.at < SUBTITLE_MS ? radio.text : null
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-0 bg-night" style={{ opacity: Math.max(o.black, o.dim) }} />
      {o.objective && (
        <div className="absolute left-6 top-6 max-w-sm border-l-2 border-accent pl-3 text-sm font-semibold uppercase tracking-wider drop-shadow" data-testid="hoarfrost-objective">
          {o.objective}
        </div>
      )}
      {o.noise !== null && (
        <div className="absolute right-6 top-6 w-48" data-testid="hoarfrost-noise">
          <div className="eyebrow mb-1 text-board/80">Noise</div>
          <div className="h-2 overflow-hidden rounded-full bg-board/20">
            <div className={cn('h-full transition-[width]', o.noise >= 50 ? 'bg-bad' : o.noise >= 25 ? 'bg-warn' : 'bg-good')} style={{ width: `${o.noise}%` }} />
          </div>
        </div>
      )}
      {o.card && (
        <div key={o.card.key} className="absolute inset-x-0 top-1/3 text-center drop-shadow-lg">
          {o.card.lines.map((line, i) => (
            <div
              key={i}
              className={cn(
                'font-display uppercase',
                o.card!.style === 'title' && (i === 0 ? 'text-5xl font-bold tracking-[0.3em] sm:text-7xl' : 'mt-3 text-lg tracking-widest text-board/80'),
                o.card!.style === 'place' && (i === 0 ? 'text-3xl font-semibold tracking-widest sm:text-4xl' : 'mt-2 text-xl tracking-widest text-board/80'),
                o.card!.style === 'banner' && 'text-4xl font-bold tracking-widest sm:text-6xl',
              )}
            >
              {line}
            </div>
          ))}
        </div>
      )}
      {o.countdown && (
        <div className="absolute inset-x-0 top-1/4 text-center drop-shadow-lg" data-testid="hoarfrost-countdown">
          <div className="font-display text-2xl font-semibold uppercase tracking-widest text-warn">{o.countdown.label}</div>
          <div className="tabular font-display text-8xl font-bold">{o.countdown.n}</div>
        </div>
      )}
      {o.alert && <div className="absolute inset-x-0 top-1/2 text-center font-display text-5xl font-bold uppercase tracking-widest text-bad drop-shadow-lg sm:text-7xl">{o.alert}</div>}
      {subtitle && (
        <div className="absolute inset-x-0 bottom-28 flex justify-center px-6">
          <div className="max-w-2xl rounded bg-night/70 px-4 py-2 text-center text-lg" data-testid="hoarfrost-radio">
            <span className="eyebrow mr-2 text-board/70">Snowcap</span>
            {subtitle}
          </div>
        </div>
      )}
      {o.reward && (
        <div className="absolute inset-0 grid place-items-center" data-testid="hoarfrost-reward">
          <div className="text-center">
            <div className="font-display text-4xl font-bold uppercase tracking-widest text-gold sm:text-5xl">{REWARD_TITLE}</div>
            <ul className="mt-6 space-y-2 text-xl">
              {REWARD_ITEMS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-board/80">{simulated ? 'A simulated ride doesn’t open it. Ride it for real.' : 'In your Locker once the ride is saved.'}</p>
          </div>
        </div>
      )}
    </div>
  )
}

/** The live ride along the bottom: what the rider needs while the footage plays, and the way out. */
function RideStrip({ t, finished, saving }: { t: number; finished: boolean; saving: boolean }) {
  const power = useLive((f) => f.power)
  const cadence = useLive((f) => f.cadence)
  const hr = useLive((f) => f.hr)
  const target = useRide((s) => s.snapshot?.targetW ?? null)
  const step = useRide((s) => s.snapshot?.segmentLabel ?? null)
  const ftpW = useHoarfrost((s) => s.ftpW)
  // the depot has no target, only a line to stay under; the wall is ridden on a slope, so its target is the power to hold
  const quiet = step === 'Stealth' && ftpW > 0 ? Math.round(STEALTH_QUIET_FTP * ftpW) : null
  const hold = ftpW > 0 && step === 'Climb' ? Math.round(CLIMB_FTP.value * ftpW) : ftpW > 0 && step === 'Gust' ? Math.round(GUST_FTP * ftpW) : null
  const finish = () => void getRuntime().rides.finish()
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-center gap-6 bg-gradient-to-t from-night/90 to-transparent px-6 pb-5 pt-10">
      <Stat label="Power" value={power === null ? '–' : Math.round(power)} unit="W" />
      {quiet !== null ? (
        <Stat label="Stay under" value={quiet} unit="W" />
      ) : (
        <Stat label={hold !== null ? `${step} · hold` : (step ?? 'Target')} value={hold ?? (target === null ? 'All out' : Math.round(target))} unit={hold !== null || target !== null ? 'W' : ''} />
      )}
      <Stat label="Cadence" value={cadence === null ? '–' : Math.round(cadence)} unit="rpm" />
      <Stat label="Heart rate" value={hr === null ? '–' : Math.round(hr)} unit="bpm" />
      <Stat label="Mission" value={formatDuration(Math.max(0, MISSION_S - t))} unit="left" />
      <div className="ml-auto pointer-events-auto">
        <Button variant={finished ? 'primary' : 'secondary'} size="sm" disabled={saving} onClick={finish} data-testid="hoarfrost-finish">
          {finished ? 'Finish and save' : 'End mission'}
        </Button>
      </div>
    </div>
  )
}

function Stat({ label, value, unit }: { label: string; value: string | number; unit: string }) {
  return (
    <div>
      <div className="eyebrow text-board/70">{label}</div>
      <div className="tabular font-display text-3xl font-semibold">
        {value}
        {unit && <span className="ml-1 text-sm text-board/70">{unit}</span>}
      </div>
    </div>
  )
}

/**
 * The coach's safety prompts (distress, a heart rate that looks wrong), which the ride screen shows in its cue banner:
 * the footage covers that banner, so they go over the footage instead, above everything else on it.
 */
function SafetyLine() {
  const coach = useRide((s) => s.snapshot?.coachLine ?? null)
  const talk = useCoachTalk((s) => s.line)
  if (coach === null || talk?.text !== coach || talk.priority < PRIORITY.safety) return null
  return (
    <div className="absolute inset-x-0 top-6 z-10 flex justify-center px-6" data-testid="hoarfrost-safety">
      <div className="flex max-w-2xl items-center gap-3 rounded-2xl border border-bad/60 bg-panel px-5 py-3 text-base font-medium text-ink" role="alert">
        <ShieldAlert className="size-5 shrink-0 text-bad" />
        <span>{coach}</span>
      </div>
    </div>
  )
}
