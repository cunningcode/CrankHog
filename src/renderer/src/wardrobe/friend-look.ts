import { cardLook, type AvatarCard } from '@core/avatar/card'
import type { Look } from '@core/wardrobe'
import { isNative } from '../platform/native'
import { WARDROBE_ACCENT } from './store'

/**
 * Someone else's look from their avatar card, as this build may draw it: in the iPhone build, nothing behind a secret
 * the iPhone never has (the shop's secret rider), as the rider's own never is there; a mustache a friend drew on while
 * it lasts at `now` (ms).
 */
export const friendLook = (card: AvatarCard | null, now?: number): Look => cardLook(card, WARDROBE_ACCENT, { phone: isNative(), ...(now !== undefined ? { now } : {}) })
