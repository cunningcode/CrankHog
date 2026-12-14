import type { UpdateStatus } from '@shared/ipc/contract'
import type { UpdatePrefs } from '@shared/settings'
import { compareVersions } from '@core/whats-new/pick'

/** The slice of electron-updater's `autoUpdater` this service drives (a fake in tests). */
export interface Updater {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowPrerelease: boolean
  allowDowngrade: boolean
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(): void
  on(event: 'checking-for-update', listener: () => void): unknown
  on(event: 'update-available', listener: (info: { version: string; files?: { url: string; size?: number }[] }) => void): unknown
  on(event: 'update-not-available' | 'update-downloaded', listener: (info: { version: string }) => void): unknown
  on(event: 'download-progress', listener: (progress: { percent: number; total?: number }) => void): unknown
  on(event: 'error', listener: (err: Error) => void): unknown
}

export interface UpdateServiceDeps {
  /** null when this build can't update itself; the status then says why. */
  updater: Updater | null
  unsupportedReason: Unsupported
  prefs: () => UpdatePrefs
  onStatus: (status: UpdateStatus) => void
  /** The running version (`app.getVersion()`), to tell whether the last install took. */
  version?: string
  /** Where "Restart to update" notes what it's installing, kept across the restart (one file for the Mac's every profile). */
  attempts?: InstallAttempts
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  setRepeat?: (fn: () => void, ms: number) => unknown
}

export type Unsupported = Extract<UpdateStatus, { state: 'unsupported' }>['reason']

/**
 * Why this Mac app can't update itself, or null when it can. Squirrel.Mac only takes an update signed by the same
 * Developer ID, and swaps the bundle in place: never from the DMG, a translocated copy (quarantined, run from
 * Downloads) or anywhere else outside an Applications folder, nor where this user can't replace it. An update it
 * can't install would hold rides and Community up for good (src/core/updates/required.ts), so there's no updater
 * there at all.
 */
export async function whyNoUpdater(probe: {
  platform: string
  /** Packaged, and not a test run. */
  packaged: boolean
  signed: () => Promise<boolean>
  inApplications: () => boolean
  replaceable: () => Promise<boolean>
}): Promise<Unsupported | null> {
  if (probe.platform !== 'darwin') return 'platform'
  if (!probe.packaged) return 'dev'
  if (!(await probe.signed())) return 'unsigned'
  if (!probe.inApplications()) return 'location'
  if (!(await probe.replaceable())) return 'readonly'
  return null
}

/** An install "Restart to update" started: the version, and when. */
export interface InstallAttempt {
  version: string
  at: number
}

export interface InstallAttempts {
  read(): InstallAttempt | null
  /** Synchronous: it has to be down before the app quits to install. */
  write(attempt: InstallAttempt): void
  clear(): void
}

/** First check a little after launch, so it never competes with device reconnects. */
export const FIRST_CHECK_DELAY_MS = 20_000
export const RECHECK_EVERY_MS = 6 * 60 * 60 * 1000

/**
 * Keeps the signed Mac app up to date from GitHub releases. Downloads happen
 * in the background; installing waits for "Restart to update" or the next
 * quit, so a ride is never cut short.
 */
export class UpdateService {
  private status: UpdateStatus
  private checkedAt: number | null = null
  /** The download's size, once the updater says. */
  private bytes: number | undefined
  /**
   * A version whose install was tried and didn't take: the app came back older than it, or Squirrel raised an error
   * with it downloaded. It stays installable, but a new ride and Community no longer wait for it (`installFailed`).
   */
  private failedVersion: string | null = null
  private readonly now: () => number

