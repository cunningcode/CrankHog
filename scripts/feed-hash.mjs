// latest-mac.yml lists each file electron-builder made with its SHA-512 and
// size. The signed release staples the DMG after electron-builder has written
// the feed, which changes the DMG's bytes, so its entry is put right here
// (dist-signed.mjs). Only that file's own lines change; the rest of the feed,
// the zip the updater installs included, is left exactly as it was.

/**
 * The feed with the entry for `url` given `sha512` and `size`. Throws when the
 * feed has no such entry, so a changed feed layout stops the release rather
 * than shipping a wrong hash. Also fixes the top-level `sha512` when the
 * feed's `path` names that file.
 * @param {string} feed
 * @param {string} url
 * @param {string} sha512 base64, as electron-builder writes it
 * @param {number} size
 * @returns {string}
 */
export function withFileHash(feed, url, sha512, size) {
  const lines = feed.split('\n')
  const at = lines.findIndex((l) => l.replace(/^\s*-\s*/, '').trim() === `url: ${url}`)
  if (at < 0) throw new Error(`latest-mac.yml has no entry for ${url}`)
  let hash = false
  let sized = false
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i]
    // the entry ends at the next list item or at a line back at the top level
    if (/^\s*-\s/.test(l) || /^\S/.test(l)) break
    if (/^\s+sha512:/.test(l)) {
      lines[i] = l.replace(/sha512:.*$/, `sha512: ${sha512}`)
      hash = true
    } else if (/^\s+size:/.test(l)) {
      lines[i] = l.replace(/size:.*$/, `size: ${size}`)
      sized = true
    }
  }
  if (!hash || !sized) throw new Error(`latest-mac.yml's entry for ${url} has no sha512 or size`)
  if (lines.some((l) => l.trim() === `path: ${url}`)) {
    const top = lines.findIndex((l) => /^sha512:/.test(l))
    if (top >= 0) lines[top] = `sha512: ${sha512}`
  }
  return lines.join('\n')
}
