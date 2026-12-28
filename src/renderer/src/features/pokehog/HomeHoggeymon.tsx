import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { GAME_HERE } from '@game/core'
import { isNative } from '../../platform/native'
import battle from './battle.jpg'

/**
 * Hoggeymon on Home (Ray, December 2026): a look at a fight and the way to its front door, saying it's coming soon
 * until the games ship. Not in the iPhone app, as the sidebar's Play card isn't.
 */
export function HomeHoggeymon() {
  if (isNative()) return null
  return (
    <Link
      to="/pokehog"
      className="group mt-4 grid overflow-hidden rounded-2xl border border-line bg-night text-board outline-none ring-accent focus-visible:ring-2 sm:grid-cols-[1fr_minmax(0,20rem)] lg:grid-cols-[1fr_minmax(0,26rem)]"
      data-testid="home-hoggeymon"
    >
      <span className="flex flex-col justify-center px-5 py-4 sm:px-6">
        <span className="eyebrow text-board/70">{GAME_HERE ? 'Play' : 'Coming soon'}</span>
        <span className="mt-1 font-display text-3xl font-bold uppercase tracking-[0.12em]">Hoggeymon</span>
        <span className="mt-1 max-w-md text-sm text-board/80">Find your team, then battle your friends' teams. Your legs are the power.</span>
        <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold">
          Take a look <ArrowRight className="size-4" aria-hidden />
        </span>
      </span>
      <span className="order-first block aspect-video overflow-hidden sm:order-none">
        <img
          src={battle}
          alt=""
          className="block size-full object-cover opacity-90 transition-[opacity,transform] duration-500 group-hover:scale-[1.03] group-hover:opacity-100 motion-reduce:transition-none"
        />
      </span>
    </Link>
  )
}
