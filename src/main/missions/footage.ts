// Operation Hoarfrost's footage on the Mac: downloaded once into the profiles'
// shared folder (one copy for every profile, like the natural voices), each
// file checked against its SHA-256 as it lands and again as it's read, and
// handed to the page a clip at a time, which plays it from a blob.
import { createHash } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { FOOTAGE_BASE_URL, FOOTAGE_BYTES, FOOTAGE_FILES, FOOTAGE_VERSION, footageUrl, type ClipId } from '@core/missions/hoarfrost'
import { bytesOnDisk, downloadAll, hasAll, type DownloadFile, type Fetch } from '../voices/download'
import type { MissionFootageStatus } from '@shared/ipc/contract'

export const FOOTAGE_FOLDER = `hoarfrost-v${FOOTAGE_VERSION}`

export class MissionFootage {
  private state: MissionFootageStatus = { state: 'absent', receivedBytes: 0, totalBytes: FOOTAGE_BYTES }
  private running: Promise<void> | null = null
  private readonly files: DownloadFile[]

  constructor(
    private readonly opts: { dir: string; fetch: Fetch; base?: string },
  ) {
    this.files = FOOTAGE_FILES.map((f) => ({ path: f.path, url: footageUrl(f, opts.base ?? FOOTAGE_BASE_URL), sha256: f.sha256, size: f.size }))
  }

  async status(): Promise<MissionFootageStatus> {
    if (this.running) return this.state
    if (await hasAll(this.files, this.opts.dir)) this.state = { state: 'ready', receivedBytes: FOOTAGE_BYTES, totalBytes: FOOTAGE_BYTES }
    else if (this.state.state !== 'failed') this.state = { state: 'absent', receivedBytes: await bytesOnDisk(this.files, this.opts.dir), totalBytes: FOOTAGE_BYTES }
    return this.state
  }

  /** Starts the download (or picks up where one stopped); progress is in status(). */
  async download(): Promise<MissionFootageStatus> {
    if (this.running) return this.state
    const s = await this.status()
    if (s.state === 'ready') return s
    this.state = { state: 'downloading', receivedBytes: s.receivedBytes, totalBytes: FOOTAGE_BYTES }
    this.running = downloadAll(this.files, this.opts.dir, {
      fetch: this.opts.fetch,
      onBytes: (n) => {
        this.state = { state: 'downloading', receivedBytes: n, totalBytes: FOOTAGE_BYTES }
      },
    })
      .then(() => {
        this.state = { state: 'ready', receivedBytes: FOOTAGE_BYTES, totalBytes: FOOTAGE_BYTES }
      })
      .catch((e: unknown) => {
        this.state = { state: 'failed', receivedBytes: this.state.receivedBytes, totalBytes: FOOTAGE_BYTES, error: e instanceof Error ? e.message : String(e) }
      })
      .finally(() => {
        this.running = null
      })
    return this.state
  }

  /** One clip's bytes, checked against its SHA-256. */
  async clip(clip: ClipId): Promise<Uint8Array<ArrayBuffer>> {
    const f = FOOTAGE_FILES.find((x) => x.clip === clip)
    if (!f) throw new Error(`No clip called ${clip}`)
    const bytes = await readFile(join(this.opts.dir, f.path))
    if (createHash('sha256').update(bytes).digest('hex') !== f.sha256) {
      // a file that changed on disk: gone, so the next download fetches it again
      await rm(join(this.opts.dir, f.path), { force: true })
      throw new Error(`${f.path} doesn't match its checksum. Download the footage again.`)
    }
    return new Uint8Array(bytes)
  }
}

export const footageDir = (base: string): string => join(base, 'missions', FOOTAGE_FOLDER)
