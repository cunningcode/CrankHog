// Hogbucks: the earn pass, after each cloud sync while signed in. It reads the
// piggy bank (without feeding the hungry hog), pins the zones pay uses, works
// out each unpaid workout's seconds in each zone (core/hogbucks/earn.ts) and
// asks the database to pay it (it pays once ever, against the workout's
// synced record, within what's physically possible), asks for the FTP
// jackpot, then reads the piggy bank again (the hog eats now, after the new
// workouts are in). Imports that paid (a run from intervals.icu or Garmin Connect, a FIT file)
// get a toast; a ride recorded here already showed what it earned on its
// saved card. What the pass remembers (paid, refused, twins, back-offs) stays
// on this device and profile: each device asks for itself.
import { earnedOfHrHist, earnedOfRide, earnedOfSummary, readIcuZones, type Earned } from '@core/hogbucks/earn'
import { readHrHist } from '@core/sport/garmin-detail'
import { MEMORY_VERSION, existingRefs, pruneMemory, readMemory, remember, workoutRef, workoutsToPay, type PassMemory, type WorkoutKind } from '@core/hogbucks/plan'
import { garminCredit } from '@core/sport/garmin-activity'
import { hogbucks } from '@core/hogbucks/ranks'
import { ZONE_SHORT } from '@core/hogbucks/rates'
import { payMaxOf, type PayZones } from '@core/hogbucks/zones'
import { activityGroup } from '@core/sport/group'
import { dbKind, recordId } from '@core/cloud/records'
import type { RideSummary } from '@core/ride/types'
import { db, type OtherActivity } from '../db/db'
import { profileKey } from '../platform/web-profiles'
import { pushToast } from '../stores/ride'
import { hogbucksCloud } from './client'
import { hogbucksStore } from './store'
import { payZonesNow, rememberSeen } from './zone-inputs'
import { refreshShop } from './shop'
import { coversThisWeek } from '@core/hogbucks/weeks'

/** Garmin Connect's rows sync under their own kind (cloud/data-sync.ts PARTITIONS). */
const GARMIN_KIND: WorkoutKind = 'db:garminActivities'

const MEMORY_KEY = profileKey('crankhog.hogbucks.pass')

function loadMemory(): PassMemory {
  try {
    return readMemory(JSON.parse(localStorage.getItem(MEMORY_KEY) ?? 'null'))
  } catch {
    return readMemory(null)
  }
}

function saveMemory(m: PassMemory): void {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify({ ...m, v: MEMORY_VERSION }))
  } catch {
    // a full or blocked localStorage only means asking again next time
  }
}

/** Whether this device knows a workout was paid (by its base ref), for a ride older than the list's newest page. */
export function knownPaid(ref: string): boolean {
  return loadMemory().done.includes(ref)
}

/** Whether this device found `ref` a twin of another workout that was paid instead (it pays nothing while that stands). */
export function knownTwin(ref: string): boolean {
  return ref in loadMemory().twins
}

/**
 * What a workout earns, worked out on this device against the pay zones (one max heart rate for every sport), and the
 * max the database bounds it with (payMaxOf). Null with nothing to go on.
 */
export async function earnedFor(kind: WorkoutKind, key: string, zones: PayZones): Promise<{ earned: Earned; max: number; ride?: RideSummary; activity?: OtherActivity } | null> {
  const max = payMaxOf(zones)
  if (kind === 'db:rides') {
    const ride = await db().rides.get(key)
    if (!ride) return null
    const streams = await db().rideStreams.get(key)
    const ftpW = ride.athlete?.ftpW ?? null
    if (!streams || streams.length === 0) {
      // streams that never came (the pass waits a week for them): the summary has to do
      return { earned: earnedOfSummary({ movingS: ride.movingS, group: 'ride', avgHr: ride.avgHr, watts: ride.np ?? ride.avgPower }, { bottoms: zones.bottoms, ftpW }), max, ride }
    }
    return { earned: earnedOfRide(streams, { bottoms: zones.bottoms, ftpW }), max, ride }
  }
  const a = await db().activities.get(key)
  if (!a) return null
  const group = activityGroup(a)
  // a Garmin activity by the second at each heart rate, from its samples
  const hist = a.source === 'garmin' ? readHrHist(a.garmin?.hrHist) : null
  if (hist) return { earned: earnedOfHrHist(hist, { movingS: a.movingS, avgHr: a.avgHr }, { bottoms: zones.bottoms, ftpW: null }), max, activity: a }
  return { earned: earnedOfSummary({ movingS: a.movingS, group, avgHr: a.avgHr, watts: a.npW ?? a.avgW ?? null, icuZones: readIcuZones(a.icuZones) }, { bottoms: zones.bottoms, ftpW: null }), max, activity: a }
}

