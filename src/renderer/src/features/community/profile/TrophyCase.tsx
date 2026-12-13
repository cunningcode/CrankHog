// The trophy case: a rider's awards as pixel-art medals. A friend's shows what
// they've earned; your own also shows what's still to come (locked medals,
// how far you are, the secret ones as question marks) and lets you pin three
// to the front.
import { useState, type ReactNode } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { FAMILIES, TIER_NAMES, awardDef, awardTitle, medalTier, type AwardDef } from '@core/awards/catalog'
import type { AwardStatus, EarnedAward } from '@core/awards/evaluate'
import { cleanText } from '@core/community/filter'
import type { UnitSystem } from '@core/units'
import { useCourseOutline } from '../../../community/course-outline'
import { CATALOGUE } from '../../../journeys/catalogue'
import { useSettings } from '../../../stores/settings'
import { Button } from '../../../ui/Button'
import { Card, CardBody, CardHeader } from '../../../ui/Card'
import { cn } from '../../../ui/cn'
import { Medal } from '../Medal'
import { amountOf } from '../metric'
import { useReducedMotion } from '../../../ui/use-reduced-motion'

/** One medal in the case: earned (with its tier), or locked. */
interface Slot {
  def: AwardDef
  tier: number
  at: number | null
  label?: string
  progress: { value: number; target: number } | null
}

/**
 * What a friend's card calls an award: a journey's name from this build's catalogue, never the card's copy (a rider
 * can't put words on a friend's screen that way); the card's label, masked, only for a journey this build doesn't have.
 */
function earnedLabel(e: EarnedAward): string | undefined {
  const journey = /^journey:(.+)$/.exec(e.id)?.[1]
  const known = journey ? CATALOGUE.find((c) => c.id === journey)?.name : undefined
  return known ?? (e.label ? cleanText(e.label) : undefined)
}

const fromEarned = (e: EarnedAward): Slot | null => {
  const label = earnedLabel(e)
  const def = awardDef(e.id, label)
  return def ? { def, tier: e.tier, at: e.at, ...(label ? { label } : {}), progress: null } : null
}

const fromStatus = (s: AwardStatus): Slot => ({ def: s.def, tier: s.tier, at: s.at, ...(s.label ? { label: s.label } : {}), progress: s.progress })

function MedalFor({ slot, size, locked }: { slot: Slot; size: number; locked: boolean }) {
  const courseId = slot.def.id.startsWith('journey:') ? slot.def.id.slice('journey:'.length) : null
  const outline = useCourseOutline(courseId)
  const secret = locked && slot.def.secret
  return (
    <Medal
      motif={secret ? 'question' : slot.def.motif}
      tier={medalTier(slot.def, Math.max(1, slot.tier))}
      locked={locked}
      {...(outline ? { outline } : {})}
      size={size}
    />
  )
}

