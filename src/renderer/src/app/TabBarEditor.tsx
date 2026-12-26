import { useState } from 'react'
import { Menu } from 'lucide-react'
import { patchSettings, useSettings } from '../stores/settings'
import { Button } from '../ui/Button'
import { cn } from '../ui/cn'
import { Dialog } from '../ui/Dialog'
import { canBeTab, placeTab, shownTabs, type NavItem } from './nav'

/**
 * Choosing the phone's bottom row: pick one of its three places, then the page that goes there. Saved as it's picked,
 * on this device only. Ride stays in the middle and More at the end, so everything left out is still a tap away.
 */
export function TabBarEditor({ open, onOpenChange, items }: { open: boolean; onOpenChange: (open: boolean) => void; items: readonly NavItem[] }) {
  const chosen = useSettings((s) => s.tabBar)
  const [slot, setSlot] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const tabs = shownTabs(chosen, items)
  const save = (tabBar: string[]) => {
    setError(null)
    patchSettings({ tabBar }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  const place = (i: number) => {
    const n = tabs[i]
    if (!n) return null
    const Icon = n.icon
    return (
      <button
        key={i}
        type="button"
        aria-pressed={slot === i}
        aria-label={`Place ${i + 1}: ${n.label}`}
        onClick={() => setSlot(i)}
        className={cn('flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl border border-dashed border-line-strong px-0.5 py-2 text-[11px] text-ink-dim', slot === i && 'border-solid border-accent bg-panel-3 text-ink')}
      >
        <Icon className="size-5" aria-hidden />
        <span className="max-w-full truncate">{n.label}</span>
      </button>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setSlot(0)
        onOpenChange(o)
      }}
      title="Edit bottom row"
      description="Tap a place, then the page you want there."
      footer={
        <>
          <Button variant="ghost" disabled={chosen.length === 0} onClick={() => save([])}>
            Reset
          </Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </>
      }
    >
      <div role="group" aria-label="Bottom row" className="flex items-stretch gap-1 rounded-2xl border border-line bg-panel-2 p-2">
        {place(0)}
        {place(1)}
        <div className="flex min-w-0 flex-1 items-center justify-center" aria-hidden>
          <span className="flex size-11 items-center justify-center rounded-full bg-accent font-display text-sm font-bold italic text-on-accent">Ride</span>
        </div>
        {place(2)}
        <div className="flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[11px] text-ink-faint" aria-hidden>
          <Menu className="size-5" /> More
        </div>
      </div>
      <div role="group" aria-label="Pages" className="mt-4 grid grid-cols-2 gap-2">
        {items.filter(canBeTab).map((n) => {
          const Icon = n.icon
          const at = tabs.indexOf(n)
          return (
            <button
              key={n.to}
              type="button"
              aria-pressed={at === slot}
              onClick={() => save(placeTab(tabs.map((t) => t.to), slot, n.to))}
              className={cn('flex items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-3 text-sm text-ink-dim', at === slot && 'border-accent text-ink')}
            >
              <Icon className="size-4 text-accent" aria-hidden />
              {n.label}
              {at >= 0 && at !== slot && <span className="ml-auto text-xs text-ink-faint">In row</span>}
            </button>
          )
        })}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-bad">
          {error}
        </p>
      )}
    </Dialog>
  )
}
