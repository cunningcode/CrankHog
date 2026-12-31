// Hogbucks while the app runs: the earn pass after each cloud sync (signed in
// only: Hogbucks need an account, like Community), and an empty piggy bank
// once signed out. Builds without a cloud project have no Hogbucks.
import { afterEachSync, cloudStore } from '../cloud/runtime'
import { startCoachPicks } from './coach'
import { clearBets, refreshBets } from './bets'
import { refreshUnlocks } from './big-hog-unlocks'
import { runEarnPass } from './earn-pass'
import { startLiveHogbucks } from './live'
import { startRoadPacks } from './road'
import { startSky } from './sky'
import { startRoasts } from './roasts'
import { startPetActs } from './pets'
import { refreshSilly, startSilly } from './silly'
import { clearInvites, refreshInvites } from './invites'
import { EMPTY, hogbucksStore } from './store'

export function startHogbucks(opts: { simulated?: boolean } = {}): void {
  startLiveHogbucks(opts)
  startRoadPacks()
  startSky()
  startCoachPicks()
  startRoasts(opts)
  startPetActs(opts)
  startSilly()
  afterEachSync(async () => {
    if (!cloudStore.getState().status.signedIn) return
    await runEarnPass().catch((e: unknown) => hogbucksStore.setState({ loaded: true, error: e instanceof Error ? e.message : String(e) }))
    // what the shop puts on the road: the rider's own and friends' stars, hill names, statues and boards
    await refreshSilly()
    // bets, crew races and hype trains the database can settle now; the piggy bank again when anything paid
    if (await refreshBets()) await runEarnPass({ fresh: true }).catch(() => undefined)
    // friends brought to CrankHog, once their first workout is in
    if (await refreshInvites()) await runEarnPass({ fresh: true }).catch(() => undefined)
    // the Big Hog's sizes: the golden statue on the road, a Hog Day weekend
    await refreshUnlocks()
  })
  cloudStore.subscribe((s, prev) => {
    if (prev.status.signedIn && !s.status.signedIn) {
      hogbucksStore.setState({ ...EMPTY })
      clearBets()
      clearInvites()
    }
  })
}

/** Reads the piggy bank again now (opening it, say), paying anything waiting. */
export function refreshHogbucks(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return Promise.resolve()
  return runEarnPass({ fresh: true }).catch((e: unknown) => hogbucksStore.setState({ loaded: true, error: e instanceof Error ? e.message : String(e) }))
}
