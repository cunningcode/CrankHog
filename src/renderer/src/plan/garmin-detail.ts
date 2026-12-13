// A Garmin activity's samples and FIT file details, read on demand from the rider's own storage for its History page
// (features/garmin/GarminActivityPage.tsx). CrankHog's server writes them (supabase/functions/garmin-oauth/
// handler-detail.ts); @core/sport/garmin-detail reads them. They're never kept on the device, as the samples of an
// intervals.icu activity aren't: a few stay in memory while the app runs, and a page opened offline shows the summary.
// A multisport leg's laps and lengths are in its parent's FIT file.
import { gunzipSync, strFromU8 } from 'fflate'
import { garminDetailPath, garminFitDetailPath, legOf, readFitFile, readStreams, type GarminFitDetail, type GarminStreams } from '@core/sport/garmin-detail'
import type { OtherActivity } from '../db/db'
import { bridge } from '../platform/bridge'

export interface GarminDetail {
  streams: GarminStreams | null
  fit: GarminFitDetail | null
  /** Why something the row says is there couldn't be read: no connection, or anything else. */
  problem: 'offline' | 'failed' | null
}

/** Activities whose details stay in memory. */
const KEEP = 6
const cache = new Map<string, Promise<GarminDetail>>()

type Read = { ok: true; value: unknown } | { ok: false; offline: boolean }

async function read(path: string): Promise<Read> {
  const r = await bridge()
    .invoke('cloud.getBlob', { path })
    .catch(() => null)
  if (!r || !r.ok || !r.bytes) return { ok: false, offline: r?.code === 'offline' }
  try {
    return { ok: true, value: JSON.parse(strFromU8(gunzipSync(r.bytes))) as unknown }
  } catch {
    return { ok: false, offline: false }
  }
}

async function load(a: OtherActivity): Promise<GarminDetail> {
  const files = a.garmin?.files ?? {}
  const id = a.garminId!
  const [streams, fit] = await Promise.all([
    files.streams ? read(garminDetailPath(id)) : null,
    files.fit ? read(garminFitDetailPath(id)) : files.fitParent && a.garminParentId ? read(garminFitDetailPath(a.garminParentId)) : null,
  ])
  const failed = [streams, fit].filter((r): r is Extract<Read, { ok: false }> => !!r && !r.ok)
  let detail = fit?.ok ? readFitFile(fit.value) : null
  // a leg's part of its parent's file
  if (detail && !files.fit) detail = legOf(detail, Math.round(a.startedAt / 1000))
  return {
    // an activity past 24 hours has its samples in its FIT file
    streams: (streams?.ok ? readStreams(streams.value) : null) ?? detail?.streams ?? null,
    fit: detail,
    problem: failed.length === 0 ? null : failed.some((r) => r.offline) ? 'offline' : 'failed',
  }
}

/** Whether the server has kept any detail file of this activity. */
export const hasGarminDetail = (a: OtherActivity): boolean => a.source === 'garmin' && !!a.garminId && !!(a.garmin?.files?.streams || a.garmin?.files?.fit || (a.garmin?.files?.fitParent && a.garminParentId))

/** The activity's details, read once while the app runs (again after a failure). */
export function loadGarminDetail(a: OtherActivity): Promise<GarminDetail> {
  if (!hasGarminDetail(a)) return Promise.resolve({ streams: null, fit: null, problem: null })
  const key = `${a.id}:${JSON.stringify(a.garmin?.files ?? {})}`
  const hit = cache.get(key)
  if (hit) return hit
  const p = load(a).then((d) => {
    if (d.problem) cache.delete(key)
    return d
  })
  cache.set(key, p)
  while (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  return p
}

/** Forgets what's in memory (another account signed in, Garmin disconnected). */
export function forgetGarminDetail(): void {
  cache.clear()
}
