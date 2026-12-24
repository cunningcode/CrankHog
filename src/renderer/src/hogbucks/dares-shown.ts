// Dares, boar chases and the hype train: left out of the iPhone build for App
// Review, as the crew book is (community/crew-race.ts bookShown). The Mac and
// web apps keep them all.
import { daresOpen } from '@core/hogbucks/dares'
import type { DareMode } from '@core/hogbucks/tray'
import { isNative } from '../platform/native'

export const daresShown = (): boolean => !isNative()

/**
 * What friends may send on this device. The setting syncs, so it's left as the rider chose it on their Mac; on the
 * iPhone a choice that takes dares counts as gifts and pranks only, and the database is told so for the ride's room.
 */
export const dareModeHere = (mode: DareMode, shown: boolean = daresShown()): DareMode => (!shown && daresOpen(mode) ? 'pranks' : mode)
