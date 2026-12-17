// Settings → Coach → Voice: the Mac's voices or the natural ones, and the
// natural voices' download.
import { Download, RotateCcw, Trash2, X } from 'lucide-react'
import { KOKORO_VOICES, kokoroVoice, resolveNaturalVoice, type KokoroVoice } from '@core/voice/kokoro-voices'
import type { CoachPrefs } from '@shared/settings'
import type { NaturalVoicesStatus } from '@shared/ipc/contract'
import { downloadNaturalVoices, removeNaturalVoices, stopNaturalVoicesDownload, warmNaturalVoices } from '../../audio/natural-voices'
import type { VoiceHintLike } from '../../audio/tts'
import { Button } from '../../ui/Button'
import { Field, Select } from '../../ui/form'
import { Segmented, type SegmentedOption } from '../../ui/Segmented'
import { IS_WINDOWS, SYSTEM, THIS_DEVICE } from '../../platform/where'

/** Whose voices the coach has without the natural ones. */
const VOICES_OF = IS_WINDOWS ? 'Windows' : 'Mac'
const ENGINES: SegmentedOption<CoachPrefs['voiceEngine']>[] = [
  { value: 'mac', label: `${VOICES_OF} voices` },
  { value: 'natural', label: 'Natural voices' },
]

const mb = (bytes: number) => Math.round(bytes / 1_000_000).toLocaleString()

export function VoiceEngineField({
  engine,
  status,
  onEngine,
}: {
  engine: CoachPrefs['voiceEngine']
  status: NaturalVoicesStatus
  onEngine: (engine: CoachPrefs['voiceEngine']) => void
}) {
  if (status.state === 'unsupported') return null
  const size = `${mb(status.totalBytes)} MB`
  return (
    <Field
      label="Voices"
      hint={
        engine === 'natural'
          ? `Natural voices sound like people. They are made on ${THIS_DEVICE} as the coach talks, from a one-time ${size} download (the Kokoro voices, from Hugging Face), and nothing of yours leaves it.`
          : `The voices built into ${SYSTEM}.`
      }
    >
      <Segmented ariaLabel="Voices" value={engine} options={ENGINES} onChange={onEngine} className="flex-wrap" />
      {engine === 'natural' && <DownloadState status={status} />}
    </Field>
  )
}

function DownloadState({ status }: { status: Exclude<NaturalVoicesStatus, { state: 'unsupported' }> }) {
  const size = `${mb(status.totalBytes)} MB`
  switch (status.state) {
    case 'absent':
      return (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => void downloadNaturalVoices()} data-testid="voices-download">
            <Download className="size-3.5" />
            {status.receivedBytes ? `Resume download (${mb(status.receivedBytes)} of ${size})` : `Download natural voices (${size})`}
          </Button>
          {/* a stopped download keeps its files for the next one; this lets them go */}
          {status.receivedBytes ? (
            <Button size="sm" variant="ghost" onClick={() => void removeNaturalVoices()} aria-label="Delete the part-downloaded voices" data-testid="voices-remove">
              <Trash2 className="size-3.5" /> Remove
            </Button>
          ) : null}
          <span className="text-xs text-ink-faint">Until they're here, the coach uses a {VOICES_OF} voice.</span>
        </div>
      )
    case 'downloading': {
      const pct = status.totalBytes > 0 ? Math.min(100, (100 * status.receivedBytes) / status.totalBytes) : 0
      return (
        <div className="mt-3 flex items-center gap-3" data-testid="voices-progress">
          <div
            className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-panel-3"
            role="progressbar"
            aria-label="Natural voices download"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <span className="font-display text-xs tabular-nums text-ink-dim">
            {mb(status.receivedBytes)} of {size}
          </span>
          <Button size="sm" variant="ghost" onClick={() => void stopNaturalVoicesDownload()} aria-label="Stop the download" data-testid="voices-stop">
            <X className="size-3.5" /> Stop
          </Button>
        </div>
      )
    }
    case 'failed':
      return (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-xs text-bad">The download stopped: {status.error}</span>
          <Button size="sm" onClick={() => void downloadNaturalVoices()}>
            <Download className="size-3.5" /> Try again
          </Button>
        </div>
      )
    case 'error':
      return (
        <div className="mt-3 flex flex-col gap-2" data-testid="voices-error">
          <span className="text-xs text-bad">The natural voices didn't load, so the coach is using a {VOICES_OF} voice.</span>
          <span className="text-xs text-ink-faint">{status.error}</span>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={() => warmNaturalVoices({ retry: true })} data-testid="voices-retry">
              <RotateCcw className="size-3.5" /> Try again
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void removeNaturalVoices()} data-testid="voices-remove">
              <Trash2 className="size-3.5" /> Remove
            </Button>
          </div>
        </div>
      )
    case 'ready':
      return (
        <div className="mt-3 flex items-center gap-3 text-xs text-ink-faint">
          <span>Downloaded ({size}).</span>
          <Button size="sm" variant="ghost" onClick={() => void removeNaturalVoices()} data-testid="voices-remove">
            <Trash2 className="size-3.5" /> Remove
          </Button>
        </div>
      )
  }
}

const GROUPS: { label: string; pick: (v: KokoroVoice) => boolean }[] = [
  { label: 'American women', pick: (v) => v.accent === 'american' && v.gender === 'female' },
  { label: 'American men', pick: (v) => v.accent === 'american' && v.gender === 'male' },
  { label: 'British women', pick: (v) => v.accent === 'british' && v.gender === 'female' },
  { label: 'British men', pick: (v) => v.accent === 'british' && v.gender === 'male' },
]

/** The natural voice for every coach, or each coach's own. */
export function NaturalVoiceSelect({
  value,
  coachName,
  hint,
  macFallback,
  onChange,
}: {
  value: string | null
  coachName: string
  hint: VoiceHintLike | undefined
  /** The Mac voice a coach without a natural voice keeps. */
  macFallback: string | null
  onChange: (voice: string | null) => void
}) {
  const own = resolveNaturalVoice(null, hint)
  const ownLabel = own ? kokoroVoice(own)!.name : `${macFallback ?? `a ${VOICES_OF} voice`}, a ${VOICES_OF} voice`
  return (
    <Select aria-label="Natural voice" className="min-w-0 max-w-sm flex-1" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">
        {coachName}'s own ({ownLabel})
      </option>
      {GROUPS.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {KOKORO_VOICES.filter(g.pick).map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  )
}
