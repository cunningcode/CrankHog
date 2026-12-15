import { describe, expect, it } from 'vitest'
import { stepCamera, type CameraState } from './camera'

/** A little generator of the same numbers every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** The rider's speed, m/s: about 8, wandering as legs and gradients do. */
const riderSpeed = (tS: number) => 8 + 0.4 * Math.sin((2 * Math.PI * tS) / 9) + 0.15 * Math.sin((2 * Math.PI * tS) / 2.3)

interface Tick {
  at: number
  speed: number
  /** The ride's distance as the screen is told it, when it is. */
  reading: number | null
}

/**
 * The ride as the screen hears it (live-engine.ts, recorder.ts, ride-runner.ts): an engine tick every 250 ms, a few
 * ms late and now and then tens; the distance counted at the end of each second of moving time, at the first tick
 * after it; and the screen told it, rounded to the metre (session.ts `snapshot`), at the first tick a second or more
 * after it was last told, so when it hears changes by a quarter second at a time. With ticks a hair early (`early`),
 * as a ride in the web app showed them, the screen hears every 1.25 s more often than not, and every few readings
 * two seconds' distance at once: 7, 7, 8, 14, 8 m at 6 m/s.
 */
function rideTicks(seed: number, durS: number, speed = riderSpeed, speedShown = (v: number) => v, early = false): { ticks: Tick[]; truthAt: (ms: number) => number } {
  const r = rng(seed)
  const ticks: Tick[] = []
  let dist = 0
  let slotEnd = 1000
  let told = -Infinity
  for (let k = 0; k * 250 < durS * 1000; k++) {
    const at = early ? k * 249.9 + r() * 0.3 : k * 250 + r() * 6 + (r() < 0.05 ? 30 + r() * 40 : 0)
    while (slotEnd <= at) {
      let sum = 0
      for (let i = 0; i < 10; i++) sum += speed((slotEnd - 1000 + i * 100 + 50) / 1000)
      dist += sum / 10
      slotEnd += 1000
    }
    let reading: number | null = null
    if (at - told >= 1000) {
      told = at
      reading = Math.round(dist)
    }
    ticks.push({ at, speed: speedShown(speed(at / 1000)), reading })
  }
  // where the rider really is: the integral of their speed, every 10 ms
  const sums = [0]
  for (let t = 0; t < durS * 1000; t += 10) sums.push(sums.at(-1)! + speed((t + 5) / 1000) / 100)
  const truthAt = (ms: number) => {
    const i = Math.min(sums.length - 2, Math.floor(ms / 10))
    return sums[i]! + (sums[i + 1]! - sums[i]!) * (ms / 10 - i)
  }
  return { ticks, truthAt }
}

/** The frame loop (use-pixel-loop.ts) at `fps`, on a display of `hz`: the camera at each frame drawn. */
function frames(ticks: Tick[], durS: number, fps: number, hz = 60) {
  const out: { at: number; cam: CameraState; speed: number }[] = []
  let ti = 0
  let speed = 0
  let target: number | null = null
  let reading = { m: null as number | null, at: 0 }
  let cam: CameraState = { m: 0, v: 0 }
  let last = 0
  let prev = 0
  for (let j = 1; j * (1000 / hz) < durS * 1000; j++) {
    const now = j * (1000 / hz)
    while (ti < ticks.length && ticks[ti]!.at <= now) {
      speed = ticks[ti]!.speed
      if (ticks[ti]!.reading !== null) target = ticks[ti]!.reading
      ti++
    }
    if (now - prev < 1000 / fps - 4) continue
    prev = now
    const dt = last === 0 ? 0 : (now - last) / 1000
    last = now
    if (target !== reading.m) reading = { m: target, at: now }
    cam = stepCamera(cam, target, speed, dt, (now - reading.at) / 1000)
    out.push({ at: now, cam, speed })
  }
  return out
}

