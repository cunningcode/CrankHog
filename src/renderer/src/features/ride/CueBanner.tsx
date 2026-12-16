import { useEffect, useState, type ReactNode } from 'react'
import { MessageSquareText } from 'lucide-react'
import { PRIORITY, packById } from '@core/persona'
import { useCoachTalk, type TalkLine } from '../../coach/talk'
import { CoachToon } from '../../coach/toon/CoachToon'
import { toonFor } from '../../coach/toon/heads'
import { LEAVE_MS } from '../../coach/toon/motion'
import { liveStore } from '../../stores/live'
import { CUE_SHOW_MS, useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { usePanelView } from './use-panel-view'
import { useWatchBannerShown } from '../../community/watch-host'
import { WatchBanner } from '../watch/WatchBanner'

const riderCadence = () => liveStore.getState().cadence

/**
 * Over a picture (the full window's Pixel Road and map), the banner's accent tint is mixed into the panel's colour
 * rather than laid over whatever is behind it, so its words stay as readable as on the ride screen.
 */
const SOLID = { background: 'color-mix(in srgb, var(--color-accent) 10%, var(--color-panel))' }

/**
 * The latest workout cue or coach line, shown for ~10 s. A persona with a caricature says its own lines. `solid` puts
 * it on an opaque box, for over a picture. `coachLines` says the coach's lines here even with the Pixel Road showing:
 * in a full window too short for their bubble, as on the map and in 3D. `compact` sets it smaller, for a sky with little
 * room over the riders. `holdLines` keeps the coach's own lines back (cues, notices and safety still come) until it's
 * lifted, when one still current shows. `aside` goes at its right, while it shows.
 */
export function CueBanner({
  solid = false,
  coachLines = false,
  compact = false,
  holdLines = false,
  aside,
}: {
  solid?: boolean
  coachLines?: boolean
  compact?: boolean
  holdLines?: boolean
  aside?: ReactNode
}) {
  const cue = useRide((s) => s.cue)
  const coach = useRide((s) => s.snapshot?.coachLine ?? null)
  const talk = useCoachTalk((s) => s.line)
  // the open Pixel Road says the coach's own lines in a speech bubble; the banner keeps cues, notices and safety,
  // and the lines of a coach with a caricature, who says them here with their own talking head.
  // On a journey with the map or 3D showing instead, the banner says them all.
  const onRoad = usePanelView().shown === 'road'
  const alongside = useSettings((s) => s.coach.rideAlong === 'open' && s.coach.enabled) && onRoad && !coachLines
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const showCue = cue !== null && now - cue.at < CUE_SHOW_MS
  // friends who've just come to watch (Hogbucks): after a workout cue, before the coach's lines; a safety prompt beats it
  const arrival = useWatchBannerShown()
  const safety = coach !== null && talk?.text === coach && talk.priority >= PRIORITY.safety
  const inBubble = alongside && !showCue && coach !== null && talk?.text === coach && talk.personaId !== null && talk.priority < PRIORITY.safety && !toonFor(talk.personaId)
  const held = holdLines && !showCue && coach !== null && talk?.text === coach && talk.personaId !== null && talk.priority < PRIORITY.safety
  const text = showCue ? cue.text : inBubble || held ? null : coach
  // safety prompts stay plain, whoever's pack they came from
  const toonLine = !showCue && !inBubble && !held && coach !== null && talk?.text === coach && talk.priority < PRIORITY.safety && toonFor(talk.personaId) ? talk : null
  const stage = useToonStage(toonLine, text !== null)
  if (arrival && !showCue && !safety) return <WatchBanner solid={solid} compact={compact} />
  if (stage.line) return <ToonBanner line={stage.line} leaving={stage.leaving} solid={solid} compact={compact} aside={aside} />
  if (!text) return null
  // a coach's own line here (the map, 3D, or a sky with no room for the bubble): its ride moment takes this banner
  const coachLine = !showCue && !safety && talk !== null && talk.personaId !== null && text === talk.text ? talk : null
  return (
    <div
      className={cn('flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 font-medium', compact ? 'px-4 py-2 text-sm' : 'px-5 py-3 text-base')}
      style={solid ? SOLID : undefined}
      role="status"
      aria-live="polite"
      data-testid="cue"
      data-solid={solid || undefined}
      data-snap-toon={coachLine ? true : undefined}
      data-line={coachLine?.id}
    >
      <MessageSquareText className={cn('shrink-0 text-accent', compact ? 'size-4' : 'size-5')} />
      <span className="min-w-0 flex-1">{text}</span>
      {aside}
    </div>
  )
}

/**
 * The caricature's line, kept on stage for a moment after it's over so the
 * toon can ride off. Anything else waiting to be shown (a workout cue) goes on
 * straight away instead.
 */
function useToonStage(line: TalkLine | null, otherText: boolean): { line: TalkLine | null; leaving: boolean } {
  const [shown, setShown] = useState<TalkLine | null>(line)
  const [prev, setPrev] = useState<TalkLine | null>(line)
  if (line !== prev) {
    setPrev(line)
    if (line) setShown(line)
  }
  // something else takes the banner: no ride-off, and nothing left to ride off later
  if (line === null && otherText && shown !== null) setShown(null)
  const leaving = line === null && shown !== null && !otherText
  useEffect(() => {
    if (!leaving) return
    const id = setTimeout(() => setShown(null), LEAVE_MS)
    return () => clearTimeout(id)
  }, [leaving])
  return { line: line ?? (leaving ? shown : null), leaving }
}

function ToonBanner({ line, leaving, solid, compact, aside }: { line: TalkLine; leaving: boolean; solid: boolean; compact: boolean; aside?: ReactNode }) {
  const speaking = useCoachTalk((s) => s.speaking)
  const words = useCoachTalk((s) => s.words)
  const toon = toonFor(line.personaId)
  if (!toon || !line.personaId) return null
  const meta = packById(line.personaId)?.meta
  const name = meta?.name ?? 'Coach'
  return (
    <div
      className={cn('flex items-center gap-3 overflow-x-clip rounded-2xl border border-accent/40 bg-accent/10 py-1.5 pl-3 pr-5 transition-opacity duration-500', leaving && 'opacity-0')}
      style={solid ? SOLID : undefined}
      role="status"
      aria-live="polite"
      data-testid="cue"
      data-solid={solid || undefined}
      // the line's ride moment takes this banner, talking head and all (moments/compose.ts)
      data-snap-toon={leaving ? undefined : true}
      data-line={line.id}
    >
      <CoachToon
        heads={toon.heads}
        setKey={line.personaId}
        tie={toon.tie}
        lineKey={line.id}
        text={line.text}
        speaking={speaking}
        words={words}
        enter
        leaving={leaving}
        cadence={riderCadence}
        height={compact ? 46 : 76}
        label={`${name}, riding a bike`}
      />
      <p className={cn('min-w-0 flex-1 font-medium', compact ? 'text-sm' : 'text-base')}>{line.text}</p>
      {aside}
    </div>
  )
}
