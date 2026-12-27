import { useCallback, useRef, type ReactNode } from 'react'
import { friendTag, stackTags, type LiveFriend } from '@core/community/ride-with-friends'
import { useRideWithFriends } from '../../community/ride-with-friends'
import type { FriendHead } from './use-pixel-loop'

// The tags over friends riding beside you on the Pixel Road (Ride with friends): their first name and watts, "Will ·
// 250 W", in the chip the 3D view's coach wears for their name. Over the picture, never drawn in it (BRAND, "The Pixel
// Road"); the 3D view puts the same chips over theirs (TileMap). The frame loop says where each head is every frame
// (`onFriendHeads`) and the tags follow, lifted where two would overlap; a tag with no head is `display: none`, so it
// takes no room and no ride moment ever sees it (the Pixel Road hides them all while a moment is taken). The ride
// screen lists the same friends in words (features/ride/RidingWithFriends.tsx), so these are hidden from screen readers.

const NONE: readonly LiveFriend[] = []
/** CSS px between a head and its tag. */
const LIFT = 4

/** `beside` is who's beside a friend being watched (community/riding-beside.ts), in place of this rider's own ride's. */
export function useFriendTags(beside?: readonly LiveFriend[]): { tags: ReactNode; onFriendHeads: (heads: readonly FriendHead[]) => void } {
  const own = useRideWithFriends((s) => (s.out ? s.friends : NONE))
  const friends = beside ?? own
  const els = useRef(new Map<string, HTMLDivElement>())

  const onFriendHeads = useCallback((heads: readonly FriendHead[]) => {
    const shown = new Set<string>()
    // a tag coming back is laid out first; then every size is read before anything moves, so the page is laid out once
    const entries = heads.flatMap((h) => {
      const el = els.current.get(h.id)
      if (el && el.style.display === 'none') el.style.display = ''
      return el ? [{ h, el }] : []
    })
    const placed = entries.map(({ h, el }) => ({ h, el, w: el.offsetWidth, ht: el.offsetHeight }))
    const bottoms = stackTags(placed.map((p) => ({ x: p.h.x, bottom: p.h.top - LIFT, w: p.w, h: p.ht })))
    placed.forEach((p, k) => {
      shown.add(p.h.id)
      p.el.style.transform = `translate(${Math.round(p.h.x - p.w / 2)}px, ${Math.round(bottoms[k]! - p.ht)}px)`
    })
    for (const [id, el] of els.current) if (!shown.has(id) && el.style.display !== 'none') el.style.display = 'none'
  }, [])

  const tags = friends.map((g) => {
    const t = friendTag(g)
    return (
      <div
        key={g.userId}
        ref={(el) => {
          if (el) els.current.set(g.userId, el)
          else els.current.delete(g.userId)
        }}
        className="pointer-events-none absolute left-0 top-0"
        style={{ display: 'none' }}
        data-testid="friend-tag"
        aria-hidden
      >
        <div className="flex items-center gap-1 whitespace-nowrap rounded-full border border-line/70 bg-panel/85 px-2 py-0.5 text-[11px] font-semibold text-ink shadow-md backdrop-blur-sm">
          {t.name}
          {t.detail && (
            <>
              <span className="text-ink-faint">·</span>
              <span className={t.detail === 'paused' ? 'font-normal text-ink-dim' : 'tabular font-display text-xs'}>{t.detail}</span>
            </>
          )}
        </div>
      </div>
    )
  })
  return { tags, onFriendHeads }
}