function Detail({ slot, units, mine, pinned, onPin }: { slot: Slot; units: UnitSystem; mine: boolean; pinned: boolean; onPin?: (on: boolean) => void }) {
  const locked = slot.tier === 0
  const secret = locked && slot.def.secret
  const title = secret ? 'A secret' : awardTitle(slot.def, Math.max(1, slot.tier))
  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-panel-2 p-4" data-testid="award-detail">
      <MedalFor slot={slot} size={72} locked={locked} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-display text-lg font-bold">{title}</div>
        <p className="text-ink-dim">{secret ? slot.def.hint : slot.def.description}</p>
        {slot.def.tiers && (
          <p className="mt-1 text-xs text-ink-faint">
            {slot.def.tiers.map((t, i) => `${TIER_NAMES[(i + 1) as 1 | 2 | 3 | 4]} ${amountOf(slot.def.unit, t, units)}`).join(' · ')}
          </p>
        )}
        {!locked && slot.at !== null && (
          <p className="mt-1 text-xs text-ink-faint">
            {slot.def.tiers ? `${TIER_NAMES[medalTier(slot.def, slot.tier)]}, ` : ''}earned {new Date(slot.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        )}
        {mine && slot.progress && !secret && (
          <p className="mt-1 text-xs text-ink-faint">
            {slot.def.unit ? `${amountOf(slot.def.unit, slot.progress.value, units)} of ${amountOf(slot.def.unit, slot.progress.target, units)}` : `${Math.round(slot.progress.value)} of ${Math.round(slot.progress.target)}`} for the next step
          </p>
        )}
        {mine && slot.def.fromNow && locked && <p className="mt-1 text-xs text-ink-faint">CrankHog started noticing this in December 2026, so rides before then don’t count.</p>}
      </div>
      {mine && !locked && onPin && (
        <Button size="sm" variant="ghost" onClick={() => onPin(!pinned)} aria-pressed={pinned}>
          {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />} {pinned ? 'Unpin' : 'Pin'}
        </Button>
      )}
    </div>
  )
}

/**
 * The trophy case. `earned` is a friend's (from their card); `statuses` is your
 * own (with locked medals and progress). Pinned awards come first.
 */
export function TrophyCase({
  earned,
  statuses,
  pinned,
  onPin,
  name,
  shelf,
}: {
  earned?: readonly EarnedAward[]
  statuses?: readonly AwardStatus[]
  pinned: readonly string[]
  /** Your own case only: pin or unpin an award. */
  onPin?: (id: string, on: boolean) => void
  name: string
  /** What the Hogbucks shop put in the case (the golden toilet, a statue, a named star and hill), at the front. */
  shelf?: ReactNode
}) {
  const units = useSettings((s) => s.units)
  const mine = !!statuses
  const slots: Slot[] = statuses ? statuses.map(fromStatus) : (earned ?? []).map(fromEarned).filter((s): s is Slot => s !== null)
  const held = slots.filter((s) => s.tier > 0)
  const [open, setOpen] = useState<string | null>(null)
  const [showLocked, setShowLocked] = useState(false)
  const [allMonths, setAllMonths] = useState(false)
  const front = pinned.map((id) => held.find((s) => s.def.id === id)).filter((s): s is Slot => !!s)
  const shown = mine && showLocked ? slots : held
  const selected = slots.find((s) => s.def.id === open) ?? null
  const total = mine ? slots.filter((s) => !s.def.id.includes(':')).length : null

  return (
    <Card id="trophy-case">
      <CardHeader
        title="Trophy case"
        subtitle={mine ? `${held.length} earned of ${total} (plus a medal for every journey and challenge)` : `${held.length} ${held.length === 1 ? 'award' : 'awards'}`}
        actions={
          mine ? (
            <Button size="sm" variant="ghost" onClick={() => setShowLocked((v) => !v)} aria-pressed={showLocked}>
              {showLocked ? 'Earned only' : 'Show what’s left'}
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-5">
        {shelf}
        {front.length > 0 && (
          <div className="flex flex-wrap gap-6">
            {front.map((s) => (
              <button key={s.def.id} type="button" onClick={() => setOpen(open === s.def.id ? null : s.def.id)} className="flex w-28 flex-col items-center gap-1 text-center" data-testid="pinned-award">
                <MedalFor slot={s} size={88} locked={false} />
                <span className="text-xs font-semibold">{awardTitle(s.def, s.tier)}</span>
              </button>
            ))}
          </div>
        )}
        {held.length === 0 && !showLocked && (
          <p className="text-sm text-ink-dim">{mine ? 'Nothing yet. Your first ride earns your first medal.' : `${name} hasn’t earned an award yet.`}</p>
        )}
        {FAMILIES.map((f) => {
          const all = shown.filter((s) => s.def.family === f.id)
          // a medal a month adds up: the newest six show until the rider asks for the rest
          const months = all.filter((s) => s.def.id.startsWith('challenge:')).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
          const hidden = !allMonths && months.length > 6 ? new Set(months.slice(6).map((s) => s.def.id)) : new Set<string>()
          const inFamily = all.filter((s) => !hidden.has(s.def.id))
          if (inFamily.length === 0) return null
          return (
            <section key={f.id}>
              <div className="eyebrow mb-2">{f.label}</div>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2">
                {inFamily.map((s) => {
                  const locked = s.tier === 0
                  const label = locked && s.def.secret ? 'A secret' : awardTitle(s.def, Math.max(1, s.tier))
                  return (
                    <li key={s.def.id}>
                      <button
                        type="button"
                        onClick={() => setOpen(open === s.def.id ? null : s.def.id)}
                        className={cn('flex w-full flex-col items-center gap-1 rounded-lg p-1.5 text-center hover:bg-panel-2', open === s.def.id && 'bg-panel-3')}
                        aria-label={label}
                        aria-expanded={open === s.def.id}
                        data-testid={locked ? 'award-locked' : 'award'}
                      >
                        <MedalFor slot={s} size={48} locked={locked} />
                        <span className={cn('line-clamp-2 text-[11px] leading-tight', locked ? 'text-ink-faint' : 'text-ink-dim')}>{label}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {months.length > 6 && (
                <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAllMonths((v) => !v)}>
                  {allMonths ? 'Fewer monthly medals' : `All ${months.length} monthly challenge medals`}
                </Button>
              )}
            </section>
          )
        })}
        {selected && <Detail slot={selected} units={units} mine={mine} pinned={pinned.includes(selected.def.id)} {...(onPin ? { onPin: (on: boolean) => onPin(selected.def.id, on) } : {})} />}
      </CardBody>
    </Card>
  )
}

/**
 * The medals at the front, small, for the profile's header: the ones pinned, or the three newest when none are. A click
 * goes down to the trophy case.
 */
export function FrontMedals({ earned, statuses, pinned }: { earned?: readonly EarnedAward[]; statuses?: readonly AwardStatus[]; pinned: readonly string[] }) {
  const reduced = useReducedMotion()
  const slots: Slot[] = statuses ? statuses.map(fromStatus) : (earned ?? []).map(fromEarned).filter((s): s is Slot => s !== null)
  const held = slots.filter((s) => s.tier > 0)
  const front = pinned.map((id) => held.find((s) => s.def.id === id)).filter((s): s is Slot => !!s)
  const shown = front.length > 0 ? front : [...held].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 3)
  if (shown.length === 0) return null
  return (
    <div data-testid="front-medals">
      <div className="eyebrow">{front.length > 0 ? 'Pinned medals' : 'Newest medals'}</div>
      <div className="mt-1 flex flex-wrap gap-3">
        {shown.map((s) => (
          <a
            key={s.def.id}
            href="#trophy-case"
            className="flex w-20 flex-col items-center gap-0.5 text-center hover:text-accent"
            onClick={(e) => {
              e.preventDefault()
              // straight there when the Mac asks for less motion
              document.getElementById('trophy-case')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })
            }}
          >
            <MedalFor slot={s} size={48} locked={false} />
            <span className="text-[11px] font-semibold leading-tight">{awardTitle(s.def, s.tier)}</span>
          </a>
        ))}
      </div>
    </div>
  )
}
