// The wire: the latest from the crew running across the top of its page, on
// every tab. The countdown to the race, the lines that moved this week, who
// leads the week's hours, where the money is, the app's lines (joins, bets,
// results) and the newest posts, newest first, on a loop. Still under Reduce
// Motion (it scrolls by hand then). A rider who doesn't want it hides it here
// (settings.community.wire, for all their devices); Settings → Community
// brings it back.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { CrewPost } from '@cloud/crew-race'
import { daysOut, lineNews } from '@core/crew-race/card'
import { dateKey } from '@core/workout/schedule'
import { formatSplit } from '@core/crew-race/book'
import { hoursByWeek } from '@core/crew-race/road'
import { community } from '../../../community/client'
import { patchSettings, useSettings } from '../../../stores/settings'
import { useNow } from '../../../ui/useNow'
import { BOOK_LINES, money, postLine, signedShort } from './format'
import { bookShown, onScreen, type CrewRaceState } from './use-crew-race'

const DAY = 86_400_000
/** How much of a post the wire quotes. */
const QUOTE = 70
/** A line move counts as news for this long after it was set. */
const MOVE_NEWS = 7 * DAY

/** The wire's lines, newest news first. */
function wireLines(state: CrewRaceState | null | undefined, posts: readonly CrewPost[], me: string | null, name: (id: string) => string, now: number): string[] {
  const out: string[] = []
  const race = state?.race
  if (race && now < race.startsAt) {
    // counted as the banner counts it, by the day
    const days = daysOut(dateKey(now), race.raceOn)
    out.push(days <= 0 ? `${race.name} is today.` : days === 1 ? `${race.name} is tomorrow.` : `${race.name} in ${days} days.`)
  }
  for (const e of state?.entries ?? []) {
    const news = lineNews(e.card, now, MOVE_NEWS)
    if (!news) continue
    // a retune corrects the model, not the rider: said as such, without a move that never happened
    if (news.retuned && news.toRaces) out.push(`${e.userId === me ? 'Your line was retuned to your' : `${e.name}’s line was retuned to their`} past races: now ${formatSplit(news.centerS, true)}.`)
    else if (news.retuned) out.push(`${e.userId === me ? 'Your' : `${e.name}’s`} line was recalculated: now ${formatSplit(news.centerS, true)}.`)
    else out.push(`${e.userId === me ? 'Your' : `${e.name}’s`} line moved ${signedShort(news.move)} to ${formatSplit(news.centerS, true)}.`)
  }
  if (state?.hours.length) {
    const { weeks, hours } = hoursByWeek(state.hours, state.entries.map((e) => e.userId))
    const last = weeks.length - 1
    const top = [...hours.entries()].sort((a, b) => b[1][last]! - a[1][last]!)[0]
    if (top && top[1][last]! > 0) out.push(`${top[0] === me ? 'You lead' : `${name(top[0])} leads`} the week with ${top[1][last]!.toFixed(1)} hours.`)
  }
  if (bookShown() && state?.bets.length) {
    const on = new Map<string, number>()
    // dollars only: Hogbucks are another unit, and not money
    for (const b of state.bets) if (b.currency !== 'hog') for (const l of b.legs) on.set(l.rider, (on.get(l.rider) ?? 0) + b.stake)
    const most = [...on.entries()].sort((a, b) => b[1] - a[1])[0]
    if (most) out.push(`Most money: ${money(most[1])} on ${most[0] === me ? 'you' : name(most[0])}.`)
  }
  for (const p of posts) {
    if (BOOK_LINES.has(p.kind) && !bookShown()) continue
    if (p.kind !== 'post') {
      const t = postLine(p, me, name)
      if (t) out.push(t)
      continue
    }
    const who = p.author === me ? 'You' : p.name
    if (p.body) out.push(`${who}: “${p.body.length > QUOTE ? `${p.body.slice(0, QUOTE - 1).trimEnd()}…` : p.body}”`)
    else if (p.picture) out.push(`${who} posted a ride picture.`)
    else if (p.sticker) out.push(`${who} sent a sticker.`)
  }
  return out.slice(0, 16)
}

export function CrewWire({ crewId, me, people, race }: { crewId: string; me: string | null; people: ReadonlyMap<string, string>; race: CrewRaceState | null | undefined }) {
  const on = useSettings((s) => s.community.wire)
  const now = useNow(60_000)
  const [posts, setPosts] = useState<CrewPost[]>([])
  // whether anyone can see it: the Mac never says the page is hidden, so this is asked now and then
  const [awake, setAwake] = useState(true)
  useEffect(() => {
    const look = () => setAwake(onScreen())
    const t = setInterval(look, 5_000)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
  useEffect(() => {
    if (!on) return
    let live = true
    const once = () =>
      community
        .crewPosts(crewId, null, 12)
        .then((p) => live && setPosts(p))
        .catch(() => undefined)
    void once()
    const t = setInterval(() => onScreen() && void once(), 60_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [crewId, on])
  if (!on) return null
  const name = (id: string) => (id === me ? 'you' : (people.get(id) ?? 'Rider'))
  const lines = wireLines(race, posts, me, name, now)
  if (lines.length === 0) return null
  const run = lines.join('   ·   ')
  return (
    <div className="flex items-center overflow-hidden rounded-xl border border-line-strong bg-night text-board" data-testid="crew-wire">
      <span className="eyebrow shrink-0 border-r border-board/20 px-3 py-2 text-board/70">The wire</span>
      <div className="min-w-0 flex-1 overflow-hidden">
        {/* the speed follows the length, so a long wire doesn't race past */}
        <div
          className="flex w-max gap-12 whitespace-nowrap py-2 pl-4 text-sm motion-safe:animate-[crew-wire_45s_linear_infinite] motion-safe:hover:[animation-play-state:paused] motion-reduce:w-auto motion-reduce:overflow-x-auto"
          style={{ animationDuration: `${Math.max(30, Math.round(run.length / 7))}s`, animationPlayState: awake ? undefined : 'paused' }}
        >
          <span>{run}</span>
          <span className="motion-reduce:hidden" aria-hidden>
            {run}
          </span>
        </div>
      </div>
      <button
        type="button"
        className="shrink-0 border-l border-board/20 px-2.5 py-2 text-board/70 hover:text-board"
        onClick={() => void patchSettings({ community: { wire: false } })}
        aria-label="Hide the wire"
        title="Hide the wire (Settings → Community brings it back)"
        data-testid="crew-wire-hide"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
