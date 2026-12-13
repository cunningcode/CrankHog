// A friend's Garmin activity copy, read from its bytes (core/community/garmin-share.ts readGarminShare). The copy is
// the friend's own writing, so it's unzipped a slice at a time and given up on past a size no real copy comes near (a
// gzip's own size footer can say anything), then checked field by field.
import { Gunzip } from 'fflate'
import { readGarminShare, type GarminShare } from '@core/community/garmin-share'

/** No copy is near these: an hour is about 50 KB zipped, a day's ultra a few MB. */
const MAX_ZIPPED = 16 * 1024 * 1024
export const MAX_UNZIPPED = 96 * 1024 * 1024
/** Zipped bytes fed at a time: deflate's most is about a thousand to one, so a slice never makes more than ~16 MB at once. */
const SLICE = 16 * 1024

class TooBig extends Error {}

/** The copy, or null when it isn't one this build reads (or unzips to more than `max`). */
export function readGarminCopy(bytes: Uint8Array, max = MAX_UNZIPPED): GarminShare | null {
  const n = bytes.length
  if (n < 18 || n > MAX_ZIPPED || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return null
  const decoder = new TextDecoder()
  let text = ''
  let total = 0
  const gz = new Gunzip((chunk) => {
    total += chunk.length
    if (total > max) throw new TooBig()
    text += decoder.decode(chunk, { stream: true })
  })
  try {
    for (let i = 0; i < n; i += SLICE) gz.push(bytes.subarray(i, Math.min(n, i + SLICE)), i + SLICE >= n)
    text += decoder.decode()
    return readGarminShare(JSON.parse(text))
  } catch {
    return null
  }
}
