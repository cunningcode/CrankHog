// Hog of the week in each of the rider's crews, on Community → Boards: who wears
// the crown, as the bets PR settles it and reads it (hogbucks_crew, through
// hogbucksCloud.crew); never worked out here. Names and the crown only, as the
// crew page shows it: crew-mates who aren't friends never see each other's
// zone minutes.
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import type { CrewHogbucks } from '@core/hogbucks/crew-pot'
import { community } from '../../community/client'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { hogbucksCloud } from '../../hogbucks/client'
import { useHogbucks } from '../../hogbucks/store'
import { PixelCrown } from './PixelCrown'

export function HogsOfTheWeek() {
  const signedIn = useHogbucks((s) => s.me !== null)
  const state = useCommunity((s) => s)
  const crews = state.crews.filter((c) => c.myStatus === 'member')
  const names = namesOf(state)
  const me = state.profile?.userId ?? null
  const [mates, setMates] = useState<ReadonlyMap<string, string>>(new Map())
  const [got, setGot] = useState<Record<string, CrewHogbucks | null>>({})
  const ids = crews.map((c) => c.id).join(',')

  useEffect(() => {
    if (!signedIn || !ids) return
    let live = true
    for (const id of ids.split(',')) {
      hogbucksCloud.crew(id).then(
        (d) => live && setGot((g) => ({ ...g, [id]: d })),
        () => live && setGot((g) => ({ ...g, [id]: null })),
      )
    }
    community.crewmates().then(
      (m) => live && setMates(new Map(m.map((x) => [x.userId, x.name]))),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [signedIn, ids])

  if (!signedIn || crews.length === 0) return null
  const name = (id: string) => (id === me ? 'You' : (names.get(id)?.name ?? mates.get(id) ?? 'A crew-mate'))
  return (
    <section className="mt-8" data-testid="hogs-of-the-week">
      <h2 className="font-display text-xl font-bold">Hog of the week</h2>
      <p className="mb-3 text-sm text-ink-dim">The most zone minutes in each of your crews last week, among those who show their meter. The crown sits on their helmet on the crew’s banner.</p>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
        {crews.map((c) => {
          const hw = c.id in got ? (got[c.id]?.hogWeek ?? null) : undefined
          const winners = hw?.winners ?? []
          return (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <PixelCrown className={winners.length > 0 ? 'h-4 shrink-0' : 'h-4 shrink-0 opacity-40'} />
              <Link to="/community/crew/$crewId" params={{ crewId: c.id }} className="min-w-0 flex-1 truncate text-sm font-semibold hover:text-accent">
                {c.name}
              </Link>
              <span className="min-w-0 truncate text-right text-sm text-ink-dim">
                {hw === undefined ? '…' : winners.length > 0 ? <b className="font-display text-base text-ink">{winners.map(name).join(' and ')}</b> : hw ? 'Nobody took it last week' : 'The first comes the Wednesday after a week'}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
