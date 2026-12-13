// Who's going fastest. Before the race, the line-up: every rider who shares
// their prediction stands on the road to the finish in their kit, alive, in
// order of their predicted bike split (the fastest under the arch), with how
// far their line has moved this week. After it, the podium: the three fastest
// bike splits standing on their blocks, then everyone's result against what
// was predicted.
import { useCallback } from 'react'
import type { RaceEntry } from '@cloud/crew-race'
import { nightAt } from '@core/avatar/figure'
import { drawLineup, LINEUP_FEET, LINEUP_H, LINEUP_W, lineupSpots } from '@core/crew-race/scenes'
import { formatSplit } from '@core/crew-race/book'
import { lineMove, STATUS_LABEL } from '@core/crew-race/card'
import { cn } from '../../../ui/cn'
import { RiderFace } from '../shared'
import { useNow } from '../../../ui/useNow'
import { paintArt } from './figure-loop'
import { changeTone, coachSays, signedTime } from './format'
import { LiveFigure } from './LiveFigure'

/** Moved this much slower this week, a rider looks it. */
const SLOWER_S = 30

/**
 * The line-up: everyone on the road to the finish in their kit, in order of their predicted bike split, the fastest
 * under the arch on the right cheering now and then, each with their time and how far their line has moved this week.
 */
