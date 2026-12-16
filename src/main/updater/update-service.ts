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
  /**
   * Clears the way for Squirrel just before "Restart to update" hands it the install: where the app isn't this user's
   * to replace, macOS asks for the password once and makes it theirs (`hand-over.ts`). False when the rider
   * said no or it couldn't, and nothing installs. `moving` where the app is moving into Applications (`moves`): it
   * quits and opens from there, and that copy installs `version` as it opens.
   */
  beforeInstall?: (version: string) => Promise<boolean | 'moving'>
  /**
   * Whether a downloaded update also installs when the app quits (default true). False where installing needs a
   * password (hand-over.ts `replaceAccess`): Squirrel then gets the update only from "Restart to update", after
   * `beforeInstall`, since it settles on root, and asks, the moment it's handed one.
   */
  installOnQuit?: boolean
  /**
   * The app is somewhere Squirrel can't swap it (a disk image, or macOS's translocated copy of a download opened where
   * it landed): "Restart to update" moves it into Applications first, and the copy there installs the update as it
   * opens (`afterMove`).
   */
  moves?: boolean
  /** Where a move notes the version it's installing, across the relaunch (one file for the Mac's every profile). */
  afterMove?: InstallAttempts
  /** A ride recording: an install the app starts by itself, after a move, waits for "Restart to update" instead. */
  riding?: () => boolean
}

export type Unsupported = Extract<UpdateStatus, { state: 'unsupported' }>['reason']

/**
 * Why this Mac app can't update itself, or null when it can: only Squirrel.Mac's own limits, since it only takes an
 * update signed by the same Developer ID. Wherever a signed app is, it updates, and pressing "Restart to update" is
 * all the rider ever does (Ray, December 2026: "we need to make sure 0 users have to redownload from the internet"):
 * an app this user can't replace is made theirs first (and macOS asks for the password that once), and one Squirrel
 * can't swap where it is (a disk image, a translocated download) moves into Applications first (hand-over.ts
 * `replaceAccess`). 2.3.6 to 2.3.12 had no updater outside Applications, and 2.3.6 and 2.3.7 none for an app the
 * user couldn't write to, so those copies can only be put right by hand.
 */
