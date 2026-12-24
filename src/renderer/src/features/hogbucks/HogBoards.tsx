// The Hogbucks boards on Community → Boards: the lifetime meter, and just for
// fun, boars escaped, bolts grounded, most burned and most generous. The
// database works out every number (hogbucks_social_boards) for the rider and the
// friends who show their meter (sharing rides, the card's meter on, not held
// back; a block keeps them apart), never a balance. A board the database can't
// count yet (the boars, the bolts before the dares) stays away.
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { BOARD_BADGES } from '@core/hogbucks/board-art'
import { rankFor } from '@core/hogbucks/ranks'
import { boardShown, boardValue, HOG_BOARDS, hogBoard, type HogBoardId, type HogBoardPeriod, type HogBoards as Boards } from '@core/hogbucks/social'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { daresShown } from '../../hogbucks/dares-shown'
import { hogbucksSocial } from '../../hogbucks/social'
import { useHogbucks } from '../../hogbucks/store'
import { cn } from '../../ui/cn'
import { Segmented } from '../../ui/Segmented'
import { RiderFace } from '../community/shared'
import { HogCoin, PixelArt, RankBadge } from './HogCoin'

/** A board's badge: the boar, the bolt, the fire, the gift; the meter's is a gold rank coin. */
function BoardBadge({ id, size = 20 }: { id: HogBoardId; size?: number }) {
  return id === 'meter' ? <RankBadge rank="boar" size={size} /> : <PixelArt px={BOARD_BADGES[id]} size={size} />
}

export function HogBoards() {
  const signedIn = useHogbucks((s) => s.me !== null)
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const me = state.profile?.userId ?? null
  const [period, setPeriod] = useState<HogBoardPeriod>('all')
  const [pick, setPick] = useState<HogBoardId>('meter')
  const [data, setData] = useState<Boards | null>(null)
  const [failed, setFailed] = useState<{ period: HogBoardPeriod; message: string } | null>(null)

  useEffect(() => {
    if (!signedIn) return
    let live = true
    hogbucksSocial
      .boards(period)
      .then((b) => live && setData(b))
      .catch((e: unknown) => live && setFailed({ period, message: e instanceof Error ? e.message : String(e) }))
    return () => {
      live = false
    }
  }, [signedIn, period])

  if (!signedIn) return null
  const boards = data?.period === period ? data : null
  const error = failed?.period === period && !boards ? failed.message : null
  const shown = HOG_BOARDS.filter((b) => (daresShown() || (b.id !== 'boars' && b.id !== 'bolts')) && (!boards || boardShown(boards, b.id)))
  const board = shown.find((b) => b.id === pick) ?? shown[0]!
  const nameOf = (u: string) => (u === me ? 'You' : (names.get(u)?.name ?? 'A friend'))
  const rows = boards ? hogBoard(boards, board.id, nameOf) : []
  const coin = board.id === 'meter' || board.id === 'burned' || board.id === 'given'

  return (
    <section className="mt-8" data-testid="hog-boards">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">Hogbucks</h2>
          <p className="text-sm text-ink-dim">You and the friends who show their Hogbucks meter. Never anyone’s piggy bank.</p>
        </div>
        <Segmented
          ariaLabel="Hogbucks period"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'all', label: 'All time' },
            { value: 'year', label: 'This year' },
          ]}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Which Hogbucks board">
        {shown.map((b) => (
          <button
            key={b.id}
            type="button"
            role="tab"
            aria-selected={board.id === b.id}
            onClick={() => setPick(b.id)}
            className={cn('inline-flex items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-3 text-sm', board.id === b.id ? 'border-accent bg-accent/10 text-ink' : 'border-line text-ink-dim hover:text-ink')}
          >
            <BoardBadge id={b.id} size={18} />
            {b.id === 'meter' && period === 'year' ? 'Earned this year' : b.label}
          </button>
        ))}
      </div>
      <p className="mb-3 mt-2 text-xs text-ink-faint">{board.blurb}</p>
      {error ? (
        <p className="rounded-2xl border border-dashed border-line-strong bg-panel px-6 py-6 text-center text-sm text-ink-dim">Couldn’t load the Hogbucks boards: {error}</p>
      ) : !boards ? (
        <div className="py-6 text-center text-sm text-ink-dim">Loading…</div>
      ) : (
        <>
          <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel" data-testid="hog-board">
            {rows.map((r) => {
              const rider = names.get(r.userId)
              return (
                <li key={r.userId} className={cn('flex items-center gap-3 px-4 py-3', r.userId === me && 'bg-accent/5')}>
                  <span className="w-6 text-center font-display text-lg font-bold tabular-nums text-ink-dim">{r.rank || '·'}</span>
                  <RiderFace rider={{ userId: r.userId, name: rider?.name ?? 'A friend', photo: rider?.photo ?? null }} size="sm" />
                  <Link to="/community/rider/$userId" params={{ userId: r.userId }} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-accent">
                    {r.userId === me ? `${rider?.name ?? 'You'} (you)` : (rider?.name ?? 'A friend')}
                  </Link>
                  {/* the rank goes with the lifetime meter, so only on all time */}
                  {board.id === 'meter' && period === 'all' && (
                    <span className="hidden items-center gap-1 text-xs text-ink-faint sm:inline-flex">
                      <RankBadge rank={rankFor(r.value).id} size={18} />
                      {rankFor(r.value).name}
                    </span>
                  )}
                  <span className="inline-flex w-28 items-center justify-end gap-1 text-right font-display text-lg font-bold tabular-nums">
                    {coin && <HogCoin className="size-4" />}
                    {boardValue(board.id, r.value)}
                  </span>
                </li>
              )
            })}
          </ol>
          {rows.length <= 1 && <p className="mt-2 text-xs text-ink-faint">Friends show up here once they share their rides and show their Hogbucks meter on their profile.</p>}
        </>
      )}
    </section>
  )
}
