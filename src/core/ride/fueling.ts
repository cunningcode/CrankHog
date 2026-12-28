// Fuel and drink reminders on moving time: drink every N minutes, and eat
// every N minutes once half an hour is in, each with how much the rider wants
// to take. Pure: the caller asks what fell due since the last call.
import { ML_PER_FLOZ } from '../metrics/fuel'

export interface FuelingPrefsLike {
  enabled: boolean
  /** Sizes each snack for a rider who never picked an amount (`eatG` null): the only food setting there was before. */
  carbsPerHourG: number
  eatEveryMin: number
  /** Carbs each time, 0 for no food reminders. */
  eatG: number | null
  drinkEveryMin: number
  /** How much to drink each time, 0 for no amount ("a few good sips"). */
  drinkMl: number
}

export type FuelingReminder = { kind: 'drink'; ml: number } | { kind: 'eat'; grams: number }

export const FIRST_EAT_S = 30 * 60

/** The hourly target that goes with an amount each time: kept beside it, as versions from before the amounts only read that. */
export const carbsPerHour = (eatEveryMin: number, eatG: number): number => Math.min(150, Math.round((eatG * 60) / eatEveryMin))

/**
 * Carbs each time: the rider's own number, else their hourly target shared out, to the nearest 5 g. A target that no
 * longer goes with their number was changed since, on a device with an older version, so the target is followed.
 */
export function eatGrams(p: Pick<FuelingPrefsLike, 'carbsPerHourG' | 'eatEveryMin' | 'eatG'>): number {
  if (p.eatG !== null && carbsPerHour(p.eatEveryMin, p.eatG) === p.carbsPerHourG) return p.eatG
  return Math.round((p.carbsPerHourG * p.eatEveryMin) / 60 / 5) * 5
}

export class FuelingTimer {
  private lastS = 0

  /** `prefs` can be replaced mid-ride: only times still ahead change. */
  constructor(public prefs: FuelingPrefsLike) {}

  /** Reminders whose time was crossed since the previous call (moving seconds). */
  due(movingS: number): FuelingReminder[] {
    const from = this.lastS
    this.lastS = Math.max(this.lastS, movingS)
    const p = this.prefs
    if (!p.enabled || movingS <= from) return []
    const out: FuelingReminder[] = []
    const drinkS = Math.max(60, p.drinkEveryMin * 60)
    if (Math.floor(movingS / drinkS) > Math.floor(from / drinkS)) out.push({ kind: 'drink', ml: p.drinkMl })
    const grams = eatGrams(p)
    const eatS = Math.max(60, p.eatEveryMin * 60)
    const firstS = Math.max(FIRST_EAT_S, eatS)
    const eatSlot = (s: number) => (s < firstS ? -1 : Math.floor((s - firstS) / eatS))
    if (grams > 0 && eatSlot(movingS) > eatSlot(from)) out.push({ kind: 'eat', grams })
    return out
  }
}

/**
 * The flashing alarm (Settings → Coach → Flash the screen): one slow pulse of the whole window every FLASH_PERIOD_MS,
 * for ALARM_SHOW_MS (whole pulses, so it ends faded out), then gone by itself. Photosensitive epilepsy: never more than three flashes a second
 * (WCAG 2.3.1), and this stays well under it. A test holds it there.
 */
export const FLASH_PERIOD_MS = 1000
export const ALARM_SHOW_MS = 3 * FLASH_PERIOD_MS

/**
 * What the flashing alarm shows, and when. Reminders that fall due together make one alarm, and during an FTP-test
 * effort or a safety moment (`hold`) they wait for its end, so nothing flashes over the pace or a warning.
 */
export class FuelAlarmQueue {
  private waiting: FuelingReminder[] = []

  /** An alarm that had to make way waits again, unless a newer reminder of its kind already does. */
  putBack(reminders: readonly FuelingReminder[]): void {
    this.waiting = [...reminders.filter((r) => !this.waiting.some((w) => w.kind === r.kind)), ...this.waiting]
  }

  /** The alarm to show now, or null. `due` is null while the alarm is off, which drops anything waiting. */
  next(due: readonly FuelingReminder[] | null, hold: boolean): FuelingReminder[] | null {
    if (due === null) {
      this.waiting = []
      return null
    }
    // the latest of each kind: two drinks missed are still one drink
    for (const r of due) this.waiting = [...this.waiting.filter((w) => w.kind !== r.kind), r]
    if (hold || this.waiting.length === 0) return null
    const out = this.waiting
    this.waiting = []
    return out
  }
}

/** An amount to drink in the rider's units. */
export const drinkAmount = (ml: number, imperial: boolean): string => (imperial ? `${Math.round(ml / ML_PER_FLOZ)} fl oz` : `${Math.round(ml)} ml`)

/** A reminder in words, for the corner note and the alarm alike. */
export function fuelingWords(reminders: readonly FuelingReminder[], imperial: boolean): { title: string; body: string } {
  const eat = reminders.find((r) => r.kind === 'eat')
  const drink = reminders.find((r) => r.kind === 'drink')
  const amount = drink && drink.ml > 0 ? drinkAmount(drink.ml, imperial) : null
  if (!eat) return amount ? { title: `Drink about ${amount}`, body: 'Water or a sports drink.' } : { title: 'Drink', body: 'A few good sips.' }
  // one of them has 20 to 30 g
  const food = eat.grams > 35 ? 'More than one gel, bar or banana' : 'A gel, a bar or a banana'
  return { title: `Eat about ${eat.grams} g of carbs`, body: drink ? `${food}, and ${amount ? `about ${amount} to drink` : 'a few good sips'}.` : `${food}.` }
}
