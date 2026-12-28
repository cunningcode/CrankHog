import { isNative } from '../platform/native'
import { useCloud } from '../cloud/runtime'
import { useCommunity, useInboxCount } from '../community/runtime'
import { gameWaitingWords, useGameWaiting } from '@game/state'
import { NAV, type NavItem } from './nav'

/**
 * The nav for this build: Hoggeymon never in the iPhone app, and Community only where accounts exist, with its Inbox's
 * count; Hoggeymon's is what it has waiting on the rider. The Inbox's: what's waiting there (requests,
 * duels, gifts, invitations) and what's new in Recent (kudos, comments, bets…). The Wardrobe's count of unlocks not
 * seen is on the rider's name (AccountRow).
 */
export function useNavItems(): (NavItem & { badge: number; badgeLabel: string })[] {
  const available = useCloud((s) => s.status.available)
  const waiting = useInboxCount()
  const me = useCommunity((s) => s.profile?.userId)
  const game = useGameWaiting(me)
  return NAV.filter((n) => (!n.cloud || available) && !(n.notOnPhone && isNative())).map((n) =>
    n.to === '/pokehog'
      ? { ...n, badge: game, badgeLabel: gameWaitingWords(game) }
      : { ...n, badge: n.to === '/community' ? waiting : 0, badgeLabel: `${waiting} new in Community` },
  )
}
