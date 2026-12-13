// The coach's talk on Home (what they say, and when) and the body they're
// drawn in, for HomeHero to hand to the bubble and the velodrome.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCustomCoach } from '../../coach/custom'
import { useCoachDress } from '../../hogbucks/coach'
import { toonFor } from '../../coach/toon/heads'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { coachBody, CoachTalk, freshLine, type CoachBody } from './infield-coach'

/** The first line once they've had a moment on the infield, then a new one every so often. */
const FIRST_MS = 800
const EVERY_MS = 20_000
const EVERY_SPREAD_MS = 10_000
const every = () => EVERY_MS + Math.random() * EVERY_SPREAD_MS

/**
 * The coach's talk for the page: a line on arrival, a new one every 20 to 30 seconds, never the one just said, each
 * from `next`. `again` (a click on the coach) says one now, and the next comes a full while after it. A new coach
 * picked while the page is open says a line of their own at once. Under Reduce Motion the first line stays up; a click
 * still brings another.
 */
export function useCoachTalk(personaId: string, next: (() => string | null) | null): { talk: CoachTalk; again: () => void } | null {
  const reduced = useReducedMotion()
  const nextRef = useRef(next)
  useEffect(() => {
    nextRef.current = next
  }, [next])
  const on = next !== null
  const [talk] = useState(() => new CoachTalk(seedOf(personaId), performance.now()))
  const ask = useRef<() => void>(() => undefined)

  useEffect(() => {
    if (!on) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const say = () => {
      const n = nextRef.current
      if (n) talk.say(freshLine(n, talk.text), performance.now())
    }
    const later = (ms: number) => {
      clearTimeout(timer)
      if (!reduced)
        timer = setTimeout(() => {
          say()
          later(every())
        }, ms)
    }
    ask.current = () => {
      say()
      later(every())
    }
    if (!talk.text) {
      if (reduced) say()
      else later(FIRST_MS)
    } else later(every())
    return () => {
      clearTimeout(timer)
      ask.current = () => undefined
    }
  }, [talk, on, reduced])

  // a coach picked in Settings (or synced from another device) while Home is open says something of their own
  const shownFor = useRef(personaId)
  useEffect(() => {
    if (shownFor.current === personaId) return
    shownFor.current = personaId
    if (talk.text) ask.current()
  }, [personaId, talk])

  const again = useCallback(() => ask.current(), [])
  return useMemo(() => (on ? { talk, again } : null), [on, talk, again])
}

function seedOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * Which body a coach gets: their custom photo, their caricature, their pixel figure, or their initials; in the outfit
 * and on the ride the rider put them in from the shop.
 */
export function useCoachBody(personaId: string, name: string): CoachBody {
  const photo = useCustomCoach(personaId)?.photo ?? null
  const { outfit, ride } = useCoachDress()
  return useMemo(() => coachBody(personaId, { photo, toon: toonFor(personaId), name, outfit, ride }), [personaId, photo, name, outfit, ride])
}
