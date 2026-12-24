// Hogbucks in the year in review: what the rider earned that year (the meter's
// year), the zone it paid most time in, bolts survived, boars escaped, and the
// dumbest thing they bought. The database works it out (hogbucks_social_year),
// a friend's only while they show their meter, never a balance and never a
// secret item. The rider's own is a card on the year page with the gold piggy
// bank; a friend's is a row on the year card on their profile.
import { PIGGY_BANK } from '@core/hogbucks/board-art'
import { ZONE_SHORT } from '@core/hogbucks/rates'
import { hogbucks } from '@core/hogbucks/ranks'
import { dumbestBuy, topZone, yearHasHogbucks, type Dumbest } from '@core/hogbucks/social'
import { daresShown } from '../../hogbucks/dares-shown'
import { useHogYear } from '../../hogbucks/social'
import { HogAmount, HogCoin, PixelArt } from './HogCoin'
import { hrZoneVar } from '../../ui/zones'

const hours = (s: number) => (s >= 36_000 ? Math.round(s / 3600).toLocaleString('en-US') : String(Math.round(s / 360) / 10))

function dumbName(d: Dumbest): string {
  return d.kind === 'burn' ? 'The burn pile' : d.n > 1 ? `${d.name} × ${d.n}` : d.name
}

/** The rider's own Hogbucks year, a card on the year in review. Nothing moves, so there's nothing for Reduce Motion to stop. */
export function WrappedHogbucks({ userId, year }: { userId: string | null; year: number }) {
  const y = useHogYear(userId, year)
  if (!y || !yearHasHogbucks(y)) return null
  const top = topZone(y.zoneS)
  const total = y.zoneS.reduce((a, b) => a + b, 0)
  const dumb = dumbestBuy(y)
  return (
    <section className="rounded-2xl border border-line bg-panel px-5 py-5 md:col-span-2 md:px-6 md:py-6" aria-label="Hogbucks" data-testid="wrapped-hogbucks">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="eyebrow text-ink-faint">Hogbucks</div>
          <h2 className="mt-1 font-display text-lg font-semibold">Earned the hard way</h2>
          <div className="mt-2 flex items-baseline gap-2">
            <HogCoin className="size-10 self-center md:size-12" />
            <span className="tabular font-display text-5xl font-bold leading-none tracking-tight md:text-6xl">{hogbucks(y.earned)}</span>
          </div>
          <p className="mt-3 text-sm text-ink-dim">Every one of them from minutes trained. Spending never touches it.</p>
        </div>
        <PixelArt px={PIGGY_BANK} size={112} className="hidden sm:block" title="A gold piggy bank" />
      </div>

      {top && (
        <div className="mt-5">
          <div className="flex h-2 overflow-hidden rounded-full bg-panel-3" role="img" aria-label={y.zoneS.map((s, i) => (s >= 60 ? `${ZONE_SHORT[i]} ${hours(s)} h` : '')).filter(Boolean).join(', ')}>
            {y.zoneS.map((s, i) => (s > 0 ? <div key={i} style={{ width: `${(s / total) * 100}%`, background: hrZoneVar(i) }} /> : null))}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-faint">
            {y.zoneS.map((s, i) => (s >= 360 ? <span key={i} className={i === top.index ? 'font-semibold text-ink' : undefined}>{`${ZONE_SHORT[i]} ${hours(s)} h`}</span> : null))}
          </div>
        </div>
      )}

      <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
        {top && <Mini label="Top zone" value={top.name} note={`${Math.round(top.share * 100)} % of your paid time`} />}
        {daresShown() && y.bolts !== null && <Mini label="Bolts survived" value={y.bolts.toLocaleString('en-US')} />}
        {daresShown() && y.boars !== null && <Mini label="Boars escaped" value={y.boars.toLocaleString('en-US')} />}
        {y.burned > 0 && <Mini label="Burned" value={hogbucks(y.burned)} />}
      </dl>

      {dumb && (
        <div className="mt-5 border-t border-line pt-4" data-testid="wrapped-dumbest">
          <div className="eyebrow text-ink-faint">The dumbest thing you bought</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <span className="font-display text-2xl font-bold leading-tight">{dumbName(dumb)}</span>
            <HogAmount n={dumb.spent} className="text-lg text-ink-dim" />
          </div>
          <p className="mt-1 text-sm text-ink-dim">{dumb.line}</p>
        </div>
      )}
    </section>
  )
}

function Mini({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="eyebrow text-ink-faint">{label}</dt>
      <dd className="tabular mt-0.5 font-display text-2xl font-bold">{value}</dd>
      {note && <dd className="text-xs text-ink-faint">{note}</dd>}
    </div>
  )
}

/** A rider's Hogbucks year as a row on their year card (a friend's only while they show their meter). */
export function WrappedHogbucksRow({ userId, year, mine }: { userId: string; year: number; mine: boolean }) {
  const y = useHogYear(userId, year)
  if (!y || !yearHasHogbucks(y)) return null
  const top = topZone(y.zoneS)
  const dumb = dumbestBuy(y)
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-3 text-sm sm:grid-cols-4" data-testid="wrapped-hogbucks-row">
      <Fact label="Hogbucks earned">
        <HogAmount n={y.earned} />
      </Fact>
      {top && <Fact label="Top zone">{top.name}</Fact>}
      {daresShown() && y.boars !== null && (
        <Fact label="Boars escaped">
          <span className="tabular">{y.boars.toLocaleString('en-US')}</span>
        </Fact>
      )}
      {daresShown() && y.bolts !== null && (
        <Fact label="Bolts survived">
          <span className="tabular">{y.bolts.toLocaleString('en-US')}</span>
        </Fact>
      )}
      {dumb && <Fact label={mine ? 'Dumbest buy' : 'Their dumbest buy'}>{dumbName(dumb)}</Fact>}
    </dl>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow text-ink-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-ink">{children}</dd>
    </div>
  )
}
