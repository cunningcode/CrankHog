// Finding riders by name, as on Strava (core/community/rider-search.ts,
// *_rider_search.sql): a search box on the Friends tab, each rider it finds
// with their face, where they stand with this rider, and one tap to ask them.
// Riders who don't let themselves be found come up only for those who already
// know them (friends, requests, crew-mates).
import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { Check, Search, UserPlus } from 'lucide-react'
import { askedFoundWords, foundNote, relationAfter, SEARCH_MAX, SEARCH_WAIT_MS, searchQuery } from '@core/community/rider-search'
import type { FoundRider } from '@cloud/community'
import { community } from '../../community/client'
import { refreshCommunity } from '../../community/runtime'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'
import { SafetyMenu } from './safety'
import { RiderFace } from './shared'

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** One search's answer: the riders it found, or why it failed. */
interface Answer {
  query: string
  riders: FoundRider[] | null
  error: string | null
}

function FoundRow({ r, busy, onAsk, onGone }: { r: FoundRider; busy: boolean; onAsk: () => void; onGone: () => void }) {
  const friend = r.relation === 'friend'
  const incoming = r.relation === 'incoming'
  const note = foundNote(r)
  const who = (
    <>
      {/* a friend's face carries their dot; nobody else's stamps are known */}
      <RiderFace rider={r} presence={friend} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{r.name}</div>
        {note && <div className={incoming ? 'truncate text-xs text-accent' : 'truncate text-xs text-ink-dim'}>{note}</div>}
      </div>
    </>
  )
  return (
    <li className="flex items-center gap-3 py-2" data-testid="found-rider">
      {friend ? (
        <Link to="/community/rider/$userId" params={{ userId: r.userId }} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg hover:text-accent">
          {who}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">{who}</div>
      )}
      <div className="flex shrink-0 items-center gap-1">
        {(r.relation === 'none' || incoming) && (
          <Button size="sm" variant={incoming ? 'primary' : 'ghost'} disabled={busy} onClick={onAsk} aria-label={incoming ? `Accept ${r.name}` : `Add ${r.name} as a friend`} data-testid="ask-found-rider">
            {incoming ? <Check className="size-3.5" /> : <UserPlus className="size-3.5" />}
            {/* on a phone the icon alone, so the name has room */}
            {incoming ? 'Accept' : <span className="max-sm:sr-only">Add friend</span>}
          </Button>
        )}
        {!friend && <SafetyMenu rider={{ userId: r.userId, name: r.name }} onBlocked={onGone} onReported={(kind) => kind === 'rider' && onGone()} />}
      </div>
    </li>
  )
}

/** The search box and what it finds. */
export function RiderSearch() {
  const navigate = useNavigate()
  const findable = useSettings((s) => s.community.findable)
  const [typed, setTyped] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const query = searchQuery(typed)

  useEffect(() => {
    if (!query) return
    let live = true
    const t = setTimeout(() => {
      community
        .searchRiders(query)
        .then((riders) => live && setAnswer({ query, riders, error: null }))
        .catch((e: unknown) => live && setAnswer({ query, riders: null, error: message(e) }))
    }, SEARCH_WAIT_MS)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query])

  // the last answer stays up while the next search runs, so the list doesn't blink with each letter
  const answered = !!query && answer?.query === query
  const riders = query ? (answer?.riders ?? null) : null
  const error = answered ? answer.error : null

  const change = (userId: string, fn: (r: FoundRider) => FoundRider | null) =>
    setAnswer((a) => (a?.riders ? { ...a, riders: a.riders.flatMap((r) => (r.userId === userId ? (fn(r) ?? []) : [r])) } : a))

  const ask = async (r: FoundRider) => {
    setAsking(r.userId)
    try {
      const result = await community.askRider(r.userId)
      setSaid(askedFoundWords(r.name, result))
      change(r.userId, (x) => ({ ...x, relation: relationAfter(x.relation, result) }))
      await refreshCommunity()
    } catch (e) {
      setSaid(message(e))
    } finally {
      setAsking(null)
    }
  }

  return (
    <div data-testid="rider-search">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden />
        <Input
          type="search"
          value={typed}
          maxLength={SEARCH_MAX + 20}
          onChange={(e) => {
            setTyped(e.target.value)
            setSaid(null)
          }}
          placeholder="Search riders by name"
          aria-label="Search riders by name"
          autoComplete="off"
          spellCheck={false}
          className="pl-9"
          data-testid="rider-search-input"
        />
      </div>
      {error ? (
        <div className="pt-2 text-sm text-bad" role="alert">
          {error}
        </div>
      ) : answered && riders?.length === 0 ? (
        <div className="pt-2 text-sm text-ink-dim" data-testid="rider-search-none">
          Nobody by that name. Some riders don’t let others find them by name: ask them for their email or friend code instead.
        </div>
      ) : riders && riders.length > 0 ? (
        <ul className="divide-y divide-line" aria-busy={!answered} data-testid="rider-search-results">
          {riders.map((r) => (
            <FoundRow key={r.userId} r={r} busy={asking !== null} onAsk={() => void ask(r)} onGone={() => change(r.userId, () => null)} />
          ))}
        </ul>
      ) : null}
      {said && (
        <div className="pt-2 text-sm text-ink-dim" role="status">
          {said}
        </div>
      )}
      {!findable && (
        <p className="pt-2 text-xs text-ink-faint" data-testid="not-findable">
          Riders can’t find you by name.{' '}
          <button type="button" className="text-accent underline underline-offset-2" onClick={() => void navigate({ to: '/settings', search: { tab: 'community' } })}>
            Change that
          </button>{' '}
          in Settings → Community.
        </p>
      )}
    </div>
  )
}