  constructor(private readonly deps: UpdateServiceDeps) {
    this.now = deps.now ?? Date.now
    this.status = deps.updater ? { state: 'idle', checkedAt: null } : { state: 'unsupported', reason: deps.unsupportedReason }
    const tried = deps.attempts?.read() ?? null
    if (tried && deps.version !== undefined) {
      if (compareVersions(deps.version, tried.version) < 0) {
        this.failedVersion = tried.version
        console.warn(`[update] installing ${tried.version} didn't take: still on ${deps.version}`)
      } else deps.attempts?.clear()
    }
    const u = deps.updater
    if (!u) return
    u.autoInstallOnAppQuit = true
    u.allowDowngrade = false
    u.on('checking-for-update', () => this.set({ state: 'checking' }))
    u.on('update-not-available', () => {
      this.checkedAt = this.now()
      this.set({ state: 'up-to-date', checkedAt: this.checkedAt })
    })
    u.on('update-available', ({ version, files }) => {
      this.checkedAt = this.now()
      // the Mac takes the zip; its size is what the download will be
      this.bytes = sizeOf(files?.find((f) => f.url.endsWith('.zip'))?.size ?? files?.[0]?.size)
      const bytes = this.bytes === undefined ? {} : { bytes: this.bytes }
      // with auto updates off, the rider starts the download from About
      this.set(u.autoDownload ? { state: 'downloading', version, percent: 0, ...bytes } : { state: 'available', version, ...bytes })
    })
    u.on('download-progress', ({ percent, total }) => {
      const version = 'version' in this.status ? this.status.version : ''
      this.bytes = sizeOf(total) ?? this.bytes
      const bytes = this.bytes === undefined ? {} : { bytes: this.bytes }
      this.set({ state: 'downloading', version, percent: Math.max(0, Math.min(100, Math.round(percent))), ...bytes })
    })
    u.on('update-downloaded', ({ version }) => this.set({ state: 'ready', version }))
    u.on('error', (err) => {
      // A downloaded update stays installable (no check runs while one is ready, so this is Squirrel failing to
      // install it), but it no longer holds rides and Community up: the rider may never get past it.
      if (this.status.state === 'ready') {
        console.warn(`[update] ${this.status.version} is downloaded but didn't install`, err)
        this.failedVersion = this.status.version
        this.set({ state: 'ready', version: this.status.version })
        return
      }
      this.set({ state: 'error', message: describeError(err) })
    })
  }

  get(): UpdateStatus {
    return this.status
  }

  /** Starts the launch check and the periodic re-check, when automatic updates are on. */
  start(): void {
    if (!this.deps.updater) return
    const setTimer = this.deps.setTimer ?? setTimeout
    const setRepeat = this.deps.setRepeat ?? setInterval
    setTimer(() => void this.autoCheck(), FIRST_CHECK_DELAY_MS)
    setRepeat(() => void this.autoCheck(), RECHECK_EVERY_MS)
  }

  /** A check the rider asked for. Runs whether or not automatic updates are on. */
  async check(): Promise<UpdateStatus> {
    const u = this.deps.updater
    if (!u) return this.status
    if (this.status.state === 'checking' || this.status.state === 'downloading' || this.status.state === 'ready') return this.status
    this.applyPrefs(u)
    try {
      await u.checkForUpdates()
    } catch (err) {
      this.set({ state: 'error', message: describeError(err) })
    }
    return this.status
  }

  /** Downloads an update found while automatic updates were off. */
  async download(): Promise<UpdateStatus> {
    const u = this.deps.updater
    if (!u || this.status.state !== 'available') return this.status
    this.set({ state: 'downloading', version: this.status.version, percent: 0 })
    try {
      await u.downloadUpdate()
    } catch (err) {
      this.set({ state: 'error', message: describeError(err) })
    }
    return this.status
  }

  /** Quits and installs. Only once an update has been downloaded. */
  install(): boolean {
    if (!this.deps.updater || this.status.state !== 'ready') return false
    // noted before quitting, so the next launch can tell whether it took
    this.deps.attempts?.write({ version: this.status.version, at: this.now() })
    this.deps.updater.quitAndInstall()
    return true
  }

  private async autoCheck(): Promise<void> {
    if (!this.deps.prefs().auto) return
    await this.check()
  }

  private applyPrefs(u: Updater): void {
    const prefs = this.deps.prefs()
    u.autoDownload = prefs.auto
    u.allowPrerelease = prefs.prereleases
  }

  private set(status: UpdateStatus): void {
    this.status = 'version' in status && status.version === this.failedVersion ? { ...status, installFailed: true } : status
    this.deps.onStatus(this.status)
  }
}

/** Short, plain errors for the About page; the full text goes to the log. */
export function describeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|net::ERR_/i.test(msg)) return "Couldn't reach GitHub. Check your connection and try again."
  if (/latest-mac\.yml|404/i.test(msg)) return "The newest release doesn't include an update for this app yet. Try again later, or download it from crankhog.app."
  if (/code signature|signature|designated requirement/i.test(msg)) return "The update's signature didn't match this app. Download the new version from crankhog.app."
  return (msg.split('\n')[0] ?? msg).slice(0, 200)
}

/** A byte count worth showing: a whole, positive number. */
function sizeOf(n: number | undefined): number | undefined {
  return n !== undefined && Number.isFinite(n) && n > 0 ? Math.round(n) : undefined
}
