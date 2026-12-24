// Makes the frames tests/screenshots/capture.spec.ts records with CRANKHOG_CLIPS=1 into crankhog.app's moving
// pictures: each docs/screenshots/clips/<name>/ becomes <out>/<name>.mp4 (H.264, 1280 wide or CLIP_WIDTH, no sound, starts at once
// for the web) and <name>.jpg, its first frame, as the poster. Needs ffmpeg on the PATH (or FFMPEG=/path/to/ffmpeg).
//   node scripts/site/encode-clips.mjs [out dir, default docs/screenshots/clips/out]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const src = join(root, 'docs/screenshots/clips')
const out = resolve(process.argv[2] ?? join(src, 'out'))
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
mkdirSync(out, { recursive: true })

for (const name of readdirSync(src)) {
  const dir = join(src, name)
  const meta = join(dir, 'frames.json')
  if (!existsSync(meta)) continue
  const { frames, box, view } = JSON.parse(readFileSync(meta, 'utf8'))
  if (frames.length < 2) {
    console.warn(`${name}: ${frames.length} frames, skipped`)
    continue
  }
  // the screencast sends a frame when something changes: hold each until the next, so the clip runs in real time
  const lines = []
  for (let i = 0; i < frames.length; i++) {
    const next = frames[i + 1]?.t ?? frames[i].t + 0.1
    lines.push(`file '${join(dir, frames[i].file)}'`, `duration ${Math.max(0.001, next - frames[i].t).toFixed(3)}`)
  }
  lines.push(`file '${join(dir, frames.at(-1).file)}'`)
  const list = join(dir, 'list.txt')
  writeFileSync(list, lines.join('\n'))
  // an element's clip is cut from the page's frames, which come at the window's device pixels
  const filters = []
  if (box) filters.push(`crop=iw*${(box.width / view.width).toFixed(5)}:ih*${(box.height / view.height).toFixed(5)}:iw*${(box.x / view.width).toFixed(5)}:ih*${(box.y / view.height).toFixed(5)}`)
  filters.push(`scale=${Number(process.env.CLIP_WIDTH) || 1280}:-2:flags=lanczos`, 'fps=30', 'format=yuv420p')
  const mp4 = join(out, `${name}.mp4`)
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', filters.join(','), '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-movflags', '+faststart', mp4])
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', mp4, '-frames:v', '1', '-q:v', '3', join(out, `${name}.jpg`)])
  console.log(`${name}: ${frames.length} frames -> ${mp4}`)
}
