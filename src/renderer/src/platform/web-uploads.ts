// The upload queue in the web and iPhone apps: rides on their way to Strava
// through the rider's CrankHog account (src/cloud/strava.ts), as the Mac's
// queue sends them straight from main (src/main/integrations/outbox.ts). The
// same items and events (`uploads.list`, `uploads.changed`), so the saved-ride
// card and History never know which they have. Items are kept in
// localStorage, read afresh for every change and written back merged by id, so
// tabs open on the same profile never wipe each other's rides; one tab at a
// time sends (`exclusive`, navigator.locks). Each ride carries the CrankHog
// account that queued it (its user id), and goes only while that account is
// signed in; nothing is queued with nobody signed in. A
// ride's FIT file is read when it goes (the iPhone's own file, or the browser's
// copy in fit-stash.ts). Strava's upload id is kept as soon as Strava gives it,
// so a page closed while Strava was still processing picks the same upload up
// again rather than sending the ride twice.
import { stravaUploadOutcome } from '@core/ride/strava-upload'
import type { OutboxItemDto } from '@shared/ipc/contract'
import type { StravaFitUpload, StravaUploadState } from '@cloud/strava'

/**
 * One ride on its way, the CrankHog account that queued it (its user id), Strava's upload once there is one, and how many
 * times the queue has come back to see how Strava is getting on with it.
 */
export type WebUploadItem = OutboxItemDto & { account?: string | null; uploadId?: string; watches?: number }

export interface WebUploadDeps {
  load(): WebUploadItem[]
  save(items: readonly WebUploadItem[]): void
  /** The ride's FIT file, or null when it isn't on this device any more. */
  readFit(item: WebUploadItem): Promise<Uint8Array | null>
  /** Done with a ride's file (the browser's copy can go). */
  sent?(item: WebUploadItem): void
  upload(u: StravaFitUpload): Promise<StravaUploadState>
  uploadStatus(id: string): Promise<StravaUploadState>
  /** Signed in to CrankHog: nothing goes until then, and `kick` once it is. */
  ready(): boolean
  /** The signed-in account (its user id): a ride goes only while the account that queued it is the one signed in. */
  account(): string | null
  /** Runs a pass while no other tab is (navigator.locks); undefined when another tab has it. Tests leave it out. */
  exclusive?: (pass: () => Promise<void>) => Promise<void>
  onChange(item: OutboxItemDto): void
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** A timer for the next try; tests leave it out. */
  later?: (run: () => void, ms: number) => () => void
}

/** What the queue reads off a refusal (src/cloud/strava.ts StravaAccountError, or anything else thrown). */
interface Refusal {
  message?: string
  retryable?: boolean
  retryAfterS?: number | null
  gone?: boolean
}

const MAX_ATTEMPTS = 8
/**
 * Each look at how Strava is getting on with an upload counts against CrankHog's app's read limit, which every rider
 * shares (the Mac apps' too). So the queue watches a new upload for a minute, 3 s apart, backing off to 10 s; one Strava
 * is still processing after that gets a single look each time it comes back, a minute later, then 2, 4… up to 30
 * (WATCH_BACKOFF), and after MAX_WATCHES of those the ride is left as an error the rider can look at again (it keeps
 * Strava's upload, so trying again only looks). Strava usually takes seconds.
 */
const WATCH_MS = 60_000
const FIRST_LOOK_MS = 3_000
const MAX_LOOK_MS = 10_000
const MAX_WATCHES = 8

/** How long before coming back to look at an upload Strava is still processing, the nth time. */
export function watchBackoffMs(watches: number): number {
  return Math.min(30 * 60_000, 60_000 * 2 ** Math.max(0, watches - 1))
}

/** The Mac's backoff (main/integrations/http.ts): Strava's retry-after when it gives one, otherwise 5 s doubling to 15 min. */
export function backoffMs(attempt: number, retryAfterS: number | null = null): number {
  if (retryAfterS !== null) return Math.max(1000, retryAfterS * 1000)
  return Math.min(15 * 60_000, 5000 * 2 ** attempt)
}