/** How long a workout was, for the toast: "52-min". */
const minutes = (s: number) => `${Math.max(1, Math.round(s / 60))}-min`

type Found = NonNullable<Awaited<ReturnType<typeof earnedFor>>>

function toastFor(paid: number, found: Found): void {
  const what = found.activity ? (found.activity.label ?? found.activity.name ?? 'workout') : (found.ride?.name ?? 'ride')
  // Garmin's brand rules: "Garmin [device model]" wherever its data is shown
  const from = found.activity?.source === 'intervals' ? ' from intervals.icu' : found.activity?.source === 'garmin' ? ` from ${garminCredit(found.activity.device)}` : found.ride?.imported ? ' from its FIT file' : ''
  const secs = found.activity?.movingS ?? found.ride?.movingS ?? 0
  const top = found.earned.zoneS
    .map((s, i) => ({ s, i }))
    .filter((z) => z.s >= 60)
    .map((z) => `${ZONE_SHORT[z.i]} ${Math.round(z.s / 60)} min`)
    .join(' · ')
  pushToast({ tone: 'hogbucks', title: `Your ${minutes(secs)} ${what.toLowerCase()}${from} paid ${hogbucks(paid)} Hogbucks`, ...(top ? { body: top } : {}) })
}

/**
 * What a pass paid, as toasts: one for each import (a ride recorded here shows its Hogbucks on its saved card), or one
 * for the lot when three workouts or more paid at once (back after time away, or catching up to the day the account
 * was made), so a backlog never buries the screen in toasts.
 */
function toastPaid(paid: readonly { paid: number; found: Found }[]): void {
  if (paid.length >= 3) {
    const total = paid.reduce((a, p) => a + p.paid, 0)
    pushToast({ tone: 'hogbucks', title: `${paid.length} workouts paid ${hogbucks(total)} Hogbucks`, body: 'Your piggy bank lists each one.' })
    return
  }
  for (const p of paid) if (p.found.activity || p.found.ride?.imported) toastFor(p.paid, p.found)
}

let running: Promise<void> | null = null

/** One pass; a second asked for meanwhile joins it. `fresh` reads the piggy bank's list too (it's open). */
export function runEarnPass(opts: { fresh?: boolean } = {}): Promise<void> {
  running ??= pass(opts.fresh ?? false).finally(() => {
    running = null
  })
  return running
}

