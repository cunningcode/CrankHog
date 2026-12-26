import { useCloud } from '../cloud/runtime'
import { useInboxCount } from '../community/runtime'
import { NAV, type NavItem } from './nav'
import { isNative } from '../platform/native'

/**
 * The nav for this build: Community only where accounts exist, Hoggeymon never in the iPhone app, with its Inbox's count: what's waiting there (requests,
 * duels, gifts, invitations) and what's new in Recent (kudos, comments, bets…). The Wardrobe's count of unlocks not
 * seen is on the rider's name (AccountRow).
 */
export function useNavItems(): (NavItem & { badge: number; badgeLabel: string })[] {
  const available = useCloud((s) => s.status.available)
  const waiting = useInboxCount()
  return NAV.filter((n) => (!n.cloud || available) && !(n.notOnPhone && isNative())).map((n) => ({ ...n, badge: n.to === '/community' ? waiting : 0, badgeLabel: `${waiting} new in Community` }))
}
