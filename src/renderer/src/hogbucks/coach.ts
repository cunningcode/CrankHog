// The coach's outfit and ride from the shop, while the app runs (core/hogbucks/coach-shop.ts): which the rider picked
// (kv `hogbucks.coach`, synced, so every device of theirs dresses the coach the same; never a settings field) and what
// applies now (picked, and owned). Only the rider's own screens draw it.
import { liveQuery } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { createStore, useStore } from 'zustand'
import { coachDress, NO_COACH_CHOICE, readCoachChoice, withCoachItem, type CoachChoice, type CoachOutfit, type CoachRide } from '@core/hogbucks/coach-shop'
import { db } from '../db/db'
import { useNow } from '../ui/useNow'
import { hogbucksStore, useHogbucks } from './store'

/** The rider's picks for the coach (CoachChoice), synced. */
export const COACH_KEY = 'hogbucks.coach'

const choiceStore = createStore<{ choice: CoachChoice }>(() => ({ choice: NO_COACH_CHOICE }))

/** The choice as kv has it. Never throws: nothing, or a database that can't be read, is the coach as they are. */
export async function readCoachPicks(): Promise<CoachChoice> {
  try {
    return readCoachChoice((await db().kv.get(COACH_KEY))?.value)
  } catch {
    return NO_COACH_CHOICE
  }
}

/** Puts an outfit or a ride on the coach (one of each at a time), or takes it off. */
export async function setCoachItem(id: string, on: boolean): Promise<void> {
  const next = withCoachItem(await readCoachPicks(), id, on)
  await db().kv.put({ key: COACH_KEY, value: next })
  choiceStore.setState({ choice: next })
}

/** The choice for a switch: as they are until read. */
export function useCoachPicks(): CoachChoice {
  return useLiveQuery(readCoachPicks, [], NO_COACH_CHOICE)
}

/** What the coach wears and rides now, for a view that re-renders when it changes (the same object while it doesn't). */
export function useCoachDress(): { outfit: CoachOutfit | null; ride: CoachRide | null } {
  const choice = useStore(choiceStore, (s) => s.choice)
  const owned = useHogbucks((s) => s.owned)
  const now = useNow(60_000)
  const { outfit, ride } = coachDress(choice, owned, now)
  return useMemo(() => ({ outfit, ride }), [outfit, ride])
}

/** What the coach wears now, outside React. */
export function coachOutfitNow(): CoachOutfit | null {
  return coachDress(choiceStore.getState().choice, hogbucksStore.getState().owned, Date.now()).outfit
}

let started = false
/** Keeps the store in step with kv (a sync from another device, a pick in the shop): once, for the life of the page. */
export function startCoachPicks(): void {
  if (started) return
  started = true
  liveQuery(readCoachPicks).subscribe({ next: (choice) => choiceStore.setState({ choice }), error: () => undefined })
}
