import { useState, type ReactNode } from 'react'
import { Flag, Pause, Play, Smartphone, Square, Trash2, Volume2, VolumeX } from 'lucide-react'
import { useGameFinishNote } from '@game/state'
import { useCoachTalk } from '../../coach/talk'
import { getRuntime } from '../../runtime/composition'
import { useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { cn } from '../../ui/cn'
import { formatDuration } from '../../ui/format'
import { PhoneRemoteDialog } from '../settings/PhoneRemote'

/**
 * Mute, lap, pause and finish for the ride being recorded, and the dialog that
 * finishes it: on the ride screen's recording bar, and over the full-window
 * view (`overlay`), where they sit on the picture and drop their words on a
 * narrow window. In the Mac app, Phone opens the phone remote, for a rider who
 * forgot to start it before the ride (a live bout's footer has no room for it).
 */
/** `overlay`: the full-window view's copies. `compact`: icons only on a narrow window (a live bout's footer), the words kept for screen readers. */
/** `compact` 'tight': the narrow look whatever the window's width (a live bout's short side column). */
export function RideButtons({ overlay = false, compact = false }: { overlay?: boolean; compact?: boolean | 'tight' }) {
  const active = useRide((s) => s.active)
  const state = useRide((s) => s.snapshot?.state ?? 'idle')
  const moving = useRide((s) => s.snapshot?.movingS ?? 0)
  const saving = useRide((s) => s.saving)
  const coachOn = useSettings((s) => s.coach.enabled)
  const muted = useCoachTalk((s) => s.muted)
  const [confirm, setConfirm] = useState(false)
  const [phone, setPhone] = useState(false)
  const game = useGameFinishNote()
  if (!active) return null
  const rt = getRuntime()
  const waiting = state === 'waiting'
  // the overlay's copies get their own test ids: the recording bar is still on the page underneath
  const id = (name: string) => (overlay ? `expanded-${name}` : name)
  const fit = overlay ? 'shadow-lg max-md:w-8 max-md:px-0' : compact === 'tight' ? 'w-8 px-0' : compact ? 'max-md:w-8 max-md:px-0' : undefined
  const look = cn(fit, overlay && 'bg-panel/85 backdrop-blur-sm')
  const words = (text: string): ReactNode => (overlay || compact ? <span className={compact === 'tight' ? 'sr-only' : 'max-md:sr-only'}>{text}</span> : text)
  const pauseWord = waiting ? 'Start now' : state === 'paused' ? 'Resume' : 'Pause'

  return (
    <>
      {!__CRANKHOG_WEB__ && !compact && (
        <Button size="sm" className={look} onClick={() => setPhone(true)} title="Use your phone as a remote" data-testid={id('phone-remote')}>
          <Smartphone className="size-3.5" />
          {words('Phone')}
        </Button>
      )}
      {coachOn && !saving && state !== 'finished' && (
        <Button
          size="sm"
          className={look}
          onClick={() => rt.rides.command({ type: 'muteCoach' })}
          aria-pressed={muted}
          title={muted ? 'Muted for this ride. Press again, or C, to unmute.' : 'Mute the coach for this ride (C)'}
          data-testid={id('mute-coach')}
        >
          {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
          {words('Mute')}
        </Button>
      )}
      <Button size="sm" className={look} disabled={waiting} onClick={() => rt.rides.command({ type: 'lap' })} title="Lap (L)" data-testid={overlay ? id('lap') : undefined}>
        <Flag className="size-3.5" /> {words('Lap')}
      </Button>
      <Button size="sm" className={look} onClick={() => rt.rides.command({ type: 'togglePause' })} title={waiting ? 'Start the clock without pedaling (Space)' : state === 'paused' ? 'Resume (Space, or start pedaling)' : 'Pause (Space)'} data-testid={id('pause-ride')}>
        {state === 'paused' || waiting ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
        {words(pauseWord)}
      </Button>
      <Button size="sm" variant="primary" className={fit} disabled={saving} onClick={() => setConfirm(true)} title="Finish the ride" data-testid={id('finish-ride')}>
        <Square className="size-3.5 fill-current" /> {words('Finish')}
      </Button>
      {!__CRANKHOG_WEB__ && !compact && <PhoneRemoteDialog open={phone} onOpenChange={setPhone} overlay={overlay} />}
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        // over the full-window view, which sits at z-50 itself
        className={overlay ? 'z-[60]' : undefined}
        overlayClassName={overlay ? 'z-[60]' : undefined}
        title={game?.title ?? 'Finish this ride?'}
        description={`${formatDuration(moving)} recorded. It will be saved locally and as a FIT file.${game ? ` ${game.note}` : ''}`}
        footer={
          <>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false)
                void rt.rides.discard()
              }}
            >
              <Trash2 className="size-3.5" /> Discard
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Keep riding
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirm(false)
                void rt.rides.finish()
              }}
              data-testid={id('confirm-finish')}
            >
              Save ride
            </Button>
          </>
        }
      >
        <div />
      </Dialog>
    </>
  )
}
