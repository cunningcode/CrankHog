import type { ReactNode } from 'react'
import { CheckCircle2, Clock, ExternalLink, Loader2, RotateCw, Upload } from 'lucide-react'
import { bridge } from '../../platform/bridge'
import { Button } from '../../ui/Button'
import type { StravaSendControl } from './use-upload'

const openUrl = (url: string) => void bridge().invoke('files.openUrl', { url })

function Status({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span role="status" className="inline-flex h-8 items-center gap-1.5 px-3 text-xs text-ink-dim" data-testid="strava-status">
      {icon}
      {children}
    </span>
  )
}

/** The ride page's Strava button: send it, where it stands, or the manual upload on strava.com. */
export function StravaSendButton({ control: { state, busy, send } }: { control: StravaSendControl }) {
  switch (state.kind) {
    case 'none':
      return null
    case 'manual':
      return (
        <Button size="sm" variant="ghost" onClick={() => openUrl('https://www.strava.com/upload/select')}>
          <ExternalLink className="size-3.5" /> Strava upload
        </Button>
      )
    case 'send':
      return (
        <Button size="sm" disabled={busy} onClick={() => void send()} data-testid="strava-send">
          <Upload className="size-3.5" /> {busy ? 'Sending…' : 'Send to Strava'}
        </Button>
      )
    case 'queued':
      return <Status icon={<Clock className="size-3.5" aria-hidden />}>{state.retrying ? 'Waiting to try Strava again' : 'Queued for Strava'}</Status>
    case 'uploading':
      return <Status icon={<Loader2 className="size-3.5 animate-spin" aria-hidden />}>Sending to Strava…</Status>
    case 'done':
      return state.activityId ? (
        // Strava's brand guidelines: a link back to Strava says "View on Strava", in bold
        <Button size="sm" variant="ghost" className="font-bold" onClick={() => openUrl(`https://www.strava.com/activities/${state.activityId}`)} data-testid="strava-open">
          <ExternalLink className="size-3.5" /> View on Strava
        </Button>
      ) : (
        <Status icon={<CheckCircle2 className="size-3.5 text-good" aria-hidden />}>On Strava</Status>
      )
    case 'error':
      return (
        <Button size="sm" disabled={busy} onClick={() => void send()} data-testid="strava-retry">
          <RotateCw className="size-3.5" /> {busy ? 'Sending…' : 'Try Strava again'}
        </Button>
      )
  }
}

/** Why a send didn't make it, under the page header. */
export function StravaSendNote({ control: { state } }: { control: StravaSendControl }) {
  if (state.kind !== 'error') return null
  const reason = state.reason?.trim()
  return (
    <p role="alert" className="-mt-3 mb-4 text-sm text-bad" data-testid="strava-error">
      Couldn’t send this ride to Strava.{reason ? ` ${/[.?]$/.test(reason) ? reason : `${reason}.`}` : ''}
    </p>
  )
}
