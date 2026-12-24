import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import type { BoarCounts, HogbucksCard } from '@cloud/hogbucks'
import { BOARD_BADGES } from '@core/hogbucks/board-art'
import { hogbucks, nextRank } from '@core/hogbucks/ranks'
import { hogbucksCloud } from '../../hogbucks/client'
import { hogbucksSocial } from '../../hogbucks/social'
import { useHogbucks } from '../../hogbucks/store'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Odometer, PixelArt, RankLine } from './HogCoin'
import { daresShown } from '../../hogbucks/dares-shown'
import { TuskTrophies } from './TuskTrophies'

const startDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
/** A friend's start, as the month (YYYY-MM): the day would say when their account was made. */
const startMonth = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })

/**
 * The lifetime Hogbucks meter on a profile: what the rider has earned from minutes trained (never what they spent), their
 * rank, this year's, and since when. Your own from the piggy bank (since the day); a friend's through hogbucks_card,
 * never their balance, only while they share it (rides, the card, heart rate) and since the month. Nothing otherwise.
 * Beside them, the boars they've escaped, once the database counts boars (hogbucks_social_card, the same switches), and
 * under them the tusk trophies with the boars that caught them too (hogbucks_boar_counts, the same switches).
 */
export function HogbucksMeter({ userId, mine, name }: { userId: string; mine: boolean; name: string }) {
  const me = useHogbucks((s) => s.me)
  const [theirs, setTheirs] = useState<HogbucksCard | null>(null)
  const [boars, setBoars] = useState<{ userId: string; n: number | null } | null>(null)
  useEffect(() => {
    let live = true
    hogbucksSocial
      .card(userId)
      .then((c) => live && setBoars({ userId, n: c?.boars ?? null }))
      .catch(() => live && setBoars(null))
    return () => {
      live = false
    }
  }, [userId])
  const boarsEscaped = daresShown() && boars?.userId === userId ? boars.n : null
  // the tusk wall: escaped and caught, and the titles they earn, from the database's own counts
  const [tusks, setTusks] = useState<{ userId: string; c: BoarCounts | null } | null>(null)
  useEffect(() => {
    let live = true
    // (an older build's database has no counts: the tusks simply don't show)
    Promise.resolve()
      .then(() => hogbucksCloud.boarCounts(userId))
      .then((c) => live && setTusks({ userId, c }))
      .catch(() => live && setTusks(null))
    return () => {
      live = false
    }
  }, [userId])
  const trophies = daresShown() && tusks?.userId === userId ? tusks.c : null
  useEffect(() => {
    if (mine) return
    let live = true
    hogbucksCloud
      .card(userId)
      .then((c) => live && setTheirs(c))
      .catch(() => live && setTheirs(null))
    return () => {
      live = false
    }
  }, [userId, mine])
  const card: { since: string; earned: number; earnedYear: number } | null = mine
    ? me
      ? { since: startDay(me.startedAt), earned: me.earned, earnedYear: me.earnedYear }
      : null
    : theirs
      ? { since: startMonth(theirs.startedMonth), earned: theirs.earned, earnedYear: theirs.earnedYear }
      : null
  if (!card) return null
  const next = nextRank(card.earned)
  return (
    <Card data-testid="hogbucks-meter">
      <CardHeader
        title="Hogbucks earned"
        subtitle={`Earning since ${card.since}`}
        actions={
          mine ? (
            <Link to="/you" search={{ tab: 'hogbucks' }} className="text-sm font-semibold text-accent hover:underline">
              Piggy bank
            </Link>
          ) : undefined
        }
      />
      <CardBody>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Odometer n={card.earned} />
          <RankLine earned={card.earned} />
          <div className="text-sm text-ink-dim">
            <b className="font-display text-ink">{hogbucks(card.earnedYear)}</b> this year
          </div>
          {boarsEscaped !== null && !trophies && (
            <div className="inline-flex items-center gap-1.5 text-sm text-ink-dim" data-testid="meter-boars">
              <PixelArt px={BOARD_BADGES.boars} size={20} />
              <b className="font-display text-ink">{boarsEscaped.toLocaleString('en-US')}</b> {boarsEscaped === 1 ? 'boar' : 'boars'} escaped
            </div>
          )}
        </div>
        {trophies && <TuskTrophies counts={trophies} mine={mine} name={name} />}
        {next && (
          <div className="mt-3">
            <div className="h-1.5 overflow-hidden rounded-full bg-panel-3">
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(next.share * 100)}%` }} />
            </div>
            <div className="mt-1 text-xs text-ink-faint">
              {hogbucks(next.toGo)} to {next.rank.name}
              {mine ? '' : ` for ${name}`}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
