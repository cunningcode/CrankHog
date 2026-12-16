import { ToggleGroup } from 'radix-ui'
import { cn } from './cn'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  hint?: string
  disabled?: boolean
  /** A small dot after the label, with this said in its place (something new there). */
  dot?: string
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  ariaLabel,
  size = 'md',
}: {
  value: T
  onChange: (v: T) => void
  options: SegmentedOption<T>[]
  className?: string
  ariaLabel: string
  /** `sm` for a toggle inside a card. */
  size?: 'md' | 'sm'
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      aria-label={ariaLabel}
      onValueChange={(v) => v && onChange(v as T)}
      className={cn('no-drag inline-flex rounded-xl border border-line bg-panel-2 p-1', className)}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          title={o.hint}
          className={cn(
            'rounded-lg font-medium text-ink-dim transition-colors',
            size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-sm',
            'hover:text-ink data-[state=on]:bg-panel-3 data-[state=on]:text-ink data-[state=on]:shadow',
            'disabled:opacity-40',
          )}
        >
          {o.label}
          {o.dot && (
            <>
              <span className="mb-0.5 ml-1.5 inline-block size-1.5 rounded-full bg-accent align-middle" aria-hidden />
              <span className="sr-only"> ({o.dot})</span>
            </>
          )}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}
