// One session on the Calendar, drawn three ways: a line in a closed week of
// the month, a card in the open one, and a block as tall as it is long in the
// week. Colour says the sport, always beside its icon; a tick says done and a
// struck-through name says missed.
import type { CSSProperties, HTMLAttributes, Ref } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { CircleCheck, Minus } from 'lucide-react'
import { activityGroup } from '@core/sport/group'
import { entrySport, isBikeWorkout } from '@core/workout/schedule'
import { WorkoutThumb } from '../../charts/WorkoutThumb'
import { cn } from '../../ui/cn'
import { STATE_WORDS, type DayItem } from './day-items'
import { DisciplineIcon } from './discipline'
import { DISCIPLINE_COLOR, wash } from './discipline-color'

export type ItemVariant = 'line' | 'card' | 'block'

/** Blocks with at least this much height show the workout's shape. */
const SHAPE_FROM_PX = 96

interface FaceProps {
  item: DayItem
  variant: ItemVariant
  /** The block's height on a wide screen. */
  heightPx?: number
  onOpen: () => void
}

export function DayItemCard(p: FaceProps) {
  return p.item.kind === 'planned' ? <Draggable {...p} /> : <Face {...p} />
}

function Draggable(p: FaceProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: p.item.id, data: p.item.kind === 'planned' ? p.item.planned : undefined })
  return (
    <Face
      {...p}
      innerRef={setNodeRef}
      drag={{ ...attributes, ...listeners }}
      dragging={isDragging}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
    />
  )
}

function Face({ item, variant, heightPx, onOpen, innerRef, drag, dragging = false, style }: FaceProps & { innerRef?: Ref<HTMLButtonElement>; drag?: HTMLAttributes<HTMLButtonElement>; dragging?: boolean; style?: CSSProperties }) {
  const { discipline: d, state } = item
  const missed = state === 'missed'
  const done = state === 'done'
  const planned = item.kind === 'planned'
  const color = missed ? 'var(--color-ink-faint)' : DISCIPLINE_COLOR[d]
  const block = variant === 'block'
  const roomy = variant !== 'line'
  const tick = item.asPlanned ? 'Done, as planned' : 'Done'
  return (
    <button
      ref={innerRef}
      type="button"
      onClick={onOpen}
      {...drag}
      title={item.title}
      aria-label={item.kind === 'planned' ? `${item.name}, ${STATE_WORDS[item.planned.status]}` : undefined}
      style={{
        ...style,
        ...(block
          ? {
              ['--block-h' as string]: `${heightPx ?? 0}px`,
              borderColor: missed ? 'var(--color-line-strong)' : color,
              background: missed ? 'transparent' : wash(d, done ? 45 : 16),
            }
          : {}),
      }}
      className={cn(
        'no-drag relative block w-full rounded-md text-left',
        planned && 'touch-none',
        variant === 'line' && 'px-1 py-0.5 text-xs leading-tight hover:bg-panel-3',
        variant === 'card' && 'border px-2 py-1.5 text-[13px] leading-snug hover:border-accent',
        variant === 'card' && (done ? 'border-line-strong bg-panel' : missed ? 'border-line bg-transparent' : 'border-transparent bg-panel-3'),
        block && 'flex flex-col items-stretch justify-start border px-2 py-1.5 text-[13px] leading-snug hover:border-accent @5xl:min-h-[var(--block-h)]',
        block && (missed || !item.seconds) && 'border-dashed',
        dragging && 'z-20 bg-panel-3 shadow-lg',
      )}
      data-testid={item.kind === 'ride' ? 'calendar-ride' : item.kind === 'activity' ? 'calendar-activity' : 'calendar-planned'}
      data-discipline={d}
      data-sport={item.kind === 'activity' ? activityGroup(item.activity) : item.kind === 'planned' ? entrySport(item.planned.entry) : undefined}
      data-status={item.kind === 'planned' ? item.planned.status : undefined}
      data-done={item.asPlanned || undefined}
    >
      <span className={cn('flex gap-1.5', roomy ? 'items-start' : 'items-center justify-center md:justify-start')}>
        <DisciplineIcon
          discipline={d}
          workout={item.kind === 'planned' ? isBikeWorkout(item.planned.entry) : item.kind === 'ride' && item.ride.kind === 'workout'}
          className={cn('shrink-0', roomy ? 'mt-0.5 size-4' : 'size-3.5')}
          style={{ color: block && !missed ? 'var(--color-ink)' : color }}
          aria-hidden
        />
        <span className={cn('min-w-0 flex-1 font-medium', roomy ? 'break-words' : 'hidden truncate md:block', missed ? 'text-ink-faint line-through' : variant === 'line' && done ? 'text-ink-dim' : 'text-ink')}>{item.name}</span>
        {done && <CircleCheck className={cn('shrink-0 text-good', roomy ? 'mt-0.5 size-4' : 'size-3.5')} aria-label={tick} />}
        {missed && <Minus className={cn('shrink-0 text-ink-faint', roomy ? 'mt-0.5 size-4' : 'size-3.5')} aria-hidden />}
      </span>
      {roomy && item.stats.length > 0 && <Stats parts={item.stats} faint={missed} />}
      {block && !item.seconds && <span className="mt-0.5 block text-xs text-ink-faint">No time set</span>}
      {roomy && item.preview && (!block || !heightPx || heightPx >= SHAPE_FROM_PX) && (
        <span className={cn('mt-1.5 block overflow-hidden rounded-sm', missed && 'opacity-45 saturate-50')} data-testid="calendar-card-shape">
          <WorkoutThumb blocks={item.preview.blocks} durationS={item.preview.durationS} height={36} />
        </span>
      )}
    </button>
  )
}

/** A card's numbers: "1h 02m · 32.1 km · 75 TSS". */
function Stats({ parts, faint }: { parts: readonly string[]; faint: boolean }) {
  return (
    <span className={cn('mt-0.5 flex flex-wrap gap-x-1 font-display text-[13px] leading-tight tabular', faint ? 'text-ink-faint' : 'text-ink-dim')} data-testid="calendar-card-stats">
      {parts.map((t, i) => (
        <span key={i} className="whitespace-nowrap">
          {i > 0 && (
            <span className="text-ink-faint" aria-hidden>
              ·{' '}
            </span>
          )}
          {t}
        </span>
      ))}
    </span>
  )
}
