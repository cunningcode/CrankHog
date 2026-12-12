import type { ReactNode } from 'react'

/**
 * A word over an icon-only button, shown at once while the mouse is on it or it has the keyboard's focus (the
 * browser's own tooltip waits a second or so). The button keeps its own aria-label; this is for the eyes. `end` lines
 * it up with the button's right edge, for a button at the right of the page, where a centred word would run off it.
 */
export function HoverLabel({ label, align = 'center', children }: { label: string; align?: 'center' | 'end'; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        className={`pointer-events-none absolute bottom-full z-20 mb-1 ${align === 'end' ? 'right-0' : 'left-1/2 -translate-x-1/2'} whitespace-nowrap rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-ink opacity-0 shadow-md transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100`}
        aria-hidden
      >
        {label}
      </span>
    </span>
  )
}
