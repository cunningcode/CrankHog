// What the mission puts over the footage at a moment: the black of a fade, a
// card, the objective, a countdown, the loud words of a close call or being
// spotted, and the noise meter. Pure, from the clock and the director's view.

import { ALERT_S, type DirectorView } from './director'
import { CARDS, COUNTDOWN_S, COUNTDOWNS, FADE, FADES, OBJECTIVES, REWARD_FADE_AT_S, type Card } from './script'

export interface OverlayNow {
  /** How black the screen is, 0 to 1. */
  black: number
  /** How dim the footage is under the reward card, 0 to 1. */
  dim: number
  card: (Omit<Card, 'atS' | 'untilS'> & { key: number }) | null
  objective: string | null
  /** A countdown under way: its label and the number to show (3, 2, 1). */
  countdown: { label: string; n: number } | null
  /** FREEZE or YOU'VE BEEN SPOTTED, for a few seconds. */
  alert: string | null
  /** The depot's noise meter, 0 to 100, while it matters. */
  noise: number | null
  /** The reward card is up. */
  reward: boolean
}

/** How black the screen is at `t`: out over 1.5 s to each scene change, black for 1 s past it, then back in over 1.5 s. */
export function blackAt(t: number): number {
  let black = 0
  for (const at of FADES) {
    const out = (t - (at - FADE.outS)) / FADE.outS
    const back = 1 - (t - (at + FADE.blackS)) / FADE.inS
    if (t >= at - FADE.outS && t < at) black = Math.max(black, out)
    else if (t >= at && t < at + FADE.blackS) black = 1
    else if (t >= at + FADE.blackS && t < at + FADE.blackS + FADE.inS) black = Math.max(black, back)
  }
  return Math.min(1, Math.max(0, black))
}

export function overlayAt(t: number, view: Pick<DirectorView, 'noise' | 'spotted' | 'closeCallAtS' | 'spottedAtS' | 'scene'>): OverlayNow {
  const i = CARDS.findIndex((c) => t >= c.atS && t < c.untilS)
  const c = i >= 0 ? CARDS[i]! : null
  const countdown = COUNTDOWNS.find((d) => t >= d.atS - COUNTDOWN_S && t < d.atS)
  const alert =
    view.spottedAtS !== null && t - view.spottedAtS < ALERT_S && t >= view.spottedAtS
      ? 'YOU’VE BEEN SPOTTED.'
      : view.closeCallAtS !== null && !view.spotted && t - view.closeCallAtS < ALERT_S && t >= view.closeCallAtS
        ? 'FREEZE.'
        : null
  const reward = t >= REWARD_FADE_AT_S
  return {
    black: blackAt(t),
    dim: reward ? Math.min(0.7, ((t - REWARD_FADE_AT_S) / FADE.outS) * 0.7) : 0,
    card: c ? { key: i, lines: c.lines, style: c.style } : null,
    objective: OBJECTIVES.find((o) => t >= o.fromS && t < o.untilS)?.text ?? null,
    countdown: countdown ? { label: countdown.label, n: Math.ceil(countdown.atS - t) } : null,
    alert,
    noise: view.scene === 'stealth' && !view.spotted ? view.noise : null,
    reward,
  }
}
