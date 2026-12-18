// Operation Hoarfrost's footage: twelve first-person clips (AI-generated with
// DaVinci AI, December 2026), downloaded once on first play and kept for
// offline use, like the natural voices. Every clip starts and ends on one of
// the mission's key frames, so a loop plays seamlessly into itself and a
// branch into the clip it switches to (the director only switches at a clip's
// end). Each file is pinned by its SHA-256, so a host can be swapped without
// trusting it: change FOOTAGE_BASE_URL alone.

/** Where the clips are fetched from: a folder holding every file below by name. Change this one line to host them elsewhere. */
// A branch of CrankHog's own repo, not a release: a release download redirects
// without CORS headers, so the web and iPhone apps couldn't fetch it.
export const FOOTAGE_BASE_URL = 'https://raw.githubusercontent.com/raytfitzgerald/CrankHog/hoarfrost-footage/v1/'

/** The footage set's version: a new set goes in a new folder, so a device never mixes two. */
export const FOOTAGE_VERSION = 1

export type ClipId = 'climb' | 'gust' | 'slip' | 'top-out' | 'creep' | 'close-call' | 'mount-up' | 'alarm' | 'sled' | 'sprint' | 'jump' | 'medal'

/** The key frames: K1 the ice wall, K2 the summit, K3 the treeline over the depot, K4 the sled, K5 the medal ceremony. `end` is a clip that ends mid-motion (the app fades out). */
export type KeyFrame = 'K1' | 'K2' | 'K3' | 'K4' | 'K5' | 'end'

export interface FootageFile {
  clip: ClipId
  path: string
  sha256: string
  size: number
  /** Seconds at normal speed. */
  durationS: number
  from: KeyFrame
  to: KeyFrame
}

export const FOOTAGE_FILES: readonly FootageFile[] = [
  { clip: 'climb', path: 'climb-loop.mp4', sha256: 'da059daf66fd649b5e1a5ca7e225862408a721168b45c7888530bd66e628b2b0', size: 4607745, durationS: 8.042, from: 'K1', to: 'K1' },
  { clip: 'gust', path: 'gust.mp4', sha256: '33fd90ed4daded3e04667cc8cb87e438c155f6b2963581fd9f13dc35bf0802ec', size: 2543979, durationS: 5.042, from: 'K1', to: 'K1' },
  { clip: 'slip', path: 'slip.mp4', sha256: 'af2dc67e394a359497169e30eaefbc906f00a325e64645f726aa9f5ab6cc0ae7', size: 3318443, durationS: 5.042, from: 'K1', to: 'K1' },
  { clip: 'top-out', path: 'top-out.mp4', sha256: '4b729c8a55918aa5f4b783a37a2ea66d7953c82e8f02b256dbc608fef6aadfcf', size: 4759908, durationS: 8.042, from: 'K1', to: 'K2' },
  { clip: 'creep', path: 'creep-loop.mp4', sha256: '85e5630dbb8559c8ea9377817d8af405a9c918b0c15a503ab069dfb18657043a', size: 4899752, durationS: 8.1, from: 'K3', to: 'K3' },
  { clip: 'close-call', path: 'close-call.mp4', sha256: '4aa3b5e69e7e01b4f8d186e2ea1f61ad026eff6fe7524ec37b8f7ee738296963', size: 3032197, durationS: 6, from: 'K3', to: 'K3' },
  { clip: 'mount-up', path: 'mount-up.mp4', sha256: '4f28ed8e7e7b0a963c615ec1a3db2d8e5001ebfa54276fa46c589f00d5f235ae', size: 5091367, durationS: 8.042, from: 'K3', to: 'end' },
  { clip: 'alarm', path: 'alarm.mp4', sha256: 'af7a0d54255d9a346ad740eb3f3b1e2be6d6744108aecaeffdb80d66207c32a4', size: 3948977, durationS: 6.042, from: 'K3', to: 'end' },
  { clip: 'sled', path: 'sled-loop.mp4', sha256: '4bdcaa58d6664453c7e1a7ee89d253ed517c5abf66b9de16d085c228adaf0300', size: 4456301, durationS: 6.042, from: 'K4', to: 'K4' },
  { clip: 'sprint', path: 'sprint.mp4', sha256: '4a89eaa7060bb140d30aae8c986cf84ed509f40cfc6dbeb1ac56e5e5913b3967', size: 5342091, durationS: 7.917, from: 'K4', to: 'K4' },
  { clip: 'jump', path: 'jump.mp4', sha256: 'a807b8d3019515fdfd7338a68c121f039fea8e83234bff77c1e0fad05ac41ab3', size: 4776011, durationS: 8.042, from: 'K4', to: 'end' },
  { clip: 'medal', path: 'medal.mp4', sha256: 'b01025da1bd3016e856ea8fd542ff3e12339bd87b861d9d7bcd9b7370f195e18', size: 5282095, durationS: 8.042, from: 'K5', to: 'end' },
]

/** Bytes to download, all told. */
export const FOOTAGE_BYTES = FOOTAGE_FILES.reduce((s, f) => s + f.size, 0)

/**
 * Clips the App Store build leaves out, never downloading them (Ray, December 2026). The medal ceremony's Hog
 * President caricatures a real politician, and App Review can reject caricatures of real people, which is why the
 * parody coaches stay off the iPhone too (renderer `coach/available.ts`). Without it the ceremony holds on the last
 * frame before it, under the ceremony's words; the Mac and web apps keep it.
 */
export const LEFT_OUT_ON_PHONE: ReadonlySet<ClipId> = new Set<ClipId>(['medal'])

/** The clips this build downloads and plays: all of them, or (`phone`, the App Store build) all but those left out there. */
export function footageFiles(phone: boolean): readonly FootageFile[] {
  return phone ? FOOTAGE_FILES.filter((f) => !LEFT_OUT_ON_PHONE.has(f.clip)) : FOOTAGE_FILES
}

/** Bytes this build downloads. */
export const footageBytes = (phone: boolean): number => footageFiles(phone).reduce((s, f) => s + f.size, 0)

export function clipFile(clip: ClipId): FootageFile {
  return FOOTAGE_FILES.find((f) => f.clip === clip)!
}

/** Seconds a clip takes at normal speed. */
export const clipS = (clip: ClipId): number => clipFile(clip).durationS

/** Each file's address under a base (FOOTAGE_BASE_URL unless the caller hosts them elsewhere). */
export function footageUrl(f: Pick<FootageFile, 'path'>, base: string = FOOTAGE_BASE_URL): string {
  return new URL(f.path, base.endsWith('/') ? base : `${base}/`).href
}
