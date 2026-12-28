import { Link } from '@tanstack/react-router'
import title from '../features/pokehog/title.jpg'
import { badgeText, type NavItem } from './nav'

/**
 * The sidebar's Play corner: games kept apart from the training tabs, near the foot (Ray's pick of the mockups,
 * December 2026). Hoggeymon is a little cartridge of its title art rather than a row like the rest. Nothing shows where
 * no game is offered (the iPhone app).
 */
export function PlayCorner({ items }: { items: (NavItem & { badge?: number; badgeLabel?: string })[] }) {
  if (items.length === 0) return null
  return (
    <nav className="mt-1 flex shrink-0 flex-col gap-1 px-2 pb-2 pt-2 [@media(max-height:820px)]:mt-0 [@media(max-height:820px)]:pb-1.5 [@media(max-height:820px)]:pt-1" aria-label="Play">
      {/* on a short window the card says it alone, and the tabs above keep the room */}
      <div className="eyebrow px-3 text-ink-faint [@media(max-height:820px)]:sr-only">Play</div>
      {items.map((n) => (n.to === '/pokehog' ? <PokeHogCartridge key={n.to} label={n.label} badge={n.badge ?? 0} badgeLabel={n.badgeLabel} /> : null))}
    </nav>
  )
}

/**
 * Hoggeymon's card: the title art's wordmark across the top, the name under it in the game's own lettering. On a short
 * window it's a slim strip, Sir Loin to the right and the name on the left, so the tabs above keep their room.
 */
function PokeHogCartridge({ label, badge, badgeLabel }: { label: string; badge: number; badgeLabel?: string }) {
  return (
    <Link
      to="/pokehog"
      aria-label={badge > 0 && badgeLabel ? `${label}, ${badgeLabel}` : label}
      className="no-drag group relative block h-16 overflow-hidden rounded-lg border border-board/30 bg-night outline-none ring-accent focus-visible:ring-2 [@media(max-height:820px)]:h-9"
      activeProps={{ className: 'ring-2' }}
    >
      <img
        src={title}
        alt=""
        aria-hidden
        className="absolute inset-0 size-full object-cover object-[50%_8%] opacity-80 transition-opacity group-hover:opacity-100 [@media(max-height:820px)]:left-auto [@media(max-height:820px)]:w-3/5 [@media(max-height:820px)]:object-[50%_38%]"
      />
      <span className="absolute inset-0 flex items-end bg-gradient-to-t from-night via-night/80 to-transparent px-3 pb-1.5 font-display text-base font-bold uppercase tracking-[0.18em] text-board [@media(max-height:820px)]:items-center [@media(max-height:820px)]:bg-gradient-to-r [@media(max-height:820px)]:from-40% [@media(max-height:820px)]:via-night/60 [@media(max-height:820px)]:pb-0 [@media(max-height:820px)]:text-sm">
        {label}
      </span>
      {badge > 0 && (
        <span aria-hidden className="absolute right-1.5 top-1.5 rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-on-accent">
          {badgeText(badge)}
        </span>
      )}
    </Link>
  )
}