const dto = ({ account: _a, uploadId: _u, watches: _w, ...item }: WebUploadItem): OutboxItemDto => ({ ...item })

export class WebUploadQueue {
  private current: Promise<void> | null = null
  private cancelTimer: (() => void) | null = null
  private readonly now: () => number

  constructor(private readonly deps: WebUploadDeps) {
    this.now = deps.now ?? Date.now
  }

  /** What's stored now (another tab may have changed it). */
  private stored(): WebUploadItem[] {
    return this.deps.load()
  }

  list(): OutboxItemDto[] {
    return this.stored().map(dto)
  }

  enqueue(entry: Pick<OutboxItemDto, 'rideId' | 'provider' | 'fitPath' | 'fileName' | 'name' | 'description'>): OutboxItemDto {
    const existing = this.stored().find((i) => i.rideId === entry.rideId && i.provider === entry.provider)
    if (existing && existing.status !== 'error') return dto(existing)
    const t = this.now()
    const id = `${entry.provider}:${entry.rideId}`
    const account = this.deps.account()
    // nobody signed in: nowhere to send it, and no account to keep it for
    if (!account) return { ...entry, id, status: 'error', attempts: 0, nextAttemptAt: t, createdAt: t, updatedAt: t, lastError: 'Sign in to CrankHog to send rides to Strava from here.' }
    const item: WebUploadItem = { ...entry, id, account, status: 'queued', attempts: 0, nextAttemptAt: t, createdAt: t, updatedAt: t }
    this.changed(item)
    this.kick()
    return dto(item)
  }

  retry(id: string): void {
    const it = this.stored().find((i) => i.id === id)
    if (!it) return
    // a ride Strava still had at the last look keeps its upload: trying again only looks
    Object.assign(it, { status: 'queued', attempts: 0, watches: 0, nextAttemptAt: this.now(), updatedAt: this.now() })
    this.changed(it)
    this.kick()
  }

  kick(): void {
    void this.run()
  }

  stop(): void {
    this.cancelTimer?.()
    this.cancelTimer = null
  }

  /** Sends whatever is due, one at a time; resolves once nothing more is due now. A call while a pass is under way gets another pass after it (something may have become due: a sign-in, a ride queued). */
  run(): Promise<void> {
    if (this.current) return this.current.then(() => this.run())
    const pass = () => this.pass()
    this.current = (this.deps.exclusive ? this.deps.exclusive(pass) : pass()).finally(() => {
      this.current = null
      this.schedule()
    })
    return this.current
  }

  /** Only ever run by the one tab sending, so anything "uploading" is left from a page that closed mid-way. */
  private async pass(): Promise<void> {
    for (const left of this.stored().filter((i) => i.status === 'uploading')) {
      // back in the queue, keeping Strava's upload id
      left.status = 'queued'
      this.changed(left)
    }
    while (this.deps.ready()) {
      const account = this.deps.account()
      const due = this.stored().find((i) => i.status === 'queued' && i.nextAttemptAt <= this.now() && !!account && i.account === account)
      if (!due) break
      await this.attempt(due)
    }
  }

