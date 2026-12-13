import { describe, expect, it } from 'vitest'
import { AvatarClock, EMOTE_MS, EMOTES, moodFromForm, pickTrick, TRICKS } from './animate'

const run = (clock: AvatarClock, from: number, to: number, step = 80) => {
  const poses = []
  for (let t = from; t <= to; t += step) poses.push(clock.pose(t))
  return poses
}

describe('the avatar clock', () => {
  it('blinks, glances and breathes while it stands there', () => {
    const poses = run(new AvatarClock(1, 0), 0, 30_000)
    expect(poses.some((p) => p.eyes === 'closed')).toBe(true)
    expect(poses.some((p) => p.look !== 0)).toBe(true)
    expect(new Set(poses.map((p) => p.breath)).size).toBe(2)
    // and mostly rests a hand on the bike
    expect(poses.filter((p) => p.armL === 'rest').length).toBeGreaterThan(poses.length * 0.8)
  })

  it('is the same every time for the same seed', () => {
    expect(run(new AvatarClock(5, 0), 0, 10_000)).toEqual(run(new AvatarClock(5, 0), 0, 10_000))
  })

  it('plays an emote, then goes back to standing', () => {
    for (const e of EMOTES) {
      const c = new AvatarClock(2, 0)
      c.play(e, 1000)
      expect(c.playing(1000 + EMOTE_MS[e] / 2)).toBe(e)
      expect(c.playing(1000 + EMOTE_MS[e] + 1)).toBeNull()
    }
    const c = new AvatarClock(2, 0)
    c.play('wave', 0)
    const arms = run(c, 0, 1900).map((p) => p.armR)
    expect(arms).toContain('wave1')
    expect(arms).toContain('wave2')
    const jump = new AvatarClock(2, 0)
    jump.play('jump', 0)
    expect(Math.max(...run(jump, 0, 950, 20).map((p) => p.lift))).toBeGreaterThanOrEqual(7)
    const spin = new AvatarClock(2, 0)
    spin.play('spin', 0)
    expect(Math.min(...run(spin, 0, 1100, 20).map((p) => p.turn))).toBeLessThan(-0.9)
  })

  it('ends a spin facing out, and faces out again whatever cuts one short', () => {
    const c = new AvatarClock(2, 0)
    c.play('spin', 0)
    expect(c.pose(EMOTE_MS.spin - 40).turn).toBeGreaterThan(0.95)
    expect(c.pose(EMOTE_MS.spin + 1).turn).toBe(1)
    c.play('spin', 10_000)
    expect(c.pose(10_000 + EMOTE_MS.spin / 2).turn).toBeLessThan(-0.9)
    c.play('jump', 10_000 + EMOTE_MS.spin / 2)
    expect(c.pose(10_000 + EMOTE_MS.spin / 2 + 1).turn).toBe(1)
  })

  it('holds still under Reduce Motion, but for an emote asked for', () => {
    const c = new AvatarClock(1, 0)
    const still = run(c, 0, 20_000).map((_, i) => c.pose(i * 80, true))
    // the ponytail and the propeller rest too
    expect(new Set(still.map((p) => JSON.stringify(p))).size).toBe(1)
    c.play('wave', 30_000)
    expect(c.pose(30_100, true).armR).toMatch(/wave/)
  })

  it('yawns when tired and hops when fresh', () => {
    const tired = new AvatarClock(3, 0)
    tired.setMood(0.1)
    const t = run(tired, 0, 120_000)
    expect(t.some((p) => p.mouth === 'yawn')).toBe(true)
    expect(t.every((p) => p.lift === 0)).toBe(true)
    const fresh = new AvatarClock(3, 0)
    fresh.setMood(0.95)
    const f = run(fresh, 0, 120_000)
    expect(f.some((p) => p.lift > 0)).toBe(true)
    expect(f.some((p) => p.mouth === 'yawn')).toBe(false)
  })

  it('picks a trick for a click, never the one just done, and waves only on a tap with no mouse to hover', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const t = pickTrick('flex', i / 40)
      expect(t).not.toBe('flex')
      expect(TRICKS).toContain(t)
      seen.add(t)
    }
    expect([...seen].sort()).toEqual(['cheer', 'jump', 'spin'])
    expect(pickTrick(null, 0.999)).toBe('spin')
    const tapped = new Set(Array.from({ length: 50 }, (_, i) => pickTrick(null, i / 50, { canHover: false })))
    expect(tapped.has('wave')).toBe(true)
    // Reduce Motion: no jumping or spinning
    const calm = new Set(Array.from({ length: 50 }, (_, i) => pickTrick(i % 2 ? 'flex' : 'cheer', i / 50, { reduced: true })))
    expect([...calm].sort()).toEqual(['cheer', 'flex'])
  })

  it('never fidgets the same way twice running', () => {
    for (const mood of [0.1, 0.6, 0.95]) {
      const c = new AvatarClock(6, 0)
      c.setMood(mood)
      const seen = c as unknown as { fidget: { kind: string; at: number } | null }
      const kinds: string[] = []
      let at = -1
      for (let t = 0; t < 900_000; t += 80) {
        c.pose(t)
        if (seen.fidget && seen.fidget.at !== at) {
          at = seen.fidget.at
          kinds.push(seen.fidget.kind)
        }
      }
      expect(kinds.length).toBeGreaterThan(20)
      for (let i = 1; i < kinds.length; i++) expect(kinds[i], `${mood} #${i}`).not.toBe(kinds[i - 1])
    }
  })

  it('reads form as mood', () => {
    expect(moodFromForm(null)).toBe(0.6)
    expect(moodFromForm(20)).toBeGreaterThan(0.85)
    expect(moodFromForm(-40)).toBeLessThan(0.2)
  })
})

describe('the shop’s wave styles (core/hogbucks/flair.ts)', () => {
  const STYLES = ['dab', 'salute', 'moonwalk', 'finger-guns', 'flex'] as const
  it('each moves the arms its own way, and ends back at ease', () => {
    const seen = new Set<string>()
    for (const e of STYLES) {
      const c = new AvatarClock(1, 0)
      c.play(e, 0)
      const mid = c.pose(EMOTE_MS[e] / 2)
      seen.add(`${mid.armL}/${mid.armR}`)
      expect(c.playing(EMOTE_MS[e] / 2)).toBe(e)
      expect(c.playing(EMOTE_MS[e] + 1)).toBeNull()
    }
    expect(seen.size).toBe(STYLES.length)
  })

  it('slides on a moonwalk, and holds one still pose under Reduce Motion', () => {
    const c = new AvatarClock(1, 0)
    c.play('moonwalk', 0)
    expect(c.pose(1000).slide).toBeLessThan(0)
    for (const e of STYLES) {
      const s = new AvatarClock(1, 0)
      s.play(e, 0)
      const poses = [0.3, 0.5, 0.7].map((u) => s.pose(EMOTE_MS[e] * u, true))
      expect(new Set(poses.map((p) => `${p.armL}/${p.armR}/${p.slide ?? 0}/${p.step ?? 0}`)).size, e).toBe(1)
      expect(poses[0]!.armL === 'down' && poses[0]!.armR === 'down', e).toBe(false)
    }
  })
})
