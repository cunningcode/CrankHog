import { describe, expect, it } from 'vitest'
import { hex } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { bobbleFor, bobbleLook, BobbleSpring, CoachClock, COACH_SCENE, drawBobbleScene, drawCoachScene, GESTURES, timeWords, type CoachMoment, type Gesture } from './coach-talk'
import { COACH_AVATARS } from './coaches'

const LINE = 'Sir Loin! Pick those trotters UP, recruit.'
const sarge = COACH_AVATARS['drill-sergeant']

/** The clock's moments from `from` to `to`, every `step` ms. */
function run(clock: CoachClock, from: number, to: number, step = 20, o: Parameters<CoachClock['at']>[1] = {}): CoachMoment[] {
  const out: CoachMoment[] = []
  for (let t = from; t <= to; t += step) out.push(clock.at(t, o))
  return out
}

describe('timing a line word by word', () => {
  it('gives every word its turn, longer words longer, a breath after a full stop', () => {
    const { words, done } = timeWords('Go. Absolutely everything, now!', 1000)
    expect(words.map((w) => w.end)).toEqual([3, 14, 26, 31])
    expect(words[0]!.at).toBe(1000)
    for (let i = 1; i < words.length; i++) expect(words[i]!.at).toBeGreaterThanOrEqual(words[i - 1]!.until)
    expect(words[1]!.until - words[1]!.at).toBeGreaterThan(words[0]!.until - words[0]!.at)
    // the pause after "Go." is longer than the one after "everything,"... which is longer than none
    expect(words[1]!.at - words[0]!.until).toBeGreaterThan(words[3]!.at - words[2]!.until)
    expect(done).toBeGreaterThan(words[3]!.until)
  })

  it('stresses a shout and a word in capitals', () => {
    const { words } = timeWords('Pick it UP now!', 0)
    expect(words.map((w) => w.stress)).toEqual([false, false, true, true])
  })
})

describe('the coach talking', () => {
  it('writes the line out as it goes, then shows it whole', () => {
    const clock = new CoachClock(3, 0)
    expect(clock.at(0).shown).toBe(Infinity)
    const ms = clock.say(LINE, 100)
    const moments = run(clock, 100, 100 + ms + 1000)
    const shown = moments.map((m) => m.shown)
    for (let i = 1; i < shown.length; i++) expect(shown[i]).toBeGreaterThanOrEqual(shown[i - 1]!)
    expect(shown[0]).toBeLessThan(LINE.length)
    expect(shown.at(-1)).toBe(Infinity)
  })

  it('moves the mouth: open on the syllables, shut between them', () => {
    const clock = new CoachClock(3, 0)
    const ms = clock.say(LINE, 0)
    const mouths = run(clock, 0, ms, 10).map((m) => m.pose.mouth)
    expect(mouths).toContain('shout')
    expect(mouths.filter((m) => m !== 'shout').length).toBeGreaterThan(5)
  })

  it('makes the hand signal it was asked for', () => {
    const at = (g: Gesture, side: -1 | 1 = 1) => {
      const clock = new CoachClock(5, 0, { roam: false })
      clock.say(LINE, 0, { gesture: g, side })
      return clock.at(400)
    }
    expect(at('cup').pose).toMatchObject({ armL: 'cup', armR: 'cup' })
    expect(at('megaphone', 1).pose).toMatchObject({ armR: 'megaphone', armL: 'hip' })
    expect(at('megaphone', -1).pose).toMatchObject({ armL: 'megaphone', armR: 'hip' })
    const point = at('point', -1)
    expect(['point', 'jab']).toContain(point.pose.armL)
    // looking where they point
    expect(point.pose.look).toBe(-1)
    for (const g of GESTURES) expect(at(g).gesture).toBe(g)
  })

  it('never picks the same hand signal twice running', () => {
    const clock = new CoachClock(9, 0, { roam: false })
    let last: Gesture | null = null
    for (let i = 0; i < 40; i++) {
      const t = i * 20_000
      clock.say('Come on!', t)
      const g = clock.at(t + 50).gesture
      expect(g).not.toBe(last)
      last = g
    }
  })

  it('stands still under Reduce Motion, hands on hips, the whole line up', () => {
    const clock = new CoachClock(3, 0)
    clock.say(LINE, 0)
    const moments = run(clock, 0, 20_000, 100, { still: true, textLength: LINE.length })
    for (const m of moments) {
      expect(m.pose).toMatchObject({ armL: 'hip', armR: 'hip', lift: 0, breath: 0 })
      expect(m.shown).toBe(LINE.length)
      expect([m.x, m.y]).toEqual([moments[0]!.x, moments[0]!.y])
    }
  })
})

