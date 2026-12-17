// Settings → Remote & mini-HUD → Phone layout: which numbers and buttons the
// phone remote shows, in what order (core/remote/layout.ts), with a sketch of
// the phone beside the lists. A phone already open loads the new layout by
// itself (main tells it to reload).
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react'
import {
  CONTROL_LABELS,
  DEFAULT_REMOTE_LAYOUT,
  moveId,
  readRemoteLayout,
  REMOTE_CONTROLS,
  REMOTE_TILES,
  TILE_LABELS,
  toggleId,
  type RemoteControl,
  type RemoteLayout,
  type RemoteTile,
} from '@core/remote/layout'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Section, Switch } from '../../ui/form'

export function RemoteLayoutEditor() {
  const stored = useSettings((s) => s.remote)
  const layout = readRemoteLayout(stored)
  const save = (patch: Partial<RemoteLayout>) => void patchSettings({ remote: { ...layout, ...patch } })
  const isDefault = JSON.stringify(layout) === JSON.stringify(DEFAULT_REMOTE_LAYOUT)

  return (
    <Section title="Phone layout" description="Choose what the phone remote shows and in what order. The first number is the big one at the top. A phone that's already open picks up changes by itself.">
      <div className="grid gap-6 pt-1 md:grid-cols-[1fr_auto]">
        <div className="space-y-5">
          <PickList title="Numbers" all={REMOTE_TILES} shown={layout.tiles} labels={TILE_LABELS} firstNote="Big" keepOne onChange={(tiles) => save({ tiles })} />
          <PickList title="Buttons" all={REMOTE_CONTROLS} shown={layout.controls} labels={CONTROL_LABELS} onChange={(controls) => save({ controls })} />
          <Field label="Coach's line" hint="The coach's latest words under the buttons.">
            <Switch checked={layout.coachLine} onChange={(coachLine) => save({ coachLine })} label={layout.coachLine ? 'Shown' : 'Hidden'} />
          </Field>
          <Button size="sm" variant="ghost" disabled={isDefault} onClick={() => save({ ...DEFAULT_REMOTE_LAYOUT })}>
            <RotateCcw className="size-3.5" /> Reset to the default layout
          </Button>
        </div>
        <PhoneSketch layout={layout} />
      </div>
    </Section>
  )
}

function PickList<T extends RemoteTile | RemoteControl>({
  title,
  all,
  shown,
  labels,
  firstNote,
  keepOne,
  onChange,
}: {
  title: string
  all: readonly T[]
  shown: T[]
  labels: Record<T, string>
  firstNote?: string
  keepOne?: boolean
  onChange: (ids: T[]) => void
}) {
  const hidden = all.filter((id) => !shown.includes(id))
  return (
    <div>
      <h3 className="eyebrow mb-2">{title}</h3>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel-2" data-testid={`remote-${title.toLowerCase()}`}>
        {[...shown, ...hidden].map((id) => {
          const on = shown.includes(id)
          const i = shown.indexOf(id)
          return (
            <li key={id} className="flex items-center gap-3 px-3 py-2">
              <Switch checked={on} disabled={on && keepOne && shown.length === 1} onChange={(v) => onChange(toggleId(shown, id, v))} />
              <span className={on ? 'text-sm text-ink' : 'text-sm text-ink-faint'}>{labels[id]}</span>
              {on && i === 0 && firstNote && <span className="eyebrow text-accent">{firstNote}</span>}
              {on && (
                <span className="ml-auto flex gap-1">
                  <Button size="iconSm" variant="ghost" aria-label={`Move ${labels[id]} up`} disabled={i === 0} onClick={() => onChange(moveId(shown, id, -1))}>
                    <ChevronUp className="size-4" />
                  </Button>
                  <Button size="iconSm" variant="ghost" aria-label={`Move ${labels[id]} down`} disabled={i === shown.length - 1} onClick={() => onChange(moveId(shown, id, 1))}>
                    <ChevronDown className="size-4" />
                  </Button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const SKETCH_SHORT: Partial<Record<RemoteControl, string[]>> = { intensity: ['−1 %', '+1 %'], extend: ['+30 s'], mute: ['Mute'], pause: ['Pause'], skip: ['Skip'], back: ['Back'], lap: ['Lap'] }

/** A small drawing of the phone with this layout, in the order it will be. */
function PhoneSketch({ layout }: { layout: RemoteLayout }) {
  const [hero, ...rest] = layout.tiles
  return (
    <div className="mx-auto w-48 shrink-0 self-start rounded-[2rem] border-4 border-line-strong bg-bg p-2.5" aria-label="How the phone will look" data-testid="remote-sketch">
      <div className="space-y-1.5">
        {hero && (
          <div className="rounded-lg border border-line bg-panel px-2 py-2">
            <div className="eyebrow text-[9px]">{TILE_LABELS[hero]}</div>
            <div className="font-display text-2xl leading-none text-ink">214</div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {rest.map((id, i) => (
            <div key={id} className={`rounded-lg border border-line bg-panel px-2 py-1.5 ${i === rest.length - 1 && rest.length % 2 === 1 ? 'col-span-2' : ''}`}>
              <div className="eyebrow truncate text-[8px]">{TILE_LABELS[id]}</div>
              <div className="font-display text-sm leading-none text-ink-dim">—</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {layout.controls.map((id) =>
            id === 'shift' ? (
              <div key={id} className="grid w-full grid-cols-3 gap-1.5">
                <div className="rounded-lg bg-panel-3 py-2.5 text-center font-display text-lg leading-none text-ink">−</div>
                <div className="rounded-lg border border-line bg-panel py-1 text-center">
                  <div className="eyebrow text-[8px]">Gear</div>
                  <div className="font-display text-sm leading-none text-ink">12</div>
                </div>
                <div className="rounded-lg bg-panel-3 py-2.5 text-center font-display text-lg leading-none text-ink">+</div>
              </div>
            ) : (
              (SKETCH_SHORT[id] ?? [id]).map((label) => (
                <div
                  key={id + label}
                  className={`grow rounded-lg py-1.5 text-center text-[10px] font-bold ${id === 'pause' ? 'w-full bg-accent text-on-accent' : id === 'intensity' ? 'basis-[45%] bg-panel-3 text-ink' : 'basis-[30%] bg-panel-3 text-ink'}`}
                >
                  {label}
                </div>
              ))
            ),
          )}
        </div>
        {layout.coachLine && <div className="truncate px-1 text-[9px] italic text-ink-faint">“Shift up and hold it.”</div>}
      </div>
    </div>
  )
}
