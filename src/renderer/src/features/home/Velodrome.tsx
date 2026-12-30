import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { cn } from '../../ui/cn'
import { InfieldCoach } from './InfieldCoach'
import type { CoachBody, CoachTalk } from './infield-coach'
import { CX1, CX2, CY, lanePoint, oval, TAG_H, VIEW, type TrackRider } from './track'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

// The velodrome from above (the brand mark's own geometry and colours), with
// one rider on the boards for everyone who rode this week: you (with your own
// face, if you added one) and your friends (their photo, else their avatar),
// each under a tag with the Hogbucks they earned this week (track.ts
// weekTrack), the week's top one crowned. The more, the faster they lap. A
// tag sits just under its own face and goes round with it, never moving off
// to dodge another (Ray, December 2026: tags hopping about and trailing lines
// to their riders looked wrong in a crowd). In a bunch they overlap, in an
// order that never changes: yours on top, then the week's best down; pointing
// at or tapping a rider brings theirs to the top. Riders go over Sir Loin, so
// he never hides anyone. The coach stands in the infield, roaming about and
// shouting at you (InfieldCoach.tsx), their eyes on Sir Loin.
//
// Sir Loin is up on the stayers' line whatever the rider did this week. On a
// week with no rides he has the whole track to himself, which is the point.
// He can also be cranked (`@core/mascot/crank`): `hogSpeed` says how many
// times his usual pace he's lapping at, and `onCrank` hears every click on the
// track, and whether it landed on him.

const LANES = [128, 150, 172]
/** The gap between a face and the tag under it, and the tag's padding, in the picture's units. */
const TAG_GAP = 1
const TAG_PAD = 20
/** The coin in a tag, and the gaps either side of it; a tag without one has " · " between name and value. */
const COIN = 14
const COIN_GAP = 5
const DOT = ' · '
/** A run of text's width before it's measured (and where text can't be: tests): about a character's width each. */
const guessW = (text: string) => text.length * 7.6
/** Drawn about 30 times a second, as the coach on the infield is (ms). */
const FRAME_MS = 1000 / 30
/** The most one frame moves anyone on by (s). */
const MAX_STEP_S = 0.1
/** A head's radius on the track, before its scale. */
const HEAD_R = 26

