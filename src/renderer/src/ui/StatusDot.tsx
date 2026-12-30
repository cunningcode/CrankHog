import type { ConnectionState } from '@core/devices/types'
import { cn } from './cn'
import { STATE_LABEL } from './connection-state'

// it stops after a minute: a trainer that has gone to sleep is looked for all day, and a dot pulsing on every page keeps
// the computer drawing for as long (the colour and the label still say so)
const PULSE = 'animate-[pulse_2s_cubic-bezier(0.4,0,0.6,1)_30]'

const COLORS: Record<ConnectionState | 'none', string> = {
  idle: 'bg-ink-faint',
  none: 'bg-ink-faint/50',
  connecting: `bg-warn ${PULSE}`,
  connected: 'bg-good',
  reconnecting: `bg-warn ${PULSE}`,
  failed: 'bg-bad',
}


export function StatusDot({ state, className }: { state: ConnectionState | 'none'; className?: string }) {
  return <span role="img" aria-label={STATE_LABEL[state]} className={cn('inline-block size-2 shrink-0 rounded-full', COLORS[state], className)} />
}