describe('the camera', () => {
  it('rolls at the rider’s speed frame after frame, however the once-a-second distance comes', () => {
    for (const [seed, early] of [[3, false], [11, false], [29, false], [3, true], [11, true]] as const) {
      const { ticks, truthAt } = rideTicks(seed, 90, riderSpeed, (v) => v, early)
      const fr = frames(ticks, 90, 60).filter((f) => f.at > 10_000)
      for (let i = 1; i < fr.length; i++) {
        const v = (fr[i]!.cam.m - fr[i - 1]!.cam.m) / ((fr[i]!.at - fr[i - 1]!.at) / 1000)
        // it surged to 2.6 times the rider's speed and sagged to a third of it, aiming at each reading as it came
        expect(v / riderSpeed(fr[i]!.at / 1000)).toBeGreaterThan(0.93)
        expect(v / riderSpeed(fr[i]!.at / 1000)).toBeLessThan(1.07)
      }
      // and the distance boards stay true: a few metres behind the rider at most, never ahead
      for (const f of fr) {
        const gap = truthAt(f.at) - f.cam.m
        expect(gap).toBeGreaterThan(-2)
        expect(gap).toBeLessThan(12)
      }
    }
  })

  it('takes a change of speed smoothly, the same at 30 frames a second as at 60', () => {
    const surge = (tS: number) => (tS < 20 ? 7 : 11)
    const { ticks } = rideTicks(5, 40, surge)
    const at60 = frames(ticks, 40, 60)
    const at30 = frames(ticks, 40, 30)
    // the pace climbs from 7 to 11 m/s with no step bigger than a frame's share of the ease
    for (let i = 1; i < at60.length; i++) expect(Math.abs(at60[i]!.cam.v - at60[i - 1]!.cam.v)).toBeLessThan(0.3)
    const near = (t: number, list: typeof at60) => list.reduce((a, b) => (Math.abs(b.at - t) < Math.abs(a.at - t) ? b : a))
    for (const t of [21_000, 25_000, 39_000]) expect(Math.abs(near(t, at60).cam.m - near(t, at30).cam.m)).toBeLessThan(0.5)
    expect(near(30_000, at60).cam.v).toBeCloseTo(11, 0)
  })

  it('keeps to the readings when the speed it’s given is well off them, never running away or jumping', () => {
    // a speed a third too high, then a third too low, than what the distance counts
    for (const k of [4 / 3, 2 / 3]) {
      const { ticks } = rideTicks(7, 120, riderSpeed, (v) => v * k)
      const fr = frames(ticks, 120, 60)
      let target = 0
      let ti = 0
      for (let i = 1; i < fr.length; i++) {
        while (ti < ticks.length && ticks[ti]!.at <= fr[i]!.at) target = ticks[ti++]!.reading ?? target
        expect(fr[i]!.cam.m - fr[i - 1]!.cam.m).toBeLessThan(0.5)
        expect(fr[i]!.cam.m).toBeGreaterThanOrEqual(fr[i - 1]!.cam.m)
        if (fr[i]!.at > 10_000) expect(Math.abs(target - fr[i]!.cam.m)).toBeLessThan(30)
      }
    }
  })

  it('rolls to a stop when the rider stops, never backwards, and starts again gently', () => {
    let cam: CameraState = { m: 100, v: 8 }
    const at: number[] = []
    for (let i = 0; i < 120; i++) {
      const next = stepCamera(cam, 104, 0, 1 / 60, i / 60)
      expect(next.m).toBeGreaterThanOrEqual(cam.m)
      cam = next
      at.push(cam.v)
    }
    expect(at[30]!).toBeGreaterThan(1)
    expect(cam.v).toBeLessThan(1.2)
    expect(cam.m - 100).toBeLessThan(6)
    // held still at a distance behind it: it stays put rather than reversing
    expect(stepCamera({ m: 100, v: 0 }, 97, 0, 0.1).m).toBe(100)
    // and pedalling again, the pace builds over the ease rather than all at once
    expect(stepCamera({ m: 100, v: 0 }, 100, 8, 1 / 60).v).toBeLessThan(0.5)
  })

  it('goes straight to a new ride, or to a ride it was held off while out of sight, rather than racing there', () => {
    expect(stepCamera({ m: 5000, v: 8 }, 0, 0, 0.1)).toEqual({ m: 0, v: 0 })
    expect(stepCamera({ m: 1000, v: 0 }, 3000, 8, 1 / 30)).toEqual({ m: 3000, v: 8 })
  })

  it('comes to rest not far past a reading that stops coming (a stalled ride), however long it rolls', () => {
    let cam: CameraState = { m: 100, v: 8 }
    for (let i = 1; i <= 60 * 60; i++) cam = stepCamera(cam, 100, 8, 1 / 60, i / 60)
    expect(cam.v).toBeLessThan(0.5)
    expect(cam.m).toBeLessThan(100 + 45)
  })
})