export function Velodrome({
  riders,
  hog,
  head,
  coach,
  hogSpeed,
  onCrank,
  className,
}: {
  riders: readonly TrackRider[]
  hog?: TrackRider
  head: ReactNode
  /** The coach on the infield, and what they're saying; a click on them brings another line. */
  coach?: { talk: CoachTalk; body: CoachBody; onClick?: () => void; label?: string }
  /** Read every frame, on the `performance.now()` clock. */
  hogSpeed?: (nowMs: number) => number
  onCrank?: (onHog: boolean) => void
  className?: string
}) {
  const reduced = useReducedMotion()
  const ref = useRef<SVGSVGElement>(null)
  // Sir Loin first, so every rider is drawn over him
  const onTrack = useMemo(() => (hog ? [hog, ...riders] : [...riders]), [riders, hog])
  // read through a ref, so a new function from the parent doesn't restart the animation
  const speed = useRef(hogSpeed)
  useEffect(() => {
    speed.current = hogSpeed
  }, [hogSpeed])
  // how far round each rider is, by id: added up frame by frame, so Sir Loin
  // can speed up without jumping, and kept across renders, so nobody is put
  // back on the line when the page around the track changes
  const laps = useRef(new Map<string, number>())
  const hogId = hog?.id
  // where Sir Loin is across the track, for the coach to keep an eye on
  const hogAt = useRef<number | null>(null)
  const hogX = useCallback(() => hogAt.current, [])
  // the rider pointed at or tapped last, whose tag goes on top of the rest
  const [lifted, setLifted] = useState<string | null>(null)
  const liftAt = useCallback((target: EventTarget) => {
    const id = target instanceof Element ? (target.closest<SVGGElement>('[data-rider-id]')?.dataset.riderId ?? null) : null
    setLifted(id)
  }, [])
  // tags bottom to top: the last rider listed first, so yours ends up on top, the week's best under it, and so on
  const tagOrder = useMemo(() => {
    const order = onTrack.map((r, i) => ({ r, i })).filter(({ r }) => r.tag).reverse()
    const at = order.findIndex(({ r }) => r.id === lifted)
    if (at >= 0) order.push(...order.splice(at, 1))
    return order
  }, [onTrack, lifted])

  useEffect(() => {
    const svg = ref.current
    if (!svg) return
    const els = [...svg.querySelectorAll<SVGGElement>('[data-rider]')]
    // name tags, sized to their words: the name, then the coin and the number, or " · " and the value
    const tags = new Map<number, SVGGElement>()
    const width = (el: SVGTextElement | null) => {
      let w = guessW(el?.textContent ?? '')
      try {
        const measured = el?.getComputedTextLength?.()
        if (measured && measured > 0) w = measured
      } catch {
        // not laid out (hidden, or no layout at all): keep the guess
      }
      return w
    }
    for (const el of svg.querySelectorAll<SVGGElement>('[data-tag]')) {
      const i = Number(el.dataset.tag)
      const rider = onTrack[i]
      if (!rider) continue
      const name = el.querySelector<SVGTextElement>('[data-part="name"]')
      const value = el.querySelector<SVGTextElement>('[data-part="value"]')
      const coin = el.querySelector<SVGGElement>('[data-part="coin"]')
      const nameW = width(name)
      const valueW = value ? width(value) : 0
      const mid = value && coin ? COIN_GAP * 2 + COIN : 0
      const w = nameW + mid + valueW + TAG_PAD
      const left = -w / 2 + TAG_PAD / 2
      name?.setAttribute('x', String(left))
      coin?.setAttribute('transform', `translate(${left + nameW + COIN_GAP + COIN / 2} 0)`)
      value?.setAttribute('x', String(left + nameW + mid))
      const rect = el.querySelector('rect')
      rect?.setAttribute('x', String(-w / 2))
      rect?.setAttribute('width', String(w))
      tags.set(i, el)
    }
    // spread the pack out, then let each ride lap at its own pace
    onTrack.forEach((r, i) => laps.current.has(r.id) || laps.current.set(r.id, i / Math.max(1, onTrack.length)))
    const place = () => {
      const at = onTrack.map((rider, i) => {
        const p = lanePoint(laps.current.get(rider.id) ?? 0, rider.lane ?? LANES[i % LANES.length]!)
        const s = (rider.scale ?? 1) * (rider.friend ? 0.85 : 1)
        return { ...p, r: HEAD_R * s + 2 }
      })
      els.forEach((el, i) => {
        const p = at[i]
        if (!p) return
        if (onTrack[i]?.id === hogId) hogAt.current = p.x
        el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`)
      })
      // each tag just under its own face, wherever that is
      for (const [i, el] of tags) {
        const p = at[i]
        if (p) el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${(p.y + p.r + TAG_GAP + TAG_H / 2).toFixed(1)})`)
      }
    }
    place()
    if (reduced) return
    let raf = 0
    let last: number | null = null
    const step = (now: number) => {
      // back from a rest, everyone carries on from where they stood
      const dt = last === null ? 0 : Math.min(MAX_STEP_S, (now - last) / 1000)
      last = now
      const cranked = (speed.current?.(now) ?? 1) > 1
      for (const rider of onTrack) {
        const x = rider.id === hogId ? (speed.current?.(now) ?? 1) : 1
        laps.current.set(rider.id, ((laps.current.get(rider.id) ?? 0) + (dt * x) / rider.lapS) % 1)
      }
      place()
      // every frame only while Sir Loin is being cranked: at their usual pace nobody can tell
      raf = nextDecorationFrame(step, cranked ? 0 : FRAME_MS)
    }
    raf = nextDecorationFrame(step)
    return () => dropFrame(raf)
  }, [onTrack, hogId, reduced])

  return (
    // the coach is a canvas over the picture, placed in its viewBox's terms
    <div className={cn('relative', className)}>
      <svg
        ref={ref}
        viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
        className="block h-auto w-full"
        onClick={onCrank ? (e) => onCrank(e.target instanceof Element && e.target.closest('[data-hog]') !== null) : undefined}
        // no text selected by a run of clicks on the track
        onMouseDown={onCrank ? (e) => e.detail > 1 && e.preventDefault() : undefined}
        onPointerOver={(e) => liftAt(e.target)}
        onPointerDown={(e) => liftAt(e.target)}
        role="img"
        aria-label={
          riders.length === 0
            ? `The velodrome, with nobody on it but ${hog?.label ?? 'the hog'}`
            : `The velodrome, with ${riders.length} rider${riders.length === 1 ? '' : 's'}: ${riders.map((r) => r.label).join('; ')}`
        }
      >
        <path d={`M${CX1} 413 L${CX2} 413 A99 99 0 0 1 ${CX2} 611 L${CX1} 611 A99 99 0 0 1 ${CX1} 413 Z`} fill="var(--color-stayer)" />
        {/* a hairline round the outside of the boards, so they still read on the light theme's pale ground */}
        <path d={oval(203)} fill="none" stroke="var(--color-line-strong)" strokeWidth={3} />
        <path d={oval(150)} fill="none" stroke="var(--color-board)" strokeWidth={104} />
        <path d={oval(114)} fill="none" stroke="var(--color-azure)" strokeWidth={20} />
        <path d={oval(136)} fill="none" stroke="var(--color-night)" strokeWidth={6} />
        <path d={oval(156)} fill="none" stroke="var(--color-sprinter)" strokeWidth={9} />
        <path d={oval(182)} fill="none" stroke="var(--color-stayer)" strokeWidth={9} />
        {/* the finish line across the home straight */}
        <line x1={512} y1={CY - 204} x2={512} y2={CY - 96} stroke="var(--color-night)" strokeWidth={5} />
        {onTrack.map((r) => {
          // a friend's head is a touch smaller than yours, with a softer rim, so yours is the one you find first
          const s = (r.scale ?? 1) * (r.friend ? 0.85 : 1)
          return (
            <g key={r.id} data-rider data-rider-id={r.tag ? r.id : undefined} data-hog={r.id === hog?.id || undefined} data-testid={r.id === hog?.id ? 'velodrome-hog' : r.friend ? 'velodrome-friend' : 'velodrome-rider'}>
              <title>{r.label}</title>
              <circle r={HEAD_R * s} fill="var(--color-board)" stroke={r.friend ? 'var(--color-line-strong)' : 'var(--color-night)'} strokeWidth={4} />
              <g transform={`scale(${1.8 * s})`}>{r.head ?? head}</g>
              {r.crown && (
                <path
                  data-testid="velodrome-crown"
                  transform={`translate(0 ${-HEAD_R * s - 3}) scale(${s})`}
                  d="M-9 4 L-10.5 -5 L-4.5 -0.5 L0 -8 L4.5 -0.5 L10.5 -5 L9 4 Z"
                  fill="var(--color-gold)"
                  stroke="var(--color-night)"
                  strokeWidth={1.6}
                  strokeLinejoin="round"
                />
              )}
            </g>
          )
        })}
        {/* name tags under the heads, drawn after every rider so none goes under someone else's head */}
        {tagOrder.map(
          ({ r, i }) =>
            r.tag && (
              <g key={`tag-${r.id}`} data-tag={i} data-testid="velodrome-tag" pointerEvents="none" aria-hidden>
                <rect y={-TAG_H / 2} height={TAG_H} rx={TAG_H / 2} fill="var(--color-panel)" stroke={r.friend ? 'var(--color-line-strong)' : 'var(--color-accent)'} strokeWidth={2} />
                <text data-part="name" y={5} fontSize={14} fontWeight={700} fill="var(--color-ink)">
                  {r.tag.name}
                </text>
                {r.tag.value !== undefined && r.tag.coin && (
                  <g data-part="coin">
                    <circle r={COIN / 2 - 0.75} fill="var(--color-gold)" stroke="var(--color-gold-edge)" strokeWidth={1.5} />
                    <ellipse cy={0.6} rx={2.6} ry={2} fill="var(--color-gold-edge)" />
                  </g>
                )}
                {r.tag.value !== undefined && (
                  <text data-part="value" y={5} fontSize={14} fontWeight={r.tag.coin ? 700 : 400} fill="var(--color-ink-dim)" className={r.tag.coin ? 'font-display' : undefined}>
                    {r.tag.coin ? r.tag.value : `${DOT}${r.tag.value}`}
                  </text>
                )}
              </g>
            ),
        )}
      </svg>
      {coach && <InfieldCoach talk={coach.talk} body={coach.body} hogX={hogX} onClick={coach.onClick} label={coach.label} />}
    </div>
  )
}
