// The admin page (/admin; crankhog.app/admin opens it): how riders use CrankHog, from the usage stats
// (supabase/migrations/*_usage_stats.sql, *_usage_admin.sql). Only accounts in usage_admins get a report; anyone else,
// signed in or not, sees a line saying so. Not in the sidebar: it's reached by its link.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import {
  choices,
  countCatalogue,
  courseLabel,
  dailySeries,
  dareStatusLabel,
  dareSummary,
  eventLabel,
  hogbucksByKind,
  hogbucksFlow,
  latestVersions,
  ledgerLabel,
  pct,
  platformLabel,
  propCounts,
  screenLabel,
  serviceLabel,
  valueLabel,
  viewLabel,
  wornBySlot,
  type UsageReport,
} from '@core/usage/report'
import { FLAT_COURSES, NO_FLAT_COURSE, flatCourse } from '@core/journeys/flat-courses'
import { SHELVES, shopItem } from '@core/hogbucks/shop'
import { WATCH_SENDS } from '@core/hogbucks/watch-sends'
import { DARES } from '@core/hogbucks/dares'
import { BOARS } from '@core/hogbucks/boars'
import { itemById, SLOTS } from '@core/wardrobe'
import type { CommunityOp } from '@shared/ipc/contract'
import { useCloud } from '../../cloud/runtime'
import { coachPackOrNull } from '../../coach/custom'
import { SECRET_COACHES } from '../../coach/available'
import { CATALOGUE } from '../../journeys/catalogue'
import { bridge } from '../../platform/bridge'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { MetricTile } from '../../ui/MetricTile'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { Columns, Legend, RankBars, SplitBar } from './charts'
import { SERIES } from './series'

async function call<T>(op: CommunityOp): Promise<T> {
  const r = await bridge().invoke('community', op)
  if (!r.ok) throw new Error(r.error ?? 'The cloud refused that.')
  return r.data as T
}

const PLATFORMS = ['mac', 'web', 'iphone'] as const
/** A platform keeps its colour whatever else is shown (colour follows the entity). */
const PLATFORM_COLOR: Record<string, string> = { mac: SERIES[0], web: SERIES[1], iphone: SERIES[2] }

const fmt = (v: number) => v.toLocaleString()
/** Behind a secret (the shop's secret rider, the SPQR set): never named here, where a screenshot could carry it. */
const isSecret = (id: string): boolean => {
  const shop = shopItem(id)
  const worn = itemById(id) ?? (shop?.wardrobe ? itemById(shop.wardrobe) : undefined)
  return !!shop?.secret || !!(worn && ('secret' in worn ? worn.secret : false)) || worn?.unlock.kind === 'secret' || worn?.unlock.kind === 'mission'
}
/** An item's name: the shop's, a watcher's send's, a dare's or a boar's, a wardrobe item's, else its id. */
const itemName = (id: string) =>
  isSecret(id)
    ? 'A secret item'
    : (shopItem(id)?.name ?? WATCH_SENDS.find((x) => x.id === id)?.name ?? DARES.find((x) => x.id === id)?.name ?? BOARS.find((x) => x.id === id)?.name ?? itemById(id)?.name ?? id)