export function ProjectedLine({ entries, me }: { entries: readonly RaceEntry[]; me: string | null }) {
  const now = useNow(60_000)
  const night = nightAt(new Date(now))
  // painted whenever the canvas comes (it isn't there until someone has a line, which can be a sync after the page
  // opened) and again when day turns to night
  const paint = useCallback((el: HTMLCanvasElement | null) => {
    if (el) paintArt(el, drawLineup(night))
  }, [night])
  const lined = entries.filter((e) => e.card?.line).sort((a, b) => a.card!.line!.centerS - b.card!.line!.centerS)
  if (lined.length === 0) return null
  const spots = lineupSpots(lined.map((e) => e.card!.line!.centerS))
  const feet = LINEUP_FEET / LINEUP_H
  // each tag's row: up one for every faster rider whose tag it would sit on
  const tagRows: number[] = []
  spots.forEach((x, i) => {
    let row = 0
    while (spots.slice(0, i).some((o, j) => tagRows[j] === row && Math.abs(o - x) < 0.11)) row++
    tagRows.push(row)
  })
  // a figure's height as a share of the stage's: smaller as the crew grows, so twenty still fit
  const h = lined.length <= 6 ? 0.52 : lined.length <= 12 ? 0.42 : 0.34
  return (
    <div className="space-y-1">
      <div className="relative w-full overflow-hidden rounded-2xl border border-line" style={{ aspectRatio: `${LINEUP_W} / ${LINEUP_H}` }} data-testid="projected-line" aria-label="The line-up">
        <canvas ref={paint} width={LINEUP_W} height={LINEUP_H} className="absolute inset-0 size-full" style={{ imageRendering: 'pixelated' }} aria-hidden />
        {lined.map((e, place) => {
          const x = spots[place]!
          const move = lineMove(e.card)
          const top = `${(feet - h) * 100}%`
          return (
            <div key={e.userId} data-testid="projected-rider">
              <LiveFigure
                card={e.avatar}
                seed={e.userId}
                mood={move !== null && move > SLOWER_S ? 0.2 : 0.7}
                emote={place === 0 ? 'cheer' : null}
                className="pointer-events-none absolute w-auto -translate-x-1/2"
                // the faster in front where two stand close
                style={{ left: `${x * 100}%`, top, height: `${h * 100}%`, zIndex: lined.length - place }}
              />
              <div
                className={cn('absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-night/85 px-1.5 py-0.5 text-center leading-tight text-board', e.userId === me && 'ring-1 ring-accent')}
                // a tag steps up above any faster rider's standing close by, so none sit on each other
                style={{ left: `${x * 100}%`, top: `calc(${top} - ${tagRows[place]! * 44}px)`, zIndex: 2 * lined.length - place }}
              >
                <div className="text-[11px] font-semibold">
                  {place + 1}. {e.userId === me ? 'You' : e.name}
                </div>
                <div className="font-display text-[11px] tabular-nums">{formatSplit(e.card!.line!.centerS, true)}</div>
                {move !== null && (
                  <div className={cn('font-display text-[10px] tabular-nums', changeTone(move).replace('text-ink-faint', 'text-board/60'))} title="How far the line has moved this week">
                    {signedTime(move)}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex justify-between text-xs text-ink-faint">
        <span>Slower</span>
        <span>Faster</span>
      </div>
    </div>
  )
}

/** Every rider in the race: their prediction, its move since last week and how training's going. */
export function PredictionList({ entries, me }: { entries: readonly RaceEntry[]; me: string | null }) {
  const sorted = [...entries].sort((a, b) => (a.card?.line?.centerS ?? Infinity) - (b.card?.line?.centerS ?? Infinity))
  return (
    <ol className="divide-y divide-line" data-testid="prediction-list">
      {sorted.map((e, i) => {
        const line = e.card?.line
        const ch = lineMove(e.card)
        return (
          <li key={e.userId} className="flex flex-wrap items-center gap-3 py-2">
            <span className="w-5 text-right font-display text-sm text-ink-faint">{line ? i + 1 : ''}</span>
            <RiderFace rider={e} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{e.userId === me ? 'You' : e.name}</div>
              {line && coachSays(line) && (
                <div className="truncate text-xs text-ink-dim" title={coachSays(line)}>
                  {coachSays(line)}
                </div>
              )}
              {!line && <div className="text-xs text-ink-faint">{e.shares ? 'No prediction yet: it comes once there’s a bike course and their FTP and weight are in.' : 'Keeps their prediction to themselves.'}</div>}
            </div>
            {e.card?.status && <span className="rounded-full border border-line px-2 py-0.5 text-xs text-ink-dim">{STATUS_LABEL[e.card.status]}</span>}
            {ch !== null && (
              <span className={cn('w-20 text-right font-display text-[11px] tabular-nums', changeTone(ch))} title="How far the line has moved this week">
                {signedTime(ch)}
              </span>
            )}
            <span className="w-20 text-right font-display tabular-nums">{line ? formatSplit(line.centerS, true) : '–'}</span>
          </li>
        )
      })}
    </ol>
  )
}

const BLOCK = { 1: 'h-24', 2: 'h-16', 3: 'h-10' } as const

/** The three fastest bike splits on their blocks, second, first, third. */
export function Podium({ entries, me }: { entries: readonly RaceEntry[]; me: string | null }) {
  const finished = entries.filter((e) => e.result?.status === 'finished' && e.result.seconds !== null).sort((a, b) => a.result!.seconds! - b.result!.seconds!)
  const top = finished.slice(0, 3)
  if (top.length === 0) return null
  const order = [top[1], top[0], top[2]].filter((e): e is RaceEntry => !!e)
  return (
    <div className="flex items-end justify-center gap-3 pt-4" data-testid="race-podium">
      {order.map((e) => {
        const place = (top.indexOf(e) + 1) as 1 | 2 | 3
        return (
          <div key={e.userId} className="flex w-28 flex-col items-center">
            <LiveFigure card={e.avatar} seed={e.userId} mood={0.8} emote={place === 1 ? 'cheer' : null} pet style={{ height: place === 1 ? 88 : 72 }} />
            <div className="mt-1 max-w-full truncate text-sm font-semibold">{e.userId === me ? 'You' : e.name}</div>
            <div className="font-display text-sm tabular-nums text-ink-dim">{formatSplit(e.result!.seconds!, true)}</div>
            <div className={cn('mt-1 grid w-full place-items-center rounded-t-lg border border-b-0 border-line bg-panel-2 font-display text-2xl font-bold', BLOCK[place])}>{place}</div>
          </div>
        )
      })}
    </div>
  )
}

/** Everyone's result against their prediction, fastest first; DNF and DNS at the foot. */
export function ResultsList({ entries, me }: { entries: readonly RaceEntry[]; me: string | null }) {
  // finished by time, then did not finish or start, then waiting
  const rank = (e: RaceEntry): [number, number] => (e.result?.status === 'finished' ? [0, e.result.seconds!] : e.result ? [1, 0] : [2, 0])
  const sorted = [...entries].sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])
  return (
    <ol className="divide-y divide-line" data-testid="results-list">
      {sorted.map((e, i) => {
        const r = e.result
        const predicted = e.card?.line?.centerS ?? null
        const diff = r?.status === 'finished' && predicted ? r.seconds! - predicted : null
        const calledIt = diff !== null && predicted !== null && Math.abs(diff) <= predicted * 0.01
        return (
          <li key={e.userId} className="flex flex-wrap items-center gap-3 py-2">
            <span className="w-5 text-right font-display text-sm text-ink-faint">{r?.status === 'finished' ? i + 1 : ''}</span>
            <RiderFace rider={e} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm">{e.userId === me ? 'You' : e.name}</span>
            {calledIt && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">Called it</span>}
            {diff !== null && (
              <span className={cn('w-20 text-right font-display text-[11px] tabular-nums', changeTone(diff))} title="Against the prediction">
                {signedTime(diff)}
              </span>
            )}
            <span className="w-20 text-right font-display tabular-nums">{!r ? 'Waiting' : r.status === 'finished' ? formatSplit(r.seconds!, true) : r.status.toUpperCase()}</span>
          </li>
        )
      })}
    </ol>
  )
}
