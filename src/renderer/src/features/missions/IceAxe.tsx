import { askForHoarfrost } from '../../missions/hoarfrost'
import { cn } from '../../ui/cn'

/**
 * The way into Operation Hoarfrost: a tiny ice axe stuck in the corner of the road before a ride starts. Faint, and
 * easy to miss on purpose.
 */
export function IceAxe({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={askForHoarfrost}
      aria-label="An ice axe"
      title="An ice axe"
      data-testid="hoarfrost-axe"
      className={cn('no-drag grid size-6 place-items-center rounded text-ink-faint/40 transition-colors hover:text-accent focus-visible:text-accent', className)}
    >
      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {/* the shaft, the pick curving down, the adze */}
        <path d="M6 3.5 11.5 14" />
        <path d="M6 3.5c-1.8.2-3.4 1-4.5 2.5" />
        <path d="M6 3.5 9.5 2" />
      </svg>
    </button>
  )
}
