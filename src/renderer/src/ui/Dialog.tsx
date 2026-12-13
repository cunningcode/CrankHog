import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from './cn'

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  corner,
  className,
  overlayClassName,
  onOpenAutoFocus,
  onCloseAutoFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  /** Something small in the top right corner, beside the close button (a workout's Hogbucks). */
  corner?: ReactNode
  className?: string
  overlayClassName?: string
  /** Where focus goes as it opens (call `preventDefault` and focus something), rather than the first thing in it. */
  onOpenAutoFocus?: (e: Event) => void
  /**
   * Where focus goes back to as it closes. Radix returns it to its trigger, and these dialogs are opened without one, so
   * pass this to put it back on the button that opened it.
   */
  onCloseAutoFocus?: (e: Event) => void
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={cn('fixed inset-0 z-40 bg-scrim backdrop-blur-sm data-[state=open]:animate-in', overlayClassName)} />
        <D.Content
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2',
            'max-h-[calc(100dvh-32px)] overflow-y-auto rounded-2xl border border-line-strong bg-panel p-6 shadow-2xl focus:outline-none',
            className,
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <D.Title className="font-display text-lg font-semibold">{title}</D.Title>
              {description ? (
                <D.Description className="mt-1 text-sm text-ink-dim">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">{title}</D.Description>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {corner}
              <D.Close className="grid shrink-0 place-items-center rounded-lg p-1 text-ink-faint hover:bg-panel-2 hover:text-ink pointer-coarse:size-11" aria-label="Close">
                <X className="size-4" />
              </D.Close>
            </div>
          </div>
          {children}
          {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
