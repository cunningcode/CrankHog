import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { DropdownMenu } from 'radix-ui'
import { AlertTriangle, Bike, CalendarPlus, ChevronDown, Copy, Download, ListPlus, PencilLine, Send, Star, Trash2 } from 'lucide-react'
import { WorkoutChart } from '../../charts/WorkoutChart'
import { dateKey, dateKeyToMs, isDateKey } from '@core/workout/schedule'
import { scheduleWorkout } from '../../plan/schedule-repo'
import { addToPlan, createPlan, listPlans } from '../../plan/plans-repo'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDevices } from '../../stores/devices'
import { useRide } from '../../stores/ride'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Input } from '../../ui/form'
import { formatDuration } from '../../ui/format'
import { POWER_ZONE_LABELS, zoneVar } from '../../ui/zones'
import { copyOf, deleteWorkout, EXPORT_FORMATS, exportToZwift, exportWorkout, saveWorkout, setFavorite, tagLabel, type ExportFormat, type LibraryEntry } from '../../workouts/library'
import { profileBlocks } from '../../workouts/profile'
import { startWorkout } from './start'
import { SendToGarmin } from '../garmin/SendToGarmin'
import { removeLibraryFromGarmin } from '../../plan/garmin-library'
import type { Levels } from '@core/progression/bands'
import { WorkoutLevelsPanel } from '../progression/WorkoutLevelsPanel'
import { RideWithFriendsLine } from '../ride/RidingWithFriends'
import { RouteCard } from '../journeys/RouteCard'

const SCHEDULE_DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

