import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { Dialog } from '../../ui/Dialog'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { ART_H, ART_W, titleMotion } from './title-motion'
import title from './title.jpg'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

/**
 * Hoggeymon: the title screen of the Hogfather's Debt campaign (Ray's own art), up while the game is built on the
 * `pet-battles` branch (Ray, December 2026). The picture is live (rain, fire, the moon, the runes:
 * `title-motion.ts`), Sir Loin's line sits under it, and Press start opens a window saying the campaign is coming soon.
 * Reached from Hoggeymon's front door (`PokeHogHome`), Campaign. Not in the iPhone app (the nav and the route leave it out).
 */
export function PokeHogPage() {
  const [open, setOpen] = useState(false)
  const start = useRef<HTMLButtonElement>(null)
  const art = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const war = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])
  useLiveTitle(art, canvas, war, reduced)
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 bg-night px-4 pb-10 pt-14 text-board">
      <div className="-mb-3 w-full max-w-5xl">
        <Link to="/pokehog" className="inline-flex items-center gap-1 rounded-lg py-1 pr-2 text-sm text-board/70 outline-none ring-board/60 hover:text-board focus-visible:ring-2">
          <ChevronLeft className="size-4" aria-hidden />
          Hoggeymon
        </Link>
      </div>
      <div className="relative w-full max-w-5xl overflow-hidden rounded-2xl border border-board/15 shadow-2xl">
        <div ref={art} className="relative origin-center will-change-transform">
          <img
            src={title}
            alt="Hogfather's Debt: a bloodied Sir Loin holds the legendary blade in front of a burning barn under a red moon."
            width={ART_W}
            height={ART_H}
            className="block h-auto w-full"
          />
          <canvas ref={canvas} className="pointer-events-none absolute inset-0 size-full" aria-hidden />
        </div>
        <button
          ref={start}
          type="button"
          onClick={() => setOpen(true)}
          className="absolute bottom-[7%] left-1/2 -translate-x-1/2 rounded-lg bg-night/70 px-5 py-2 font-display text-xl font-bold uppercase tracking-[0.25em] text-board outline-none ring-board/60 hover:bg-night/90 focus-visible:ring-2 motion-safe:animate-pulse sm:text-2xl"
        >
          Press start
        </button>
      </div>
      {/* Sir Loin's line, made to be read (Ray): the war in his red, glowing with the moon (sprinter red, as the art's own) */}
      <figure className="flex max-w-3xl flex-col items-center gap-3 text-center">
        <blockquote className="font-display text-3xl font-bold leading-tight sm:text-5xl">
          <span
            className={`block text-board/85 transition-all duration-1000 motion-reduce:transition-none ${shown ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'}`}
          >
            I would have lived in peace.
          </span>
          <span
            ref={war}
            style={{
              textShadow: '0 0 calc(var(--war, 0.5) * 28px) var(--color-sprinter)',
            }}
            className={`block text-board transition-all delay-700 duration-1000 motion-reduce:transition-none ${shown ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'}`}
          >
            But my enemies brought me war.
          </span>
        </blockquote>
        <figcaption className="eyebrow text-board/60">Sir Loin</figcaption>
      </figure>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="The Hogfather campaign"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          start.current?.focus()
        }}
      >
        <div className="flex flex-col items-center gap-5 py-4 text-center">
          <div className="eyebrow text-accent">Hogfather's Debt</div>
          <div className="font-display text-4xl font-bold uppercase sm:text-5xl">Coming soon</div>
          <p className="max-w-sm text-sm text-ink-dim">
            Sir Loin's story is being built now, ridden on your bike chapter by chapter. It lands here when it's ready.
          </p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg bg-accent px-5 py-2 font-semibold text-on-accent"
          >
            Back to the title
          </button>
        </div>
      </Dialog>
    </div>
  )
}

/** Runs the live picture: one frame loop at up to 30 a second, nothing drawn under Reduce Motion or with the window hidden. */
function useLiveTitle(
  art: RefObject<HTMLDivElement | null>,
  canvas: RefObject<HTMLCanvasElement | null>,
  war: RefObject<HTMLSpanElement | null>,
  reduced: boolean,
): void {
  useEffect(() => {
    const c = canvas.current
    const pic = art.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || reduced) {
      ctx?.clearRect(0, 0, c?.width ?? 0, c?.height ?? 0)
      return
    }
    const motion = titleMotion()
    let raf = 0
    let last = performance.now()
    let start = last
    const tick = (now: number): void => {
      raf = nextDecorationFrame(tick)
      const dt = now - last
      if (dt < 1000 / 31) return
      last = now
      if (dt > 500) start += dt // back from a hidden window: carry on where it was
      const box = c.getBoundingClientRect()
      const px = Math.max(1, Math.round(box.width * devicePixelRatio))
      if (c.width !== px) {
        c.width = px
        c.height = Math.round((px * ART_H) / ART_W)
      }
      ctx.setTransform(c.width / ART_W, 0, 0, c.height / ART_H, 0, 0)
      const drift = motion.frame(ctx, now - start, Math.min(dt, 100))
      if (pic)
        pic.style.transform = `translate(${(drift.x / ART_W) * 100}%, ${(drift.y / ART_H) * 100}%) scale(${drift.scale})`
      war.current?.style.setProperty('--war', String(0.45 + 0.35 * Math.sin((now - start) / 1400)))
    }
    raf = nextDecorationFrame(tick)
    return () => {
      dropFrame(raf)
      if (pic) pic.style.transform = ''
    }
  }, [art, canvas, war, reduced])
}
