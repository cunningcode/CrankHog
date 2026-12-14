// Hogbucks coming in, for the top bar's piggy bank (features/hogbucks/BalanceChip.tsx): what the piggy bank gained
// between one read and the next, added up while it shows. The first read (launch, sign-in) is no news; a fall (a
// purchase, a stake) or signing out takes it down.
import { useEffect, useState } from 'react'
import { useCloud } from '../cloud/runtime'
import { hogbucksStore, useHogbucks } from './store'

/** How long "+48" stays up after Hogbucks come in, ms. */
export const GAIN_MS = 8_000

/** Hogbucks that came in lately: added up while showing, 0 once GAIN_MS has passed since the last. */
export function useBalanceGain(): number {
  const [gain, setGain] = useState(0)
  useEffect(() => {
    let timer: number | undefined
    const off = hogbucksStore.subscribe((s, prev) => {
      const now = s.me?.balance
      const before = prev.me?.balance
      // signed out, or Hogbucks went out (a purchase, a stake, a lost dare): an earlier "+48" beside a smaller
      // piggy bank would read wrong, so it goes at once
      if (now === undefined || (before !== undefined && now < before)) {
        window.clearTimeout(timer)
        setGain(0)
        return
      }
      if (before === undefined || now === before) return
      setGain((g) => g + (now - before))
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setGain(0), GAIN_MS)
    })
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [])
  return gain
}

/** Whether the top bar has a piggy bank to show: signed in, with the piggy bank read. */
export function useShowsBalance(): boolean {
  const signedIn = useCloud((s) => s.status.signedIn)
  const has = useHogbucks((s) => s.me !== null)
  return signedIn && has
}
