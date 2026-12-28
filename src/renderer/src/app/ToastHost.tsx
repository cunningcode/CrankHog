import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CupSoda, Hand, Info, PiggyBank, Trophy, X } from 'lucide-react'
import { readAvatar } from '@core/avatar/card'
import { sendWave } from '../community/waves'
import { dismissToast, useRide, type Toast } from '../stores/ride'
import { WavingAvatar } from '../features/avatar/AvatarStage'
import { friendLook } from '../wardrobe/friend-look'
import { cn } from '../ui/cn'

const SHOW_MS = 8000
/** A wave stays up a little longer: there's a wave back to give. */
const WAVE_MS = 14_000
const ICONS = { pr: Trophy, fuel: CupSoda, info: Info, wave: Hand, hogbucks: PiggyBank } as const

/** Bottom-right stack of toasts (PRs, fueling, friends' waves), over the full-window ride too. */
export function ToastHost() {
  const toasts = useRide((s) => s.toasts)
  return (
    // sideways on a phone, clear of the Dynamic Island and the home bar (on the Mac the insets are 0, so 1rem as ever)
    <div className="pointer-events-none fixed bottom-4 right-[max(1rem,env(safe-area-inset-right))] z-[70] flex w-80 flex-col gap-2 md:bottom-[max(1rem,env(safe-area-inset-bottom))]" aria-live="polite" role="status">
      {toasts.map((t) => (t.wave ? <WaveCard key={t.id} toast={t} /> : <ToastCard key={t.id} toast={t} />))}
    </div>
  )
}

function ToastCard({ toast }: { toast: Toast }) {
  useEffect(() => {
    const id = setTimeout(() => dismissToast(toast.id), toast.holdMs ?? SHOW_MS)
    return () => clearTimeout(id)
  }, [toast.id, toast.holdMs])
  const navigate = useNavigate()
  const Icon = ICONS[toast.tone]
  return (
    <div
      className={cn('pointer-events-auto flex items-start gap-3 rounded-xl border bg-panel-2 px-4 py-3 shadow-xl', toast.tone === 'pr' || toast.tone === 'hogbucks' ? 'border-accent/60' : 'border-line-strong')}
      data-testid={`toast-${toast.tone}`}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', toast.tone === 'pr' || toast.tone === 'hogbucks' ? 'text-accent' : 'text-ink-dim')} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{toast.title}</div>
        {toast.body && <div className="mt-0.5 text-xs text-ink-dim">{toast.body}</div>}
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              dismissToast(toast.id)
              void navigate({ to: toast.action!.to, search: toast.action!.search } as never)
            }}
            className="mt-1 inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-on-accent"
            data-testid="toast-action"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button type="button" className="text-ink-faint hover:text-ink" aria-label="Dismiss" onClick={() => dismissToast(toast.id)}>
        <X className="size-4" />
      </button>
    </div>
  )
}

/** A friend waving: their avatar waving too, and a wave back. */
function WaveCard({ toast }: { toast: Toast }) {
  const wave = toast.wave!
  const look = useMemo(() => friendLook(readAvatar(wave.avatar)), [wave.avatar])
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | string>('idle')
  useEffect(() => {
    const id = setTimeout(() => dismissToast(toast.id), WAVE_MS)
    return () => clearTimeout(id)
  }, [toast.id])
  const back = async () => {
    setState('sending')
    try {
      await sendWave(wave.from, true)
      setState('sent')
      setTimeout(() => dismissToast(toast.id), 1500)
    } catch (e) {
      setState(e instanceof Error ? e.message : 'That wave didn’t go.')
    }
  }
  return (
    <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-accent/60 bg-panel-2 py-2 pl-2 pr-3 shadow-xl" data-testid="toast-wave">
      <WavingAvatar look={look} wave={wave.style ?? null} className="size-14 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">
          {wave.name && wave.gold && toast.title.startsWith(wave.name) ? (
            <>
              <span className="gold-name">{wave.name}</span>
              {toast.title.slice(wave.name.length)}
            </>
          ) : (
            toast.title
          )}
        </div>
        {state !== 'idle' && state !== 'sending' && state !== 'sent' && <div className="mt-0.5 text-xs text-bad">{state}</div>}
        {!wave.back && (
          <button
            type="button"
            disabled={state === 'sending' || state === 'sent'}
            onClick={() => void back()}
            className="mt-1 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-on-accent disabled:opacity-60"
            data-testid="wave-back"
          >
            <Hand className="size-3.5" /> {state === 'sent' ? 'Waved back' : 'Wave back'}
          </button>
        )}
      </div>
      <button type="button" className="self-start text-ink-faint hover:text-ink" aria-label="Dismiss" onClick={() => dismissToast(toast.id)}>
        <X className="size-4" />
      </button>
    </div>
  )
}
