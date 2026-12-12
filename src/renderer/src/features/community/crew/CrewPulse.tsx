// Home for a crew with no race: how the week's going (the three with the most
// distance, from the crew board's totals: crew-mates who aren't friends see
// totals and nothing else) and the latest from the smack board.
import { useEffect, useState } from 'react'
import type { Crew, CrewMember } from '@cloud/community'
import type { CrewPost } from '@cloud/crew-race'
import type { AvatarCard } from '@core/avatar/card'
import { periodWindow, timeAgo } from '@core/community/boards'
import { community } from '../../../community/client'
import { useSettings } from '../../../stores/settings'
import { Card, CardBody, CardHeader } from '../../../ui/Card'
import { useNow } from '../../../ui/useNow'
import { formatMetric } from '../metric'
import { RiderFace } from '../shared'
import { Button } from '../../../ui/Button'
import { bookShown } from '../../../community/crew-race'
import { BOOK_LINES, postLine } from './format'
import { LiveFigure } from './LiveFigure'
import { Sticker } from './Sticker'

export function CrewPulse({ crew, me, avatars, onTab }: { crew: Crew; me: string | null; avatars: ReadonlyMap<string, AvatarCard | null>; onTab: (tab: 'smack' | 'board') => void }) {
  const units = useSettings((s) => s.units)
  const now = useNow(60_000)
  const [week, setWeek] = useState<CrewMember[] | null>(null)
  const [posts, setPosts] = useState<CrewPost[] | null>(null)
  const from = periodWindow('week', now).from
  useEffect(() => {
    let live = true
    const w = periodWindow('week', Date.now())
    community
      .crewBoard(crew.id, w.from, w.to)
      .then((b) => live && setWeek(b.filter((m) => m.status === 'member')))
      .catch(() => live && setWeek([]))
    community
      .crewPosts(crew.id, null, 40)
      .then((p) => {
        if (!live) return
        // the latest posts; with none, the latest of the app's lines (joins, bets, results), so a busy board isn't "quiet"
        const said = p.filter((x) => x.kind === 'post')
        setPosts((said.length ? said : p.filter((x) => postLine(x, me, (id) => (id === me ? 'you' : 'a crew-mate')) !== null && (bookShown() || !BOOK_LINES.has(x.kind)))).slice(0, 3))
      })
      .catch(() => live && setPosts([]))
    return () => {
      live = false
    }
  }, [crew.id, from, me])
  const top = [...(week ?? [])].sort((a, b) => b.distanceM - a.distanceM).slice(0, 3)
  const total = (week ?? []).reduce((s, m) => s + m.distanceM, 0)
  // second, first, third, as on a podium
  const steps = [top[1], top[0], top[2]].filter((m): m is CrewMember => !!m && m.distanceM > 0)
  return (
    <div className="grid gap-4 md:grid-cols-2" data-testid="crew-pulse">
      <Card>
        <CardHeader title="This week" subtitle={total > 0 ? `${formatMetric('distance', total, units)} between you` : 'Nobody’s ridden yet this week'} />
        <CardBody>
          {steps.length === 0 ? (
            <p className="text-sm text-ink-dim">The first ride of the week goes top of the board.</p>
          ) : (
            <div className="flex items-end justify-center gap-3">
              {steps.map((m) => {
                const place = top.indexOf(m) + 1
                return (
                  <div key={m.userId} className="flex w-24 flex-col items-center text-center">
                    <LiveFigure card={avatars.get(m.userId) ?? null} seed={m.userId} mood={0.8} emote={place === 1 ? 'cheer' : null} pet style={{ height: place === 1 ? 72 : 60 }} />
                    <div className="mt-1 max-w-full truncate text-sm font-semibold">{m.userId === me ? 'You' : m.name}</div>
                    <div className="font-display text-sm tabular-nums text-ink-dim">{formatMetric('distance', m.distanceM, units)}</div>
                    <div className={`mt-1 grid w-full place-items-center rounded-t-lg border border-b-0 border-line bg-panel-2 font-display text-xl font-bold ${place === 1 ? 'h-14' : place === 2 ? 'h-10' : 'h-7'}`}>{place}</div>
                  </div>
                )
              })}
            </div>
          )}
          <Button size="sm" variant="ghost" className="mt-3 pointer-coarse:min-h-11" onClick={() => onTab('board')}>
            The whole board
          </Button>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="On the smack board" />
        <CardBody className="space-y-3">
          {posts === null ? (
            <p className="text-sm text-ink-dim">Loading…</p>
          ) : posts.length === 0 ? (
            <p className="text-sm text-ink-dim">Quiet so far.</p>
          ) : (
            posts.map((p) => (
              <div key={p.id} className="flex items-start gap-2 text-sm">
                <RiderFace rider={{ name: p.name, photo: p.photo, userId: p.author }} size="sm" />
                <div className="min-w-0 flex-1">
                  <span className="font-semibold">{p.author === me ? 'You' : p.name}</span> <span className="text-xs text-ink-faint">{timeAgo(p.at, now)}</span>
                  {p.kind === 'post' ? p.body && <p className="line-clamp-2 text-ink-dim">{p.body}</p> : <p className="line-clamp-2 text-ink-dim">{postLine(p, me, (id) => (id === me ? 'you' : 'a crew-mate'))}</p>}
                </div>
                {p.sticker && <Sticker id={p.sticker} size={40} />}
              </div>
            ))
          )}
          <Button size="sm" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => onTab('smack')}>
            Have your say
          </Button>
        </CardBody>
      </Card>
    </div>
  )
}
