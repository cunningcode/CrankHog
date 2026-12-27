import { describe, expect, it } from 'vitest'
import { DrawWatch, FIRST_FRAME_MS, MAX_REMAKES, mayRemake, NEXT_FRAME_MS, REMAKE_WINDOW_MS } from './draw-watch'

/** Display frames `every` ms apart for `ms`; when it was first called stuck, or null. */
function run(w: DrawWatch, from: number, ms: number, every = 16, opts: { visible?: boolean; draws?: boolean } = {}): number | null {
  for (let t = from; t <= from + ms; t += every) {
    if (opts.draws) w.drew()
    if (w.stuck(t, opts.visible ?? true)) return t - from
  }
  return null
}

describe('DrawWatch', () => {
  it('gives up on a view that never draws', () => {
    const at = run(new DrawWatch(), 0, 60_000)
    expect(at).toBeGreaterThan(FIRST_FRAME_MS)
    expect(at).toBeLessThan(FIRST_FRAME_MS + 100)
  })

  it('never gives up on one that goes on drawing, and notices when it stops', () => {
    const w = new DrawWatch()
    expect(run(w, 0, 120_000, 16, { draws: true })).toBeNull()
    const at = run(w, 120_016, 60_000)
    expect(at).toBeGreaterThan(NEXT_FRAME_MS - 100)
    expect(at).toBeLessThan(NEXT_FRAME_MS + 100)
  })

  it('counts nothing while nobody can see it', () => {
    expect(run(new DrawWatch(), 0, 600_000, 16, { visible: false })).toBeNull()
  })

  it('waits longer for a computer too busy to draw frames at all', () => {
    // a frame every 5 s: half a second of each counts
    expect(run(new DrawWatch(), 0, 120_000, 5_000)).toBeNull()
  })
})

describe('mayRemake', () => {
  it('makes the map again a few times, then leaves it', () => {
    const times: number[] = []
    for (let i = 0; i < MAX_REMAKES; i++) expect(mayRemake(times, i * 1000)).toBe(true)
    expect(mayRemake(times, 5_000)).toBe(false)
    // much later is a new trouble, not the same one
    expect(mayRemake(times, 5_000 + REMAKE_WINDOW_MS)).toBe(true)
  })
})
