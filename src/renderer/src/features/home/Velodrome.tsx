import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { cn } from '../../ui/cn'
import { InfieldCoach } from './InfieldCoach'
import type { CoachBody, CoachTalk } from './infield-coach'
import { CX1, CX2, CY, lanePoint, oval, VIEW, type TrackRider } from './track'

// The velodrome from above (the brand mark's own geometry and colours), with
// one rider on the boards for everyone who rode this week: you (with your own
// face, if you added one) and your friends, each under a tag with how far
// they've ridden (track.ts weekTrack). The further, the faster they lap. The coach stands in the
// infield, roaming about and shouting at you (InfieldCoach.tsx), their eyes
// on Sir Loin.
//
// Sir Loin is up on the stayers' line whatever the rider did this week. On a
// week with no rides he has the whole track to himself, which is the point.
// He can also be cranked (`@core/mascot/crank`): `hogSpeed` says how many
// times his usual pace he's lapping at, and `onCrank` hears every click on the
// track, and whether it landed on him.

const LANES = [128, 150, 172]
/** How far over a head's middle its name tag sits, and the tag's height, in the picture's units. */
const TAG_UP = 42
const TAG_H = 26
const TAG_PAD = 20
/** A tag's width before it's measured (and where text can't be: tests): about a character's width each. */
const guessTagW = (text: string) => text.length * 7.6 + TAG_PAD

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
  const onTrack = useMemo(() => (hog ? [...riders, hog] : [...riders]), [riders, hog])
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

  useEffect(() => {
    const svg = ref.current
    if (!svg) return
    const els = [...svg.querySelectorAll<SVGGElement>('[data-rider]')]
    // name tags, sized to their words and kept inside the picture
    const tags = new Map<number, { el: SVGGElement; w: number }>()
    for (const el of svg.querySelectorAll<SVGGElement>('[data-tag]')) {
      const i = Number(el.dataset.tag)
      const text = el.querySelector('text')
      const rect = el.querySelector('rect')
      let w = guessTagW(text?.textContent ?? '')
      try {
        const measured = text?.getComputedTextLength?.()
        if (measured && measured > 0) w = measured + TAG_PAD
      } catch {
        // not laid out (hidden, or no layout at all): keep the guess
      }
      rect?.setAttribute('x', String(-w / 2))
      rect?.setAttribute('width', String(w))
      tags.set(i, { el, w })
    }
    // spread the pack out, then let each ride lap at its own pace
    onTrack.forEach((r, i) => laps.current.has(r.id) || laps.current.set(r.id, i / Math.max(1, onTrack.length)))
    const place = () =>
      els.forEach((el, i) => {
        const rider = onTrack[i]
        if (!rider) return
        const p = lanePoint(laps.current.get(rider.id) ?? 0, rider.lane ?? LANES[i % LANES.length]!)
        if (rider.id === hogId) hogAt.current = p.x
        el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`)
        const tag = tags.get(i)
        if (tag) {
          const x = Math.min(VIEW.x + VIEW.w - tag.w / 2 - 2, Math.max(VIEW.x + tag.w / 2 + 2, p.x))
          tag.el.setAttribute('transform', `translate(${x.toFixed(1)} ${(p.y - TAG_UP * (rider.scale ?? 1)).toFixed(1)})`)
        }
      })
    place()
    if (reduced) return
    let raf = 0
    let last: number | null = null
    const step = (now: number) => {
      const dt = last === null ? 0 : (now - last) / 1000
      last = now
      for (const rider of onTrack) {
        const x = rider.id === hogId ? (speed.current?.(now) ?? 1) : 1
        laps.current.set(rider.id, ((laps.current.get(rider.id) ?? 0) + (dt * x) / rider.lapS) % 1)
      }
      place()
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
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
            <g key={r.id} data-rider data-hog={r.id === hog?.id || undefined} data-testid={r.id === hog?.id ? 'velodrome-hog' : r.friend ? 'velodrome-friend' : 'velodrome-rider'}>
              <title>{r.label}</title>
              <circle r={26 * s} fill="var(--color-board)" stroke={r.friend ? 'var(--color-line-strong)' : 'var(--color-night)'} strokeWidth={4} />
              <g transform={`scale(${1.8 * s})`}>{r.head ?? head}</g>
            </g>
          )
        })}
        {/* name tags over the heads, drawn after every rider so none goes under someone else's head */}
        {onTrack.map(
          (r, i) =>
            r.tag && (
              <g key={`tag-${r.id}`} data-tag={i} data-testid="velodrome-tag" pointerEvents="none" aria-hidden>
                <rect x={-guessTagW(`${r.tag.name} · ${r.tag.value}`) / 2} y={-TAG_H / 2} width={guessTagW(`${r.tag.name} · ${r.tag.value}`)} height={TAG_H} rx={TAG_H / 2} fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth={2} />
                <text y={5} textAnchor="middle" fontSize={14} fontWeight={700} fill="var(--color-ink)">
                  {r.tag.name}
                  <tspan fontWeight={400} fill="var(--color-ink-dim)">
                    {' · '}
                    {r.tag.value}
                  </tspan>
                </text>
              </g>
            ),
        )}
      </svg>
      {coach && <InfieldCoach talk={coach.talk} body={coach.body} hogX={hogX} onClick={coach.onClick} label={coach.label} />}
    </div>
  )
}
