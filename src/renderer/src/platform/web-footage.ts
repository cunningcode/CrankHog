// Operation Hoarfrost's footage in the web and iPhone apps: fetched once into
// a cache of its own (the service worker leaves crankhog-footage-* alone),
// each file checked against its SHA-256 before it's kept and again as it's
// read. The host has to let a browser fetch it (CORS): raw.githubusercontent.com
// does, a release download does not. Without Cache Storage it's kept in memory until the page goes.
import { FOOTAGE_BASE_URL, FOOTAGE_VERSION, footageBytes, footageFiles, footageUrl, type ClipId, type FootageFile } from '@core/missions/hoarfrost'
import type { MissionFootageStatus } from '@shared/ipc/contract'
import { isNative } from './native'

const CACHE = `crankhog-footage-hoarfrost-v${FOOTAGE_VERSION}`
// the App Store build never fetches the clips it leaves out (core/missions/hoarfrost/footage.ts); asked when used,
// never as this module loads, which is before a test's mock of native.ts can answer
const files = () => footageFiles(isNative())
const total = () => footageBytes(isNative())

const memory = new Map<string, Uint8Array<ArrayBuffer>>()
let state: MissionFootageStatus = { state: 'absent', receivedBytes: 0, totalBytes: 0 } // the real total once footageStatus has run
let running: Promise<void> | null = null

const hasCaches = (): boolean => typeof caches !== 'undefined'
const urlOf = (f: FootageFile) => footageUrl(f, FOOTAGE_BASE_URL)

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function kept(f: FootageFile): Promise<Uint8Array<ArrayBuffer> | null> {
  if (memory.has(f.path)) return memory.get(f.path)!
  if (!hasCaches()) return null
  const hit = await (await caches.open(CACHE)).match(urlOf(f))
  return hit ? new Uint8Array(await hit.arrayBuffer()) : null
}

async function has(f: FootageFile): Promise<boolean> {
  if (memory.has(f.path)) return true
  if (!hasCaches()) return false
  return !!(await (await caches.open(CACHE)).match(urlOf(f)))
}

async function keep(f: FootageFile, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  if (hasCaches()) {
    try {
      await (await caches.open(CACHE)).put(urlOf(f), new Response(bytes as BodyInit, { headers: { 'content-type': 'video/mp4' } }))
      return
    } catch {
      // a full or private-mode cache: keep it for this visit
    }
  }
  memory.set(f.path, bytes)
}

export async function footageStatus(): Promise<MissionFootageStatus> {
  if (running) return state
  let have = 0
  for (const f of files()) if (await has(f)) have += f.size
  state = have === total() ? { state: 'ready', receivedBytes: have, totalBytes: total() } : state.state === 'failed' ? state : { state: 'absent', receivedBytes: have, totalBytes: total() }
  return state
}

async function fetchOne(f: FootageFile, done: number): Promise<void> {
  const res = await fetch(urlOf(f))
  if (!res.ok || !res.body) throw new Error(`${f.path}: the server answered ${res.status}`)
  const bytes = new Uint8Array(f.size)
  let n = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done: end, value } = await reader.read()
    if (end) break
    if (n + value.length > f.size) throw new Error(`${f.path} is bigger than expected`)
    bytes.set(value, n)
    n += value.length
    state = { state: 'downloading', receivedBytes: done + n, totalBytes: total() }
  }
  if (n !== f.size) throw new Error(`${f.path}: the download stopped at ${n} of ${f.size} bytes`)
  if ((await sha256(bytes)) !== f.sha256) throw new Error(`${f.path} didn't match its checksum`)
  await keep(f, bytes)
}

export async function downloadFootage(): Promise<MissionFootageStatus> {
  if (running) return state
  const s = await footageStatus()
  if (s.state === 'ready') return s
  state = { state: 'downloading', receivedBytes: s.receivedBytes, totalBytes: total() }
  running = (async () => {
    let done = 0
    for (const f of files()) {
      if (!(await has(f))) await fetchOne(f, done)
      done += f.size
    }
  })()
    .then(() => {
      state = { state: 'ready', receivedBytes: total(), totalBytes: total() }
    })
    .catch((e: unknown) => {
      state = { state: 'failed', receivedBytes: state.receivedBytes, totalBytes: total(), error: e instanceof Error ? e.message : String(e) }
    })
    .finally(() => {
      running = null
    })
  return state
}

export async function footageClip(clip: ClipId): Promise<Uint8Array<ArrayBuffer>> {
  const f = files().find((x) => x.clip === clip)
  if (!f) throw new Error(`No clip called ${clip}`)
  const bytes = await kept(f)
  if (!bytes) throw new Error('The mission’s footage isn’t downloaded.')
  if ((await sha256(bytes)) !== f.sha256) throw new Error(`${f.path} doesn't match its checksum. Download the footage again.`)
  return bytes
}