export async function whyNoUpdater(probe: {
  platform: string
  /** Packaged, and not a test run. */
  packaged: boolean
  signed: () => Promise<boolean>
}): Promise<Unsupported | null> {
  if (probe.platform !== 'darwin') return 'platform'
  if (!probe.packaged) return 'dev'
  if (!(await probe.signed())) return 'unsigned'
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
/** After a move into Applications, the copy there checks (and installs) almost at once: the rider pressed the button. */
export const AFTER_MOVE_CHECK_MS = 2_000
/** A move older than this when the app opens is left alone (the rider opened some other copy days later). */
export const MOVE_FRESH_MS = 15 * 60_000
/**
 * "Restart to update" pressed and the app still running this long after: the install hung somewhere (Squirrel's
 * fetch, a move), so the button comes back and the version stops holding rides up, rather than "Installing…" until a
 * relaunch.
 */
export const INSTALL_WATCHDOG_MS = 2 * 60_000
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
  /** "Restart to update" under way: a second press waits for it rather than asking for the password again. */
  private installing: Promise<boolean> | null = null
  /** Opened in Applications by a move "Restart to update" started: the version to install as soon as it's here. */
  private installAfterMove: string | null = null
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
    const moved = deps.afterMove?.read() ?? null
    if (moved) {
      deps.afterMove?.clear()
      const fresh = this.now() - moved.at < MOVE_FRESH_MS
      if (fresh && deps.updater && !deps.moves && deps.version !== undefined && compareVersions(deps.version, moved.version) < 0) {
        this.installAfterMove = moved.version
        console.info(`[update] moved into Applications to install ${moved.version}`)
      }
    }
    const u = deps.updater
    if (!u) return
    u.autoInstallOnAppQuit = deps.installOnQuit ?? true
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
    u.on('update-downloaded', ({ version }) => {
      this.set(this.ready(version))
      // the rider pressed "Restart to update" before the move: carry on with it, unless a ride started meanwhile
      const after = this.installAfterMove
      if (after && compareVersions(version, after) >= 0 && !this.deps.riding?.()) {
        this.installAfterMove = null
        void this.install()
      }
    })
    u.on('error', (err) => {
      // A downloaded update stays installable (no check runs while one is ready, so this is Squirrel failing to
      // install it), but it no longer holds rides and Community up: the rider may never get past it.
      if (this.status.state === 'ready') {
        console.warn(`[update] ${this.status.version} is downloaded but didn't install`, err)
        this.fail(this.status.version)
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
    if (this.installAfterMove) setTimer(() => void this.check(), AFTER_MOVE_CHECK_MS)
    else setTimer(() => void this.autoCheck(), FIRST_CHECK_DELAY_MS)
    setRepeat(() => void this.autoCheck(), RECHECK_EVERY_MS)
  }

  /** A check the rider asked for. Runs whether or not automatic updates are on. */
  async check(): Promise<UpdateStatus> {
    const u = this.deps.updater
    if (!u) return this.status
    if (this.status.state === 'checking' || this.status.state === 'downloading' || this.status.state === 'ready') return this.status
    this.applyPrefs(u)
    // after a move the rider has already asked for it: download whether or not automatic updates are on
    if (this.installAfterMove) u.autoDownload = true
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

  /**
   * Quits and installs. Only once an update has been downloaded. Where the app first has to be made the rider's and
   * they say no (or macOS can't), nothing installs, and the version no longer holds rides and Community up: it stays
   * installable from the same button. `ask` false (switching profiles) installs only where no password is needed.
   */
  install({ ask = true }: { ask?: boolean } = {}): Promise<boolean> {
    if (!ask && this.deps.installOnQuit === false) return Promise.resolve(false)
    this.installing ??= this.installNow().finally(() => {
      this.installing = null
    })
    return this.installing
  }

  private async installNow(): Promise<boolean> {
    const u = this.deps.updater
    if (!u || this.status.state !== 'ready') return false
    const version = this.status.version
    // shown from the press until the app quits: a password, a move, then Squirrel's fetch and check, can take a while
    this.set({ ...this.ready(version), installing: true })
    // noted before the move, which quits the app as it finishes
    if (this.deps.moves) this.deps.afterMove?.write({ version, at: this.now() })
    const clear = await (this.deps.beforeInstall?.(version) ?? Promise.resolve(true)).catch((err: unknown) => {
      console.warn('[update] couldn’t clear the way to install', err)
      return false as const
    })
    if (clear === 'moving') {
      this.watch(version)
      return true
    }
    if (this.deps.moves) this.deps.afterMove?.clear()
    if (!clear) {
      this.fail(version)
      return false
    }
    // noted before quitting, so the next launch can tell whether it took
    this.deps.attempts?.write({ version, at: this.now() })
    u.quitAndInstall()
    this.watch(version)
    return true
  }

  /** Stops holding rides up for `version`, which stays installable from the same button. */
  private fail(version: string): void {
    this.failedVersion = version
    if (this.status.state === 'ready') this.set(this.ready(this.status.version))
  }

  /** The app should be quitting: if it's still here after `INSTALL_WATCHDOG_MS`, the install hung. */
  private watch(version: string): void {
    const setTimer = this.deps.setTimer ?? setTimeout
    setTimer(() => {
      if (this.status.state !== 'ready' || !this.status.installing || this.status.version !== version) return
      console.warn(`[update] still running ${INSTALL_WATCHDOG_MS / 1000} s after starting to install ${version}`)
      this.deps.afterMove?.clear()
      this.fail(version)
    }, INSTALL_WATCHDOG_MS)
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

  /** A downloaded update, saying when quitting won't install it and when the button moves the app first. */
  private ready(version: string): Extract<UpdateStatus, { state: 'ready' }> {
    return { state: 'ready', version, ...(this.deps.installOnQuit === false ? { onQuit: false } : {}), ...(this.deps.moves ? { moves: true } : {}) }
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