/** A tile's number with thousands marked; missing stays missing. */
const num = (v: number | null) => (v === null ? null : fmt(v))
/** Rows of items (`id`, the item's) with everything behind a secret folded into one "Secret items" row, so no secret is named or told apart. */
function foldSecrets(rows: readonly { id: string; key: string; label: string; value: number; sub?: string }[]): { key: string; label: string; value: number; sub?: string }[] {
  const out: { key: string; label: string; value: number; sub?: string }[] = rows.filter((r) => !isSecret(r.id)).map(({ id: _id, ...r }) => r)
  const secret = rows.filter((r) => isSecret(r.id)).reduce((a, r) => a + r.value, 0)
  if (secret > 0) out.push({ key: 'secret-items', label: 'Secret items', value: secret })
  return out.sort((a, b) => b.value - a.value)
}
const coachName = (id: string) => (id === 'custom' ? 'Their own coach' : Object.hasOwn(SECRET_COACHES, id) ? 'A secret coach' : (coachPackOrNull(id)?.meta.name ?? id))
const journeyName = (id: string) => CATALOGUE.find((j) => j.id === id)?.name ?? id
const flatName = (id: string) => (id === NO_FLAT_COURSE ? 'No map' : (flatCourse(id)?.name ?? id))
/** A choice's value in words: the names of what CrankHog ships, else what core makes of it. */
const choiceValue = (name: string, key: string, value: string): string => {
  if (key === 'coach') return coachName(value)
  if (key === 'journey') return journeyName(value)
  if (key === 'flat') return flatName(value)
  if (key === 'item') return itemName(value)
  if (key === 'slot') return slotName(value)
  // the hidden missions are never named here, where a screenshot could carry one
  if (key === 'mission') return 'A hidden mission'
  return valueLabel(name, key, value)
}
const slotName = (slot: string) => {
  const w = slot.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return w[0]!.toUpperCase() + w.slice(1)
}
const shortDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'not-admin' } | { kind: 'ready'; report: UsageReport }

export function AdminPage() {
  const status = useCloud((s) => s.status)
  // another account, or signing out, starts the screen afresh: a previous admin's report never stays on screen
  return <AdminScreen key={status.signedIn ? `in:${status.email ?? ''}` : 'out'} />
}

function AdminScreen() {
  const status = useCloud((s) => s.status)
  const navigate = useNavigate()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)

  const [asked, setAsked] = useState(0)

  // signing in (or as someone else), or Refresh, reads the report afresh
  useEffect(() => {
    if (!status.signedIn) return
    let current = true
    call<UsageReport | null>({ op: 'usageReport' }).then(
      (report) => {
        if (!current) return
        setState(report ? { kind: 'ready', report } : { kind: 'not-admin' })
        setBusy(false)
      },
      (e: unknown) => {
        if (!current) return
        setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
        setBusy(false)
      },
    )
    return () => {
      current = false
    }
  }, [status.signedIn, asked])

  const reload = () => {
    setBusy(true)
    setAsked((n) => n + 1)
  }

  const refresh = (
    <Button size="sm" variant="secondary" disabled={busy || !status.signedIn} onClick={reload}>
      <RefreshCw className={busy ? 'size-3.5 animate-spin' : 'size-3.5'} /> Refresh
    </Button>
  )

  if (!status.available || !status.signedIn) {
    return (
      <Shell subtitle="How riders use CrankHog." actions={null}>
        <Notice>
          <p>Sign in with an admin account to see this page.</p>
          {status.available && (
            <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })}>
              Sign in
            </Button>
          )}
        </Notice>
      </Shell>
    )
  }
  if (state.kind === 'loading') return <Shell subtitle="Loading the numbers…" actions={refresh} />
  if (state.kind === 'not-admin') {
    return (
      <Shell subtitle="How riders use CrankHog." actions={null}>
        <Notice>
          <p>This page is for CrankHog’s admins, and {status.email ?? 'this account'} isn’t one.</p>
        </Notice>
      </Shell>
    )
  }
  if (state.kind === 'error') {
    return (
      <Shell subtitle="How riders use CrankHog." actions={refresh}>
        <Notice>
          <p>Couldn’t get the numbers: {state.message}</p>
        </Notice>
      </Shell>
    )
  }
  return <Report report={state.report} actions={refresh} />
}

function Shell({ subtitle, actions, children }: { subtitle: string; actions: ReactNode; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 md:px-8" data-testid="admin-page">
      <PageHeader title="Admin" subtitle={subtitle} actions={actions} />
      {children}
    </div>
  )
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardBody className="flex flex-wrap items-center gap-3 pt-5 text-sm text-ink-dim">
        <ShieldAlert className="size-4 text-ink-faint" aria-hidden />
        {children}
      </CardBody>
    </Card>
  )
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {subtitle && <p className="mt-0.5 text-sm text-ink-dim">{subtitle}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  )
}

function Panel({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} actions={actions} />
      <CardBody>{children}</CardBody>
    </Card>
  )
}

function Tiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">{children}</div>
}

function Table({ head, rows, empty = 'Nothing yet.' }: { head: readonly string[]; rows: readonly (readonly ReactNode[])[]; empty?: string }) {
  if (rows.length === 0) return <p className="py-2 text-sm text-ink-faint">{empty}</p>
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="border-b border-line text-left">
            {head.map((h, i) => (
              <th key={h} className={`eyebrow px-1 pb-2 font-normal text-ink-faint ${i > 0 ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line/60 last:border-0 hover:bg-panel-2">
              {r.map((c, j) => (
                <td key={j} className={`px-1 py-1.5 ${j > 0 ? 'text-right font-display tabular-nums' : 'text-ink-dim'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Ranked bars, the first few with the rest a press away, so a long list is never quietly cut short. */
function LongBars({ rows, first, unit, empty }: { rows: Parameters<typeof RankBars>[0]['rows']; first: number; unit?: string; empty?: string }) {
  const [all, setAll] = useState(false)
  return (
    <>
      <RankBars rows={all ? rows : rows.slice(0, first)} unit={unit} empty={empty} />
      {rows.length > first && (
        <Button size="sm" variant="ghost" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${fmt(rows.length)}`}
        </Button>
      )}
    </>
  )
}

function Report({ report: r, actions }: { report: UsageReport; actions: ReactNode }) {
  const [range, setRange] = useState<'30' | '60'>('30')
  const o = r.overview
  const days = useMemo(() => dailySeries(r.daily, Number(range), r.at), [r.daily, range, r.at])
  const latest = useMemo(() => latestVersions(r.versions), [r.versions])
  const flow = useMemo(() => hogbucksFlow(r.hogbucksWeekly), [r.hogbucksWeekly])
  const kinds = useMemo(() => hogbucksByKind(r.hogbucksWeekly), [r.hogbucksWeekly])
  const dares = useMemo(() => dareSummary(r.dares), [r.dares])
  const slots = useMemo(() => wornBySlot(r.worn), [r.worn])
  const updated = new Date(r.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  const watch30 = r.watch.slice(0, 5)

  return (
    <Shell subtitle={`How riders use CrankHog. Updated ${updated}.`} actions={actions}>
      <Section title="Riders" subtitle="App events count from when usage stats went live; Hogbucks, the shop, dares and outfits go back to their start.">
        <Tiles>
          <MetricTile size="md" label="Riders" value={num(o.riders)} sub={`Of ${fmt(o.accounts)} accounts · ${fmt(o.new30d)} new in 30 days`} />
          <MetricTile size="md" label="Active today" value={num(o.active1d)} sub={pctSub(o.active1d, o.riders)} />
          <MetricTile size="md" label="Active 7 days" value={num(o.active7d)} sub={pctSub(o.active7d, o.riders)} />
          <MetricTile size="md" label="Active 30 days" value={num(o.active30d)} sub={pctSub(o.active30d, o.riders)} />
          <MetricTile size="md" label="Not counted" value={num(r.notCounted)} sub="Switched off, or on an app without the switch" />
        </Tiles>
        <Panel
          title="Riders each day"
          subtitle="Riders who used the app, by platform (UTC days)."
          actions={
            <Segmented<'30' | '60'>
              value={range}
              onChange={setRange}
              ariaLabel="Days shown"
              options={[
                { value: '30', label: '30 days' },
                { value: '60', label: '60 days' },
              ]}
            />
          }
        >
          <div className="space-y-3">
            <Legend items={PLATFORMS.map((p) => ({ label: platformLabel(p), color: PLATFORM_COLOR[p]! }))} />
            <Columns
              ariaLabel="Riders each day by platform"
              rows={days.map((d) => ({ label: shortDay(d.day), values: [d.mac, d.web, d.iphone] }))}
              series={PLATFORMS.map((p) => ({ label: platformLabel(p), color: PLATFORM_COLOR[p]! }))}
              tickEvery={range === '30' ? 5 : 10}
            />
          </div>
        </Panel>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Versions" subtitle="The version each rider last used, per platform, over 30 days.">
            <Table
              head={['Platform', 'Version', 'Riders']}
              rows={r.versions.map((v) => [
                platformLabel(v.platform),
                <span key="v">
                  {v.version ?? 'Unknown'}
                  {v.version && latest.get(v.platform) === v.version && <span className="ml-2 rounded bg-panel-3 px-1.5 py-0.5 font-sans text-[10px] text-ink-dim">Newest</span>}
                </span>,
                fmt(v.riders),
              ])}
            />
          </Panel>
          <Panel title="Sittings" subtitle="One launch of the app, first event to last, over 30 days.">
            <Table
              head={['Platform', 'Sittings', 'Typical', 'Long (90th)', 'Screens each']}
              rows={r.sittings.map((x) => [platformLabel(x.platform), fmt(x.sittings), minutes(x.medianMinutes), minutes(x.p90Minutes), x.avgScreens === null ? '—' : x.avgScreens.toFixed(1)])}
            />
          </Panel>
        </div>
      </Section>

      <Section title="Where riders go" subtitle="Screens and tabs opened, by riders in the last 30 days.">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Screens">
            <LongBars
              first={20}
              rows={r.screens.map((s) => ({
                key: `${s.screen}?${s.tab ?? ''}`,
                label: screenLabel(s.screen, s.tab),
                value: s.riders30d,
                sub: `${fmt(s.visits30d)} visits in 30 days · ${fmt(s.riders7d)} riders, ${fmt(s.visits7d)} visits in 7`,
              }))}
              unit="riders"
            />
          </Panel>
          <Panel title="What riders do" subtitle="Every event, from the apps and the database.">
            <Table head={['Event', 'Riders 7d', 'Times 7d', 'Riders 30d', 'Times 30d']} rows={r.events.map((e) => [eventLabel(e.name), fmt(e.riders7d), fmt(e.events7d), fmt(e.riders30d), fmt(e.events30d)])} />
          </Panel>
        </div>
      </Section>

      <Section title="Riding" subtitle="Rides started in the last 30 days.">
        <Tiles>
          <MetricTile size="md" label="Saved" value={num(r.rides.rides)} sub="Real rides saved, 30 days" />
          <MetricTile size="md" label="Typical ride" value={num(r.rides.medianMinutes === null ? null : Math.round(r.rides.medianMinutes))} unit="min" />
          <MetricTile size="md" label="Long ride (90th)" value={num(r.rides.p90Minutes === null ? null : Math.round(r.rides.p90Minutes))} unit="min" />
          <MetricTile size="md" label="Coach messages" value={num(r.events.find((e) => e.name === 'coach.chat')?.events30d ?? 0)} sub="30 days" />
        </Tiles>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Ride view at the start">
            <SplitBar parts={propCounts(r.props, 'ride.start', 'view').map((p) => ({ label: viewLabel(p.value), value: p.events }))} />
          </Panel>
          <Panel title="What kind of ride">
            <div className="eyebrow mb-2 text-ink-faint">Workout or free ride</div>
            <SplitBar parts={propCounts(r.props, 'ride.start', 'workout').map((p) => ({ label: p.value === 'true' ? 'Workout' : 'Free ride', value: p.events }))} />
            <div className="eyebrow mb-2 mt-5 text-ink-faint">Where</div>
            <div>
              <SplitBar parts={courseParts(r)} empty="No rides yet." />
            </div>
          </Panel>
          <Panel title="Journeys ridden">
            <LongBars first={12} rows={rideCounts(r, 'journey', CATALOGUE.map((j) => j.id), journeyName)} unit="rides" />
          </Panel>
          <Panel title="Flat courses ridden" subtitle="Every course there is, on Flat rides. Counted only on versions that say which.">
            <LongBars first={12} rows={rideCounts(r, 'flat', FLAT_COURSES.map((c) => c.id), flatName)} unit="rides" />
          </Panel>
        </div>
      </Section>

      <Favourites report={r} slots={slots} />

      <Section title="Connections and choices" subtitle="What riders connect, and everything the app’s events say they picked. New ones show up here by themselves.">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Connected now" subtitle="From riders’ accounts. Strava and intervals.icu on a Mac keep their keys there, so only new ones count, under Services connected.">
            <RankBars
              rows={r.connections.map((c) => ({ key: c.service, label: serviceLabel(c.service), value: c.riders, sub: c.new30d === null ? undefined : `${fmt(c.new30d)} new in 30 days` }))}
              unit="riders"
              empty="Nothing yet: the database needs its newest usage stats migration."
            />
          </Panel>
          <Choices report={r} />
        </div>
      </Section>

      <Section title="Hogbucks" subtitle="From the ledger itself, back to the start.">
        <Tiles>
          <MetricTile size="md" label="Earned, 30 days" value={num(r.hogbucks30d.earned)} />
          <MetricTile size="md" label="Spent, 30 days" value={num(r.hogbucks30d.spent)} sub={pctSub(r.hogbucks30d.spent, r.hogbucks30d.earned, 'of earned')} />
          <MetricTile size="md" label="In piggy banks" value={num(r.hogbucks30d.inBank)} />
          <MetricTile size="md" label="Wallets" value={num(o.wallets)} sub={pctSub(o.wallets, o.riders)} />
          <MetricTile size="md" label="Spenders, 30 days" value={num(o.spenders30d)} sub={pctSub(o.spenders30d, o.wallets, 'of wallets')} />
          <MetricTile size="md" label="Items owned" value={num(o.itemsOwned)} />
        </Tiles>
        <Panel title="In and out each week" subtitle="Everything into piggy banks, and everything out (spent, staked, taken back).">
          <div className="space-y-3">
            <Legend
              items={[
                { label: 'In', color: SERIES[0] },
                { label: 'Out', color: SERIES[1] },
              ]}
            />
            <Columns
              ariaLabel="Hogbucks in and out each week"
              stacked={false}
              rows={flow.map((w) => ({ label: shortDay(w.week), values: [w.in, w.out] }))}
              series={[
                { label: 'In', color: SERIES[0] },
                { label: 'Out', color: SERIES[1] },
              ]}
            />
          </div>
        </Panel>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Spent on" subtitle="Each item, by Hogbucks spent: the shop, gifts and pranks, dare stakes.">
            <RankBars
              rows={foldSecrets(
                r.spending.map((x) => ({
                  id: x.item,
                  key: `${x.item}:${x.kind}`,
                  label: `${itemName(x.item)}${x.kind !== 'buy' ? ` (${ledgerLabel(x.kind).toLowerCase()})` : ''}`,
                  value: x.hogbucks,
                  sub: `${fmt(x.times)} times by ${fmt(x.riders)} riders · ${fmt(x.times30d)} in 30 days`,
                })),
              ).slice(0, 15)}
              color="var(--color-gold)"
            />
          </Panel>
          <Panel title="Every kind of entry" subtitle="The last 12 weeks.">
            <Table head={['Kind', 'Hogbucks', 'Entries', 'Riders (a week)']} rows={kinds.map((k) => [ledgerLabel(k.kind), fmt(k.hogbucks), fmt(k.entries), fmt(k.riders)])} />
          </Panel>
        </div>
      </Section>

      <Section title="Shop and wardrobe">
        <Panel title="Shop items" subtitle="Owned now, bought ever, and riders who opened each in the shop in 30 days.">
          <Table
            head={['Item', 'Price', 'Owners now', 'Buys ever', 'Riders who looked (30d)']}
            rows={shopRows(r.shop)}
            empty="Nobody has bought or looked at anything yet."
          />
        </Panel>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Tried on" subtitle="Things put on in the wardrobe, 30 days.">
            <LongBars first={20} rows={foldSecrets(propCounts(r.props, 'wardrobe.wear', 'item').map((p) => ({ id: p.value, key: p.value, label: itemName(p.value), value: p.events, sub: `${fmt(p.riders)} riders` })))} unit="times" />
          </Panel>
        </div>
      </Section>

      <Section title="Watching and dares">
        <Tiles>
          <MetricTile size="md" label="Watchers, 30 days" value={num(o.watchers30d)} sub={pctSub(o.watchers30d, o.active30d, 'of active')} />
          <MetricTile size="md" label="Joins, this week" value={num(r.watch[0]?.joins ?? 0)} />
          <MetricTile size="md" label="Typical stay" value={num(r.watch[0]?.medianMinutes ?? null)} unit="min" sub="This week" />
          <MetricTile size="md" label="Cheers, 30 days" value={num(o.cheers30d)} />
          <MetricTile size="md" label="Dares, 30 days" value={num(o.dares30d)} />
          <MetricTile size="md" label="Dares survived" value={num(dares.survivedPct)} unit="%" sub="Of those ridden, 12 weeks" />
        </Tiles>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Watch-alongs each week">
            <Table
              head={['Week of', 'Joins', 'Watchers', 'Typical stay', 'Cheers', 'Cheerers']}
              rows={watch30.map((w) => [shortDay(w.week), fmt(w.joins), fmt(w.watchers), minutes(w.medianMinutes), fmt(w.cheers), fmt(w.cheerers)])}
              empty="Nobody has watched a ride yet."
            />
          </Panel>
          <Panel title="Dares" subtitle="The last 12 weeks.">
            <div className="space-y-4">
              <SplitBar parts={dares.byStatus.map((x) => ({ label: dareStatusLabel(x.status), value: x.dares }))} empty="No dares yet." />
              <RankBars rows={dares.byItem.slice(0, 10).map((x) => ({ key: x.item, label: itemName(x.item), value: x.dares }))} empty="" unit="sent" />
            </div>
          </Panel>
        </div>
      </Section>
    </Shell>
  )
}

const minutes = (m: number | null) => (m === null ? '—' : `${m < 10 ? m.toFixed(1) : Math.round(m)} min`)
const pctSub = (part: number, whole: number, of = 'of riders') => {
  const p = pct(part, whole)
  return p === null ? undefined : `${p}% ${of}`
}

/** A catalogue's rides, the ones nobody rode as 0. */
const rideCounts = (r: UsageReport, key: string, ids: readonly string[], name: (id: string) => string) =>
  countCatalogue(propCounts(r.props, 'ride.start', key), ids).map((p) => ({ key: p.value, label: name(p.value), value: p.events, sub: `${fmt(p.riders)} riders` }))

/** Any choice an event carries, picked from a list made of whatever the report has. */
function Choices({ report: r }: { report: UsageReport }) {
  const all = useMemo(() => choices(r.props), [r.props])
  const [picked, setPicked] = useState<string | null>(null)
  const c = all.find((x) => x.id === picked) ?? all[0]
  const rows = c?.rows.map((x) => ({ id: x.value, key: x.value, label: choiceValue(c.name, c.key, x.value), value: x.events, sub: `${fmt(x.riders)} riders` })) ?? []
  return (
    <Panel title="Every choice" subtitle="Times in 30 days.">
      {!c ? (
        <p className="py-2 text-sm text-ink-faint">No events yet.</p>
      ) : (
        <div className="space-y-4">
          <select
            aria-label="Choice shown"
            value={c.id}
            onChange={(e) => setPicked(e.target.value)}
            className="w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-ink"
          >
            {all.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
          <LongBars key={c.id} first={12} rows={c.key === 'item' ? foldSecrets(rows) : rows} unit="times" />
        </div>
      )}
    </Panel>
  )
}

/** Where rides were: on a journey, a route, flat or random scenery, from the ride starts of 30 days. */
function courseParts(r: UsageReport): { label: string; value: number }[] {
  const on = propCounts(r.props, 'ride.start', 'course').map((p) => ({ label: courseLabel(p.value), value: p.events }))
  const starts = r.events.find((e) => e.name === 'ride.start')?.events30d ?? 0
  const none = starts - on.reduce((a, p) => a + p.value, 0)
  return none > 0 ? [...on, { label: 'Not said (older versions)', value: none }] : on
}

type ItemType = { key: string; label: string; group: 'Worn now' | 'Owned'; rows: { key: string; label: string; value: number }[] }

/** Favourite coaches, and favourite items within each type: wardrobe slots by what's worn now, shop shelves by what's owned. */
function Favourites({ report: r, slots }: { report: UsageReport; slots: ReturnType<typeof wornBySlot> }) {
  const types = useMemo((): ItemType[] => {
    const worn: ItemType[] = slots
      // the wardrobe's own slots and the pet's hat, nothing else an odd avatar card might carry
      .filter((s) => (SLOTS as readonly string[]).includes(s.slot) || s.slot === 'petHat')
      .map((s) => ({
        key: `worn:${s.slot}`,
        label: slotName(s.slot),
        group: 'Worn now' as const,
        // wearing nothing in a slot isn't a favourite
        rows: foldSecrets(s.items.filter((i) => !i.item.endsWith('.none')).map((i) => ({ id: i.item, key: i.item, label: itemName(i.item), value: i.riders }))),
      }))
      .filter((t) => t.rows.length > 0)
    const owned: ItemType[] = SHELVES.map((shelf) => ({
      key: `owned:${shelf.id}`,
      label: shelf.name,
      group: 'Owned' as const,
      rows: foldSecrets(r.shop.filter((x) => x.owners > 0 && shopItem(x.item)?.shelf === shelf.id).map((x) => ({ id: x.item, key: x.item, label: itemName(x.item), value: x.owners }))),
    })).filter((t) => t.rows.length > 0)
    return [...worn, ...owned]
  }, [slots, r.shop])
  const [picked, setPicked] = useState<string | null>(null)
  const type = types.find((t) => t.key === picked) ?? types[0]
  const coaches = r.coaches.filter((c) => c.riders > 0 || c.messages30d > 0)
  return (
    <Section title="Favourites" subtitle="The coaches riders pick, and the most popular items of each type.">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Coaches" subtitle="Riders whose coach it is now (as their app last opened, 30 days); messages beside.">
          <RankBars
            rows={coaches.map((c) => ({ key: c.coach, label: coachName(c.coach), value: c.riders, sub: `${fmt(c.messages30d)} messages from ${fmt(c.chatters30d)} riders in 30 days` }))}
            unit="riders"
            empty="No coaches picked yet: the app says which when it opens."
          />
        </Panel>
        <Panel title="Items by type" subtitle={type ? `${type.group}: ${type.label}` : undefined}>
          {types.length === 0 ? (
            <p className="py-2 text-sm text-ink-faint">Nothing worn or owned yet.</p>
          ) : (
            <div className="space-y-4">
              {(['Worn now', 'Owned'] as const).map((group) => {
                const of = types.filter((t) => t.group === group)
                if (of.length === 0) return null
                return (
                  <div key={group}>
                    <div className="eyebrow mb-1.5 text-ink-faint">{group}</div>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={group}>
                      {of.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          aria-pressed={t.key === type?.key}
                          onClick={() => setPicked(t.key)}
                          className={`rounded-full border px-2.5 py-1 text-xs ${t.key === type?.key ? 'border-line-strong bg-panel-3 text-ink' : 'border-line text-ink-dim hover:bg-panel-2'}`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
              {type && <RankBars rows={type.rows.slice(0, 12)} unit={type.group === 'Owned' ? 'owners' : 'riders'} />}
            </div>
          )}
        </Panel>
      </div>
    </Section>
  )
}

/** The shop table's rows, everything behind a secret folded into one. */
function shopRows(shop: UsageReport['shop']): string[][] {
  const row = (name: string, price: string, x: { owners: number; buys: number; lookers30d: number }) => [name, price, fmt(x.owners), fmt(x.buys), fmt(x.lookers30d)]
  const shown = shop.filter((x) => !isSecret(x.item)).map((x) => row(itemName(x.item), x.price === null ? 'Any' : fmt(x.price), x))
  const secret = shop.filter((x) => isSecret(x.item)).reduce((a, x) => ({ owners: a.owners + x.owners, buys: a.buys + x.buys, lookers30d: a.lookers30d + x.lookers30d }), { owners: 0, buys: 0, lookers30d: 0 })
  return secret.owners + secret.buys + secret.lookers30d > 0 ? [...shown, row('Secret items', '—', secret)] : shown
}