export function WorkoutDetailDialog({
  entry,
  ftpW,
  onClose,
  onNotice,
  riderLevels = null,
}: {
  entry: LibraryEntry
  ftpW: number
  riderLevels?: Levels | null
  onClose: () => void
  onNotice: (n: { tone: 'good' | 'bad'; text: string }) => void
}) {
  const { workout: w, stats, timeline } = entry
  const navigate = useNavigate()
  const riding = useRide((s) => s.active)
  const trainer = useDevices((s) => s.devices.some((d) => d.role === 'trainer' && d.state === 'connected'))
  const blocks = useMemo(() => profileBlocks(timeline, ftpW), [timeline, ftpW])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [scheduleDate, setScheduleDate] = useState(() => dateKey(Date.now()))
  const totalZone = stats.zoneSeconds.reduce((a, b) => a + b, 0) || 1
  const garminTarget = useMemo(() => ({ kind: 'bike', id: w.id }) as const, [w.id])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      onNotice({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  const ride = () =>
    run(async () => {
      await startWorkout(w)
      onClose()
      await navigate({ to: '/ride' })
    })

  const edit = () =>
    run(async () => {
      const target = entry.builtin ? await saveWorkout(copyOf(w), ftpW) : w
      onClose()
      await navigate({ to: '/builder', search: { id: target.id } })
    })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={w.name} description={w.description} className="w-[min(920px,calc(100vw-32px))]">
      <div className="space-y-5">
        <WorkoutChart blocks={blocks} durationS={timeline.durationS} ftpW={ftpW} height={200} title={`${w.name} profile`} />

        {w.ftpTest?.protocol === 'ramp' && (
          <div className="rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm text-ink-dim">
            The ramp keeps climbing until you can’t hold the target, then drops you into the cool-down. Most riders finish in 20–30 minutes; the numbers below assume every step, which nobody does.
          </div>
        )}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {(
            [
              ['Duration', formatDuration(stats.durationS)],
              ['TSS', stats.tss === null ? '—' : Math.round(stats.tss)],
              ['IF', stats.if?.toFixed(2) ?? '—'],
              ['NP', stats.np === null ? '—' : `${Math.round(stats.np)} W`],
              ['Average', `${Math.round(stats.avgW)} W`],
              ['Work', `${Math.round(stats.kj)} kJ`],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line bg-panel-2 px-3 py-2">
              <div className="text-[11px] text-ink-faint">{label}</div>
              <div className="tabular font-display text-lg font-semibold">{value}</div>
            </div>
          ))}
        </div>

        <div className="space-y-1.5" aria-label="Time in zones">
          {stats.zoneSeconds.map((s, i) =>
            s > 0 ? (
              <div key={i} className="flex items-center gap-3 text-xs">
                <div className="w-32 shrink-0 text-ink-dim">{POWER_ZONE_LABELS[i]}</div>
                <div className="h-2.5 flex-1 rounded-full bg-panel-3">
                  <div className="h-2.5 rounded-full" style={{ width: `${(s / totalZone) * 100}%`, background: zoneVar(i) }} />
                </div>
                <div className="tabular w-20 text-right text-ink-dim">
                  {formatDuration(s)} <span className="text-ink-faint">{Math.round((s / totalZone) * 100)}%</span>
                </div>
              </div>
            ) : null,
          )}
        </div>

        {entry.levels && <WorkoutLevelsPanel levels={entry.levels} rider={riderLevels} />}

        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-dim">
          {w.author && <span>By {w.author}</span>}
          {w.tags.map((t) => (
            <span key={t} className="rounded bg-panel-3 px-1.5 py-0.5">
              {tagLabel(t)}
            </span>
          ))}
          {w.ftpTest && <span className="text-accent">Your FTP updates automatically when the test is valid.</span>}
        </div>

        {!trainer && !riding && (
          <div className="flex items-center gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
            <AlertTriangle className="size-3.5 text-warn" /> No trainer connected: the workout will run, but nothing will control resistance.
          </div>
        )}

        {/* Ray (December 2026): the road and who's out, then keeping and sending it (Garmin beside Zwift), and Ride it with the calendar last, by itself and big */}
        <div className="space-y-3 border-t border-line pt-4">
          {!riding && <RouteCard className="bg-panel-2" />}
          {!riding && <RideWithFriendsLine className="bg-panel-2" />}
          <div className="-ml-3 flex flex-wrap items-center gap-1" data-testid="workout-more">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void edit()}>
              {entry.builtin ? <Copy className="size-4" /> : <PencilLine className="size-4" />}
              {entry.builtin ? 'Copy to builder' : 'Edit'}
            </Button>
            <AddToPlan
              disabled={busy}
              onPick={(planId) =>
                void run(async () => {
                  const plan = planId ? await addToPlan(planId, w.id) : await createPlan({ name: 'Training plan' }).then((p) => addToPlan(p.id, w.id))
                  onNotice({ tone: 'good', text: `Added ${w.name} to ${plan.name}.` })
                })
              }
            />
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const r = await exportToZwift(w, ftpW)
                  onNotice(r.error ? { tone: 'bad', text: r.error } : { tone: 'good', text: r.paths.length ? `In Zwift under Custom Workouts (${r.paths.length} account${r.paths.length > 1 ? 's' : ''}).` : 'Downloaded the .zwo file.' })
                })
              }
              title="Puts it in Zwift's Custom Workouts (~/Documents/Zwift/Workouts); in a browser, downloads the .zwo"
              data-testid="send-to-zwift"
            >
              <Send className="size-4" /> Send to Zwift
            </Button>
            <DownloadAs
              disabled={busy}
              onPick={(format) =>
                void run(async () => {
                  const path = await exportWorkout(w, format, ftpW)
                  if (path) onNotice({ tone: 'good', text: `Saved ${path}` })
                })
              }
            />
            <SendToGarmin target={garminTarget} revision={w} ftpW={ftpW} layout="inline" deletable={!entry.builtin} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="lg" className="px-8 shadow-lg shadow-accent/25 ring-2 ring-accent/30 ring-offset-2 ring-offset-panel" disabled={busy || riding} onClick={() => void ride()} title={riding ? 'Finish the ride in progress first' : undefined} data-testid="ride-workout">
              <Bike className="size-5" /> Ride it
            </Button>
            <Input type="date" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} aria-label="Day to ride it" className="h-10 w-44" data-testid="schedule-date" />
            <Button
              disabled={busy || !isDateKey(scheduleDate)}
              onClick={() =>
                void run(async () => {
                  await scheduleWorkout(scheduleDate, { id: w.id, name: w.name })
                  onNotice({ tone: 'good', text: `Planned ${w.name} for ${SCHEDULE_DAY.format(dateKeyToMs(scheduleDate))}. It's on your Calendar.` })
                  onClose()
                })
              }
              data-testid="schedule-workout"
            >
              <CalendarPlus className="size-4" /> Add to calendar
            </Button>
            <div className="ml-auto flex items-center gap-1">
              <Button size="icon" variant="ghost" aria-pressed={entry.favorite} aria-label={entry.favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => void setFavorite(entry, !entry.favorite)}>
                <Star className={entry.favorite ? 'size-4 fill-current text-warn' : 'size-4'} />
              </Button>
              {!entry.builtin && (
                <Button size="icon" variant="ghost" className="hover:text-bad" aria-label="Delete workout" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
        {confirmDelete && (
          <div className="flex items-center justify-between rounded-xl border border-bad/40 bg-bad/10 px-4 py-2 text-sm">
            Delete “{w.name}” from your library? Rides you did with it keep their copy.
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() =>
                  void run(async () => {
                    await deleteWorkout(w.id)
                    // its Garmin copy goes after, without holding the dialog up
                    void removeLibraryFromGarmin(w.id)
                    onClose()
                  })
                }
              >
                Delete
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}

const MENU = 'z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-56 overflow-y-auto rounded-xl border border-line-strong bg-panel p-1 shadow-xl'
const ITEM = 'flex cursor-pointer select-none flex-col gap-0.5 rounded-lg px-3 py-2 text-sm font-semibold text-ink outline-none data-[highlighted]:bg-panel-2'

/** Adds the workout at the end of one of the rider's plans (or a new "Training plan"). */
function AddToPlan({ disabled, onPick }: { disabled: boolean; onPick: (planId: string | null) => void }) {
  const plans = useLiveQuery(() => listPlans(), []) ?? []
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="ghost" disabled={disabled} data-testid="add-to-plan">
          <ListPlus className="size-4" /> Add to plan <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={MENU}>
          {plans.map((p) => (
            <DropdownMenu.Item key={p.id} className={ITEM} onSelect={() => onPick(p.id)}>
              {p.name}
            </DropdownMenu.Item>
          ))}
          {plans.length > 0 && <DropdownMenu.Separator className="my-1 h-px bg-line" />}
          <DropdownMenu.Item className={ITEM} onSelect={() => onPick(null)} data-testid="add-to-new-plan">
            New plan: Training plan
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** Downloads the workout as a file in one of the formats, each with what it's for. */
function DownloadAs({ disabled, onPick }: { disabled: boolean; onPick: (format: ExportFormat) => void }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="ghost" disabled={disabled} data-testid="download-workout">
          <Download className="size-4" /> Download <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={MENU}>
          {EXPORT_FORMATS.map((f) => (
            <DropdownMenu.Item key={f.id} className={ITEM} onSelect={() => onPick(f.id)} data-testid={`download-${f.id}`}>
              {f.label}
              <span className="text-xs font-normal text-ink-dim">{f.hint}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