describe('the coach roaming the infield', () => {
  it('goes all over it, never off it, stepping as they go', () => {
    const clock = new CoachClock(11, 0)
    const moments = run(clock, 0, 120_000, 50)
    for (const m of moments) {
      expect(m.x).toBeGreaterThanOrEqual(-1)
      expect(m.x).toBeLessThanOrEqual(1)
      expect(m.y).toBeGreaterThanOrEqual(0)
      expect(m.y).toBeLessThanOrEqual(1)
    }
    const xs = moments.map((m) => m.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1)
    const ys = moments.map((m) => m.y)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.4)
    expect(moments.some((m) => m.pose.step === 1)).toBe(true)
    expect(moments.some((m) => m.pose.step === -1)).toBe(true)
    // and stops now and then
    expect(moments.filter((m) => !m.pose.step).length).toBeGreaterThan(moments.length / 5)
  })

  it('keeps walking while they shout', () => {
    const clock = new CoachClock(11, 0)
    // find a walk, then talk in the middle of it
    let t = 0
    while (!clock.at(t).pose.step) t += 20
    clock.say(LINE, t)
    const during = run(clock, t, t + 400, 20)
    expect(during.some((m) => m.pose.step)).toBe(true)
    expect(during.at(-1)!.x).not.toBe(during[0]!.x)
    // facing you to say it
    expect(during.at(-1)!.pose.look).toBe(0)
  })

  it('draws nothing new while they stand idle but breathe and blink (no propeller turning)', () => {
    const clock = new CoachClock(11, 0, { roam: false })
    const moments = run(clock, 0, 10_000, 30)
    for (const m of moments) expect(m.pose.spin).toBe(0)
    // the pose changes a few times a second at most, not every frame
    const changes = moments.filter((m, i) => i > 0 && JSON.stringify(m.pose) !== JSON.stringify(moments[i - 1]!.pose)).length
    expect(changes).toBeLessThan(moments.length / 3)
  })

  it('holds still when told not to roam', () => {
    const clock = new CoachClock(11, 0, { roam: false })
    const moments = run(clock, 0, 60_000, 100)
    expect(new Set(moments.map((m) => `${m.x},${m.y}`)).size).toBe(1)
  })
})

describe('drawing the coach', () => {
  const count = (px: Uint32Array, c: number) => px.reduce((n, v) => n + (v === c ? 1 : 0), 0)

  it('holds a megaphone up, red band and all', () => {
    const clock = new CoachClock(2, 0, { roam: false })
    const band = hex(BRAND.sprinter) >>> 0
    const still = drawCoachScene(sarge.look, sarge.face, clock.at(0), 0)
    clock.say(LINE, 0, { gesture: 'megaphone', side: 1 })
    const loud = drawCoachScene(sarge.look, sarge.face, clock.at(500), 500)
    expect(loud.w).toBe(COACH_SCENE.w)
    expect(loud.h).toBe(COACH_SCENE.h)
    expect(count(loud.px, band)).toBeGreaterThan(count(still.px, band))
  })

  it('gives a coach with no mouth none, shouting or not', () => {
    const slender = COACH_AVATARS['slender-man']
    const clock = new CoachClock(2, 0, { roam: false })
    clock.say(LINE, 0, { gesture: 'clap' })
    const quiet = { ...clock.at(0), pose: { ...clock.at(0).pose, mouth: 'smile' as const } }
    const loud = { ...quiet, pose: { ...quiet.pose, mouth: 'shout' as const } }
    expect([...drawCoachScene(slender.look, slender.face, loud, 0).px]).toEqual([...drawCoachScene(slender.look, slender.face, quiet, 0).px])
  })

  it('stands a bobblehead with no head of its own, its chin on the spring, white gloves on', () => {
    const clock = new CoachClock(2, 0, { roam: false })
    const bobble = bobbleFor({ colour: '#d4af37', length: 1 })
    const scene = drawBobbleScene(bobbleLook(), bobble, clock.at(0), 0)
    // nothing drawn over the chin: that's where the photo head goes
    for (let y = 0; y < scene.chin.y - 1; y++) for (let x = 0; x < scene.body.w; x++) expect(scene.body.px[y * scene.body.w + x]).toBe(0)
    expect(count(scene.arms.px, hex(bobble.hands) >>> 0)).toBeGreaterThan(0)
    expect(count(scene.body.px, hex('#d4af37') >>> 0)).toBeGreaterThan(5)
  })

  it('cups a bobblehead’s hands at its photo’s mouth, higher than a pixel coach’s', () => {
    const clock = new CoachClock(2, 0, { roam: false })
    clock.say(LINE, 0, { gesture: 'cup' })
    const m = clock.at(500)
    const gloves = hex('#f6f6f2') >>> 0
    const scene = drawBobbleScene(bobbleLook(), bobbleFor(), m, 500)
    const top = (art: { w: number; px: Uint32Array }, c: number) => Math.floor(art.px.findIndex((v) => v === c) / art.w)
    expect(top(scene.arms, gloves)).toBeLessThan(scene.chin.y)
  })

  it('drops a bobblehead’s jaw on a shout', () => {
    const clock = new CoachClock(2, 0, { roam: false })
    const ms = clock.say(LINE, 0, { gesture: 'clap' })
    const jaws = run(clock, 0, ms, 10).map((m) => drawBobbleScene(bobbleLook(), bobbleFor(), m, 0).jaw)
    expect(jaws).toContain(1)
    expect(jaws).toContain(0)
  })
})

describe('a bobblehead’s spring', () => {
  it('wobbles when they step, then settles', () => {
    const spring = new BobbleSpring()
    const clock = new CoachClock(2, 0, { roam: false })
    const base = clock.at(0)
    expect(spring.at(0, base).rot).toBe(0)
    const stepped = { ...base, pose: { ...base.pose, step: 1 as const } }
    let biggest = 0
    for (let t = 16; t < 400; t += 16) biggest = Math.max(biggest, Math.abs(spring.at(t, stepped).rot))
    expect(biggest).toBeGreaterThan(1)
    let rot = 0
    for (let t = 400; t < 4000; t += 16) rot = spring.at(t, base).rot
    expect(Math.abs(rot)).toBeLessThan(0.2)
  })

  it('stays put under Reduce Motion', () => {
    const spring = new BobbleSpring()
    const m = new CoachClock(2, 0).at(0)
    expect(spring.at(100, { ...m, pose: { ...m.pose, step: 1 } }, true)).toEqual({ rot: 0, drop: 0 })
  })
})