  private async attempt(item: WebUploadItem): Promise<void> {
    // coming back to an upload Strava already has is a look, not another try at sending it
    const looking = !!item.uploadId
    item.status = 'uploading'
    if (looking) item.watches = (item.watches ?? 0) + 1
    else item.attempts++
    item.updatedAt = this.now()
    this.changed(item)
    try {
      let activityId: string | null
      if (looking) {
        activityId = this.outcome(await this.deps.uploadStatus(item.uploadId!))
      } else {
        const fit = await this.deps.readFit(item)
        if (fit === null) throw { message: `This ride’s FIT file isn’t on this device any more (${item.fileName}), so it can’t go to Strava from here.`, retryable: false } satisfies Refusal
        const state = await this.deps.upload({ fit, fileName: item.fileName, name: item.name, ...(item.description ? { description: item.description } : {}), externalId: `freegaz-${item.rideId}` })
        activityId = this.outcome(state)
        if (activityId === null) {
          if (!state.id) throw { message: 'Strava didn’t say which upload it was', retryable: true } satisfies Refusal
          item.uploadId = state.id
          item.watches = 0
          this.changed(item)
          activityId = await this.watch(item.uploadId)
          if (activityId === null) item.watches = 1
        }
      }
      if (activityId !== null) {
        Object.assign(item, { status: 'done', activityId, lastError: undefined, uploadId: undefined, watches: undefined })
        this.deps.sent?.(item)
      } else if ((item.watches ?? 0) >= MAX_WATCHES) {
        // left for the rider: it keeps Strava's upload, so trying again only looks
        Object.assign(item, { status: 'error', lastError: 'Strava hasn’t finished processing this upload. It may still turn up on Strava; Try again looks once more.' })
      } else {
        Object.assign(item, { status: 'queued', nextAttemptAt: this.now() + watchBackoffMs(item.watches ?? 1), lastError: 'Strava is still processing the upload; it will appear shortly' })
      }
    } catch (e) {
      const r = (e ?? {}) as Refusal
      item.lastError = r.message ?? String(e)
      const retryable = r.retryable ?? !r.gone
      const tries = looking ? (item.watches ?? 1) : item.attempts
      if (retryable && tries < (looking ? MAX_WATCHES : MAX_ATTEMPTS)) {
        item.status = 'queued'
        item.nextAttemptAt = this.now() + (looking ? Math.max(watchBackoffMs(tries), (r.retryAfterS ?? 0) * 1000) : backoffMs(item.attempts - 1, r.retryAfterS ?? null))
      } else {
        item.status = 'error'
        // a refusal for good: the next try starts afresh (a file that turned up, a new connection)
        item.uploadId = undefined
        item.watches = undefined
      }
    }
    item.updatedAt = this.now()
    this.changed(item)
  }

  /** Strava's activity id for a processed upload, null while it's still at it; throws Strava's refusal of it. */
  private outcome(state: StravaUploadState): string | null {
    const out = stravaUploadOutcome(state)
    if (out.kind === 'refused') throw { message: `Strava rejected the upload: ${out.error}`, retryable: false } satisfies Refusal
    return out.kind === 'done' ? out.activityId : null
  }

  /** Watches a new upload for up to WATCH_MS: Strava's activity id, or null if it's still processing. Throws a refusal. */
  private async watch(uploadId: string): Promise<string | null> {
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    const until = this.now() + WATCH_MS
    for (let wait = FIRST_LOOK_MS; this.now() < until; wait = Math.min(MAX_LOOK_MS, Math.round(wait * 1.5))) {
      await sleep(wait)
      const id = this.outcome(await this.deps.uploadStatus(uploadId))
      if (id !== null) return id
    }
    return null
  }

  private schedule(): void {
    this.stop()
    if (!this.deps.later) return
    const next = this.stored()
      .filter((i) => i.status === 'queued')
      .map((i) => i.nextAttemptAt)
    if (next.length === 0) return
    this.cancelTimer = this.deps.later(() => this.kick(), Math.max(1000, Math.min(...next) - this.now()))
  }

  /** Writes one ride's change into what's stored now, by its id, leaving every other ride (another tab's too) as it is. */
  private changed(item: WebUploadItem): void {
    // a queue that's only ever growing: done and failed rides older than 60 days go
    const old = this.now() - 60 * 86_400_000
    const rest = this.stored().filter((i) => i.id !== item.id && (i.status === 'queued' || i.status === 'uploading' || i.updatedAt > old))
    this.deps.save([...rest, { ...item }])
    this.deps.onChange(dto(item))
  }
}
