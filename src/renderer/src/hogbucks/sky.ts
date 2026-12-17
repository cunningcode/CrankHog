// Your cloud while the app runs: which ride and entrance from the shop the
// rider has on when they watch a friend (kv `hogbucks.cloud`, synced, so every
// device of theirs watches from the same one; never a settings field), and
// what they have on and own now, which the Watch page tells the room each time
// it says "here" (community/watch-view.ts). The database passes on only what
// they own (watch_here), so this is never trusted for anything but their own
// screen.
import { liveQuery } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { createStore, useStore } from 'zustand'
import { NO_SKY_CHOICE, readSkyChoice, sameSky, skyNow, withSkyItem, type SkyChoice } from '@core/hogbucks/sky'
import { db } from '../db/db'
import { isNative } from '../platform/native'
import { hogbucksStore } from './store'

/** The rider's ride and entrance, on or off (SkyChoice), synced. */
export const SKY_KEY = 'hogbucks.cloud'

const skyStore = createStore<{ choice: SkyChoice }>(() => ({ choice: NO_SKY_CHOICE }))

/** The choice as kv has it. Never throws: nothing, or a database that can't be read, is none on. */
export async function readSky(): Promise<SkyChoice> {
  try {
    return readSkyChoice((await db().kv.get(SKY_KEY))?.value)
  } catch {
    return NO_SKY_CHOICE
  }
}

/** Puts one ride or entrance on (the one that was goes back) or takes it off. */
export async function setSkyItem(id: string, on: boolean): Promise<void> {
  const next = withSkyItem(await readSky(), id, on)
  await db().kv.put({ key: SKY_KEY, value: next })
  skyStore.setState({ choice: next })
}

/** The choice for a switch: none on until read. */
export function useSkyChoice(): SkyChoice {
  return useLiveQuery(readSky, [], NO_SKY_CHOICE)
}

let here: { choice: SkyChoice | null; owned: unknown; out: SkyChoice } = { choice: null, owned: null, out: NO_SKY_CHOICE }
/**
 * What the rider has on and owns now: what the Watch page tells the room, and draws their own cloud with. The same
 * object until either changes (rides and entrances are kept for good, so the clock doesn't come into it).
 */
export function skyHere(): SkyChoice {
  const choice = skyStore.getState().choice
  const owned = hogbucksStore.getState().owned
  if (here.choice !== choice || here.owned !== owned) {
    const out = skyNow(choice, owned, Date.now(), isNative())
    here = { choice, owned, out: sameSky(out, here.out) ? here.out : out }
  }
  return here.out
}

/** Calls `fn` whenever what the rider has on and owns changes (a switch flipped here or on another device, a purchase). */
export function onSkyHere(fn: (c: SkyChoice) => void): () => void {
  let last = skyHere()
  const check = () => {
    const now = skyHere()
    if (now === last) return
    last = now
    fn(now)
  }
  const a = skyStore.subscribe(check)
  const b = hogbucksStore.subscribe(check)
  return () => {
    a()
    b()
  }
}

/** What the rider has on, for a view that re-renders when it changes. */
export const useSkyHere = (): SkyChoice => {
  useStore(skyStore, (s) => s.choice)
  useStore(hogbucksStore, (s) => s.owned)
  return skyHere()
}

let started = false
/** Keeps the choice in step with kv (another device's change syncs in). */
export function startSky(): void {
  if (started) return
  started = true
  liveQuery(readSky).subscribe({ next: (choice) => skyStore.setState({ choice }), error: () => undefined })
}

// for looking at the rides from the console in a development build: own some, put one on
if (import.meta.env.DEV && typeof window !== 'undefined')
  Object.assign(window, {
    __sky: {
      own: (ids: string[]) => hogbucksStore.setState({ owned: ids.map((item) => ({ item, uses: 0, until: null })) }),
      setSkyItem,
    },
  })
