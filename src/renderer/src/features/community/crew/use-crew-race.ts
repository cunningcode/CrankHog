// The crew's race as the crew page shows it: the race, who's in it with their
// cards, the book's bets and who has settled up, everyone's weekly hours, the
// crew's lines on the race week and packing lists, and from the start the
// field the book grades against (the same for everyone). Loaded together,
// refreshed after anything the rider does and every minute while the window
// is on screen; the hours once a visit (they change by the week).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CrewRace, RaceEntry, RaceField, Square } from '@cloud/crew-race'
import type { CrewLine } from '@core/crew-race/lists'
import type { WeekHours } from '@core/crew-race/road'
import type { Bet } from '@core/crew-race/types'
import { community } from '../../../community/client'
import { resultsFinalUtcAt } from '@core/crew-race/card'
import { bookShown } from '../../../community/crew-race'
import { windowShown } from '../../../stores/window-shown'

export interface CrewRaceState {
  race: CrewRace | null
  entries: RaceEntry[]
  bets: Bet[]
  squares: Square[]
  /** Everyone's hours each week up to the race (Road to race day). */
  hours: WeekHours[]
  /** The crew's lines on the race week and packing lists, and asks waiting. */
  list: CrewLine[]
  /** Whether anyone has taken a bet on the race (known where the book is left out too: it keeps the race up a month). */
  betsTaken: boolean
  /** The book as the database prices it: before the start, everyone in it now; from the start, the field it grades against. Null without the book, or when it didn't load. */
  field: RaceField | null
  /** The book takes Hogbucks bets (its bookie said so). */
  hogBook: boolean
}

export { bookShown }

/** Whether the page is worth refreshing: the window is in front of the rider (the Mac never reports it hidden). */
export const onScreen = (): boolean => windowShown() && !(typeof document !== 'undefined' && document.hidden)

/** When this page last asked the database to pay a race's Hogbucks bets, by race. */
const askedToSettle = new Map<string, number>()
const SETTLE_EVERY_MS = 10 * 60_000

/** The race and everything on its tab, from the cloud; the hours are kept from `hadHours` when they're for the same race. */
async function fetchRace(crewId: string, hadHours: { raceId: string; hours: WeekHours[] } | null): Promise<CrewRaceState> {
  const race = await community.crewRace(crewId)
  if (!race) return { race: null, entries: [], bets: [], betsTaken: false, squares: [], hours: [], list: [], field: null, hogBook: false }
  const [entries, bets0, squares, hours, list, field, hogBook] = await Promise.all([
    community.raceEntries(race.id),
    // where the book is left out, the race itself says whether any bet was taken (betsTaken)
    bookShown() ? community.raceBets(race.id).catch(() => []) : Promise.resolve([]),
    bookShown() ? community.raceSquares(race.id).catch(() => []) : Promise.resolve([]),
    hadHours?.raceId === race.id ? Promise.resolve(hadHours.hours) : community.raceHours(race.id).catch(() => []),
    community.raceList(race.id).catch(() => []),
    // the book's lines as the database prices them before the start, and the field from it
    bookShown() ? community.raceField(race.id).catch(() => null) : Promise.resolve(null),
    bookShown() ? community.bookHogbucks(race.id).catch(() => false) : Promise.resolve(false),
  ])
  // Hogbucks bets the database can pay (once results are final, a week after race day): it grades them itself, and
  // anyone in the crew may ask, so this page asks at most every ten minutes, never on every poll
  let bets = bets0
  if (bookShown() && Date.now() >= resultsFinalUtcAt(race.raceOn) && bets.some((b) => b.currency === 'hog' && !b.hogOutcome) && (askedToSettle.get(race.id) ?? 0) < Date.now() - SETTLE_EVERY_MS) {
    askedToSettle.set(race.id, Date.now())
    const paid = await community.settleRaceBets(race.id).catch(() => 0)
    if (paid > 0) bets = await community.raceBets(race.id).catch(() => bets0)
  }
  return { race, entries, bets, betsTaken: race.betsTaken || bets.some((b) => b.counter !== null), squares, hours, list, field, hogBook }
}

/** The crew's race; `active` false (not this rider's crew) fetches nothing. */
export function useCrewRace(crewId: string, active = true) {
  const [state, setState] = useState<CrewRaceState | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  // the hours fetched this visit, for the race they're for
  const hours = useRef<{ raceId: string; hours: WeekHours[] } | null>(null)
  const keep = (s: CrewRaceState) => {
    if (s.race) hours.current = { raceId: s.race.id, hours: s.hours }
    return s
  }

  const load = useCallback(
    () =>
      fetchRace(crewId, hours.current).then(
        (s) => {
          setState(keep(s))
          setError(null)
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [crewId],
  )

  useEffect(() => {
    if (!active) return
    let live = true
    hours.current = null
    const once = () =>
      fetchRace(crewId, hours.current).then(
        (s) => {
          if (!live) return
          setState(keep(s))
          setError(null)
        },
        (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
      )
    void once()
    const t = setInterval(() => {
      if (onScreen()) void once()
    }, 60_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [crewId, active])

  return { state, error, reload: load }
}