async function pass(fresh: boolean): Promise<void> {
  const before = await hogbucksCloud.me(false)
  if (!before) return
  const now = Date.now()
  const { best, pay } = await payZonesNow(now)
  hogbucksStore.setState({ me: before, payZones: pay, bestZones: best, loaded: true, error: null })

  const [rides, activities, synced] = await Promise.all([
    db().rides.where('startedAt').aboveOrEqual(before.startedAt).toArray(),
    db().activities.where('startedAt').aboveOrEqual(before.startedAt).toArray(),
    db().syncState.where('kind').anyOf(dbKind('rides'), dbKind('activities'), GARMIN_KIND, dbKind('ftpHistory')).toArray(),
  ])
  const inCloud = new Set(synced.filter((e) => !e.deleted && e.rev > 0).map((e) => e.id))
  const existing = existingRefs(rides, activities)
  const withStreams = new Set((await db().rideStreams.where('rideId').anyOf(rides.map((r) => r.id)).primaryKeys()) as string[])
  let memory = pruneMemory(loadMemory(), existing, now)
  const plan = (m: PassMemory) =>
    workoutsToPay({ rides, activities, startedAt: before.startedAt, memory: m, synced: (kind, key) => inCloud.has(recordId(kind, key)), hasStreams: (id) => withStreams.has(id), now })

  let paidAny = false
  const paidNow: { paid: number; found: Found }[] = []
  let toPay = plan(memory)
  if (toPay.length > 0) {
    // what another device (or an earlier pass) already got paid needn't be asked
    const paid = await hogbucksCloud.paidRefs(Math.min(...toPay.map((c) => c.startedAt))).catch(() => [])
    const known = paid.filter((p) => p.status === 'paid' && existing.has(p.ref)).map((p) => p.ref)
    memory = { ...memory, done: [...new Set([...memory.done, ...known])] }
    toPay = plan(memory)
  }
  for (const c of toPay) {
    const ref = workoutRef(c.kind, c.key)
    const found = await earnedFor(c.kind, c.key, pay)
    // no time in any zone: nothing to pay, and asking would settle it at 0 for good if its time is still to come
    if (!found || !found.earned.zoneS.some((s) => s > 0)) continue
    const r = await hogbucksCloud.earn(c.kind, c.key, found.earned.zoneS, found.earned.basis, found.max).catch(() => null)
    memory = remember(memory, ref, r, now)
    if (!r || r.reason) continue
    paidAny = true
    if (found.ride) {
      const streams = await db().rideStreams.get(c.key)
      if (streams) await rememberSeen(c.key, found.ride.startedAt, streams.hr)
    }
    if (r.paid > 0) paidNow.push({ paid: r.paid, found })
  }
  toastPaid(paidNow)

  // the FTP jackpot: tests on or after the start, once each, after their rides are paid
  const tests = await db().ftpHistory.where('date').aboveOrEqual(before.startedAt).filter((f) => f.source.startsWith('test-') && !!f.rideId).toArray()
  const byLocal = new Map(synced.filter((e) => e.kind === dbKind('ftpHistory') && e.localId !== undefined && !e.deleted && e.rev > 0).map((e) => [e.localId, e.key]))
  const asked = new Set(memory.ftp)
  for (const t of tests) {
    const key = t.id === undefined ? undefined : byLocal.get(t.id)
    if (!key || asked.has(key)) continue
    const r = await hogbucksCloud.ftp(key).catch(() => null)
    // 'unpaid' waits for the test's ride to be paid; anything else is final
    if (!r || r.reason === 'unpaid') continue
    asked.add(key)
    if (r.paid > 0) {
      paidAny = true
      pushToast({ tone: 'hogbucks', title: `Your FTP went up: ${hogbucks(r.paid)} Hogbucks`, ...(r.from && r.to ? { body: `${r.from} W to ${r.to} W, ${hogbucks(before.ftpPerWatt)} for every watt` } : {}) })
    }
  }
  memory = { ...memory, ftp: [...asked].slice(-500) }
  saveMemory(memory)

  // now the hog has its meal, after any workout that just came in
  const after = await hogbucksCloud.me(true)
  if (after) hogbucksStore.setState({ me: after })
  if (paidAny || fresh) await refreshLedger()
  // what the rider owns, once a launch at least: the wardrobe opens what's been bought (the `bought` unlock)
  if (paidAny || fresh || hogbucksStore.getState().prices === null) await refreshShop()
}

/** Most pages read to hold the whole of this week, past the first (a week of dares and tips can run long). */
const WEEK_PAGES = 4

/** The newest page of the piggy bank's list, and more until it holds all of this week (the top bar's "this week"). */
export async function refreshLedger(): Promise<void> {
  const rows = await hogbucksCloud.ledger(undefined, 50).catch(() => null)
  if (!rows) return
  hogbucksStore.setState({ ledger: rows, more: rows.length === 50 })
  for (let i = 0; i < WEEK_PAGES; i++) {
    const s = hogbucksStore.getState()
    if (coversThisWeek(s.ledger, s.more, Date.now())) return
    const read = await moreLedger().then(
      () => true,
      () => false,
    )
    if (!read) return
  }
}

/** The next page of the piggy bank's list. */
export async function moreLedger(): Promise<void> {
  const s = hogbucksStore.getState()
  const last = s.ledger[s.ledger.length - 1]
  if (!last) return
  const rows = await hogbucksCloud.ledger(last.id, 50)
  // the list was read again while this page came (a payment, a refresh), or another page got there first: this page
  // follows a list that's gone
  const now = hogbucksStore.getState()
  if (now.ledger[0]?.id !== s.ledger[0]?.id || now.ledger[now.ledger.length - 1]?.id !== last.id) return
  hogbucksStore.setState({ ledger: [...now.ledger, ...rows], more: rows.length === 50 })
}
