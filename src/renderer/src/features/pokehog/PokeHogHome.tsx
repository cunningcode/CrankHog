import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Dialog } from '../../ui/Dialog'
import title from './title.jpg'
import battle from './battle.jpg'

/** Each choice's picture, whole (both are 16:9), brightening on hover. */
const PICTURE = 'block size-full object-cover opacity-90 transition-[opacity,transform] duration-500 group-hover:scale-[1.03] group-hover:opacity-100 motion-reduce:transition-none'

/**
 * Hoggeymon's front door, where the sidebar's Play card leads (Ray, December 2026): the rider picks the campaign (Sir
 * Loin's story, `/pokehog/campaign`, its title screen) or multiplayer, Hoggeymon battles against other riders, which
 * isn't built yet and says so (its picture is the game's own fight screen on the `pet-battles` branch).
 */
export function PokeHogHome() {
  const [soon, setSoon] = useState(false)
  const battles = useRef<HTMLButtonElement>(null)
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-8 bg-night px-4 pb-10 pt-14 text-board">
      <h1 className="font-display text-4xl font-bold uppercase tracking-[0.2em] sm:text-5xl">Hoggeymon</h1>
      <div className="grid w-full max-w-5xl gap-5 md:grid-cols-2">
        <Link
          to="/pokehog/campaign"
          className="group flex flex-col overflow-hidden rounded-2xl border border-board/15 bg-board/5 shadow-2xl outline-none ring-board/60 hover:bg-board/10 focus-visible:ring-2"
        >
          <span className="block aspect-video overflow-hidden">
            <img src={title} alt="" aria-hidden className={PICTURE} />
          </span>
          <div className="px-6 pb-6 pt-4">
            <div className="eyebrow text-board/70">Story</div>
            <div className="font-display text-3xl font-bold uppercase">Campaign</div>
            <p className="mt-1 text-sm text-board/80">Hogfather's Debt: Sir Loin's story, ridden on your bike chapter by chapter.</p>
          </div>
        </Link>
        <button
          ref={battles}
          type="button"
          onClick={() => setSoon(true)}
          className="group flex flex-col overflow-hidden rounded-2xl border border-board/15 bg-board/5 text-left shadow-2xl outline-none ring-board/60 hover:bg-board/10 focus-visible:ring-2"
        >
          {/* a fight in the Pen, from the game's own fight screen */}
          <span className="block aspect-video overflow-hidden">
            <img src={battle} alt="" aria-hidden className={PICTURE} />
          </span>
          <div className="px-6 pb-6 pt-4">
            {/* beside the words, not on the picture, where it hid a name card */}
            <div className="flex items-center justify-between gap-3">
              <div className="eyebrow text-board/70">Against other riders</div>
              <span className="eyebrow shrink-0 rounded-full bg-board/15 px-2.5 py-0.5 text-board">Coming soon</span>
            </div>
            <div className="font-display text-3xl font-bold uppercase">Multiplayer</div>
            <p className="mt-1 text-sm text-board/80">Hoggeymon battles: yours against your friends', powered by your legs.</p>
          </div>
        </button>
      </div>
      <Dialog
        open={soon}
        onOpenChange={setSoon}
        title="Hoggeymon battles"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          battles.current?.focus()
        }}
      >
        <div className="flex flex-col items-center gap-5 py-4 text-center">
          <div className="eyebrow text-accent">Multiplayer</div>
          <div className="font-display text-4xl font-bold uppercase sm:text-5xl">Coming soon</div>
          <p className="max-w-sm text-sm text-ink-dim">Battles against other riders are being built now. They land here when they're ready.</p>
          <button type="button" onClick={() => setSoon(false)} className="rounded-lg bg-accent px-5 py-2 font-semibold text-on-accent">
            Back
          </button>
        </div>
      </Dialog>
    </div>
  )
}
