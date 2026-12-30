// The coach standing on the Home velodrome's infield, and their speech
// bubble over the track. The figure roams the infield, breathing, fidgeting
// and watching Sir Loin go round, and shouts each line with a hand signal;
// the bubble writes the line out as it's said, its tail on the coach.
// Under Reduce Motion they stand still with the whole line up.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { COACH_SCENE } from '@core/avatar/coach-talk'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { CX1, CX2, coachFeetAt, VIEW } from './track'
import { CoachPainter, HEADROOM, standsPx, type CoachBody, type CoachTalk } from './infield-coach'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

/** SVG units per art px: the coach stands a little shorter than the infield is deep. */
const SCALE = 1.8
const MID = (CX1 + CX2) / 2
/** About 30 frames a second: smooth enough to walk by, a fraction of what the screen would draw. */
const FRAME_MS = 33

/** The coach on the infield: a canvas over the velodrome's SVG, placed in its viewBox's terms. A click (or Enter) brings another line. */
export function InfieldCoach({
  talk,
  body,
  hogX,
  onClick,
  label,
}: {
  talk: CoachTalk
  body: CoachBody
  hogX: () => number | null
  onClick?: () => void
  /** What a click does, for a screen reader: "Another line from the Drill Sergeant". */
  label?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const font = getComputedStyle(canvas).getPropertyValue('--font-display').trim() || 'system-ui, sans-serif'
    const painter = new CoachPainter(body, font)
    const stands = standsPx(body) * SCALE
    let feet = { x: MID, y: 0 }
    let raf = 0
    let last = -Infinity
    // nothing drawn while the coach is scrolled out of sight
    let visible = true
    // under Reduce Motion: painted, head and all, and left until the line changes
    let done = false

    const draw = (now: number) => {
      raf = 0
      if (!visible || done) return
      const due = now - last >= FRAME_MS - 4
      if (due) last = now
      raf = nextDecorationFrame(draw, last + FRAME_MS - now)
      if (!due) return
      const hog = hogX()
      const dx = hog === null ? 0 : hog - feet.x
      const m = talk.clock.at(now, { still: reduced, lookAt: Math.abs(dx) < 70 ? 0 : dx < 0 ? -1 : 1, textLength: talk.text?.length ?? 0 })
      painter.paint(canvas, m, now, reduced)
      // they walk in whole art px, so the picture stays crisp
      const at = coachFeetAt(m, stands)
      const x = Math.round(at.x / SCALE) * SCALE
      const y = Math.round(at.y / SCALE) * SCALE
      if (x !== feet.x || y !== feet.y) {
        feet = { x, y }
        canvas.style.left = `${((x - (COACH_SCENE.w * SCALE) / 2 - VIEW.x) / VIEW.w) * 100}%`
        canvas.style.top = `${((y - (COACH_SCENE.feet + HEADROOM) * SCALE - VIEW.y) / VIEW.h) * 100}%`
      }
      talk.frame({ shown: m.shown, across: (x - MID) / VIEW.w })
      if (reduced && painter.complete) done = true
    }
    const wake = () => {
      if (!raf && visible && !done) raf = nextDecorationFrame(draw)
    }
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([e]) => {
            visible = !!e?.isIntersecting
            wake()
          })
    io?.observe(canvas)
    // a new line: a still coach is painted again (the bubble needs its frame)
    const offText = talk.subscribeText(() => {
      done = false
      wake()
    })
    wake()
    return () => {
      dropFrame(raf)
      io?.disconnect()
      offText()
    }
  }, [talk, body, hogX, reduced])

  return (
    <canvas
      ref={ref}
      data-testid="velodrome-coach"
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? label : undefined}
      aria-hidden={onClick ? undefined : true}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onClick()
            }
          : undefined
      }
      className={onClick ? 'absolute cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-accent' : 'absolute'}
      style={{
        width: `${((COACH_SCENE.w * SCALE) / VIEW.w) * 100}%`,
        aspectRatio: `${COACH_SCENE.w} / ${COACH_SCENE.h + HEADROOM}`,
        left: `${((MID - (COACH_SCENE.w * SCALE) / 2 - VIEW.x) / VIEW.w) * 100}%`,
        top: '30%',
      }}
    />
  )
}

/**
 * The coach's speech bubble over the track: the line written out as it's said, the tail pointing down at the coach.
 * It sits at the foot of a slot of its own height (room for four lines, and a longer line is cut at four on screen,
 * whole for a screen reader), so a new line, long or short, never moves the track or anything round it.
 */
export function CoachBubble({ talk, name }: { talk: CoachTalk; name: string }) {
  const text = useSyncExternalStore(talk.subscribeText, talk.getText, talk.getText)
  const slot = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLElement>(null)
  const said = useRef<HTMLSpanElement>(null)
  const unsaid = useRef<HTMLSpanElement>(null)
  const tail = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion()
  // widths read once per line and on a resize, never in the frame
  const size = useRef({ half: 0, slot: 0, tail: NaN, across: 0 })

  useLayoutEffect(() => {
    // a new line starts unsaid (it keeps its room, so the bubble doesn't grow word by word), or whole under Reduce Motion
    if (said.current) said.current.textContent = reduced ? (text ?? '') : ''
    if (unsaid.current) unsaid.current.textContent = reduced ? '' : (text ?? '')
    size.current.half = (box.current?.offsetWidth ?? 0) / 2 - 18
    size.current.tail = NaN
  }, [text, reduced])

  useEffect(() => {
    const el = slot.current
    if (!el) return
    const place = () => {
      const s = size.current
      const px = Math.round(Math.max(-s.half, Math.min(s.half, s.across * s.slot)))
      if (tail.current && px !== s.tail) {
        s.tail = px
        tail.current.style.left = `calc(50% + ${px}px)`
      }
    }
    // a resize puts the tail back on the coach at once, even with no frame coming (Reduce Motion)
    const measure = () => {
      size.current.slot = el.offsetWidth
      size.current.half = (box.current?.offsetWidth ?? 0) / 2 - 18
      size.current.tail = NaN
      place()
    }
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    const offFrame = talk.onFrame((f) => {
      const t = talk.text ?? ''
      const n = Math.min(t.length, f.shown)
      if (said.current && said.current.textContent?.length !== n) {
        said.current.textContent = t.slice(0, n)
        if (unsaid.current) unsaid.current.textContent = t.slice(n)
      }
      size.current.across = f.across
      place()
    })
    return () => {
      ro?.disconnect()
      offFrame()
    }
  }, [talk])

  return (
    <div ref={slot} className="mb-2 flex min-h-29 w-full items-end justify-center">
      {text && (
        <figure ref={box} className="relative w-max max-w-full" data-testid="hero-coach">
          <blockquote className="rounded-2xl border border-line-strong bg-panel-2 px-3.5 py-2 text-sm font-semibold leading-snug shadow-lg">
            <span className="sr-only">{text}</span>
            <span aria-hidden className="line-clamp-4">
              <span ref={said} />
              <span ref={unsaid} className="invisible" />
            </span>
            <figcaption className="mt-1 text-xs font-normal text-ink-faint">{name}</figcaption>
          </blockquote>
          {/* the tail, pointing down at the coach */}
          <span
            ref={tail}
            className="absolute -bottom-[7px] left-1/2 size-3.5 -translate-x-1/2 rotate-45 border-b border-r border-line-strong bg-panel-2"
            aria-hidden
          />
        </figure>
      )}
    </div>
  )
}
