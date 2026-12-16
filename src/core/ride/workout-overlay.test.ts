import { describe, expect, it } from 'vitest'
import type { PowerTarget, Workout } from '../workout/model'
import { followsPlan, rideTimeline, workoutOverlay } from './workout-overlay'

const ftp = (value: number): PowerTarget => ({ unit: 'ftp', value })
const FTP = 250

// warm-up ramp [0,120) · 3 × (on 60 @105 % / off 60 @55 %) [120,480) · free ride [480,540) · steady [540,600)
const W: Workout = {
  id: 'test:overlay',
  name: 'Overlay test',
  tags: [],
  sportType: 'bike',
  source: 'user',
  segments: [
    { kind: 'ramp', role: 'warmup', durationS: 120, from: ftp(0.5), to: ftp(0.7) },
    { kind: 'intervals', repeat: 3, on: { durationS: 60, power: ftp(1.05) }, off: { durationS: 60, power: ftp(0.55) } },
    { kind: 'freeride', durationS: 60 },
    { kind: 'steady', durationS: 60, power: ftp(0.6) },
  ],
}
const JSON_W = JSON.stringify(W)

/** The plan's watts at each second, as the ride records them (whole watts, null where ERG is off), times `scale`. */
function plannedTargets(scale = 1, n = 600): (number | null)[] {
  const tl = rideTimeline(JSON_W)!
  return Array.from({ length: n }, (_, i) => {
    const step = tl.steps.find((s) => i + 0.5 >= s.startS && i + 0.5 < s.endS)
    if (!step || !step.from || !step.to) return null
    const a = step.from.value * FTP
    const b = step.to.value * FTP
    const w = step.kind === 'ramp' ? a + ((b - a) * (i + 0.5 - step.startS)) / step.durationS : a
    return Math.round(w * scale)
  })
}

const hrOf = (n: number) => Array.from({ length: n }, (_, i) => 110 + Math.round(i / 10))
const powerOf = (t: (number | null)[]) => t.map((w) => (w === null ? 180 : w + 3))

describe('a saved workout ride over its blocks', () => {
  it('puts each second of a ride ridden straight through on the workout’s timeline', () => {
    const targetW = plannedTargets()
    const o = workoutOverlay({ workoutJson: JSON_W, ftpW: FTP, power: powerOf(targetW), hr: hrOf(600), targetW })!
    expect(o.timeline.durationS).toBe(600)
    expect(o.hr).toHaveLength(600)
    expect(o.hr[0]).toBe(110)
    expect(o.hr[599]).toBe(170)
    expect(o.power[130]).toBe(Math.round(1.05 * FTP) + 3)
  })

  it('follows a ride at its own intensity, say 90 %', () => {
    expect(followsPlan(rideTimeline(JSON_W)!, FTP, plannedTargets(0.9))).toBe(true)
  })

  it('draws nothing for a ride that skipped a block, since its seconds no longer sit under theirs', () => {
    // the rider skipped the first interval's minute on: from 120 s the ride is a minute ahead of the plan
    const straight = plannedTargets(1, 660)
    const targetW = [...straight.slice(0, 120), ...straight.slice(180, 660)]
    expect(followsPlan(rideTimeline(JSON_W)!, FTP, targetW)).toBe(false)
    expect(workoutOverlay({ workoutJson: JSON_W, ftpW: FTP, power: powerOf(targetW), hr: hrOf(targetW.length), targetW })).toBeNull()
  })

  it('takes a ride stopped early, the rest left empty', () => {
    const targetW = plannedTargets(1, 300)
    const o = workoutOverlay({ workoutJson: JSON_W, ftpW: FTP, power: powerOf(targetW), hr: hrOf(300), targetW })!
    expect(o.hr[299]).toBe(140)
    expect(o.hr[300]).toBeNull()
    expect(o.hr).toHaveLength(600)
  })

  it('with no targets to go by, takes a ride of about the workout’s length and no longer', () => {
    expect(workoutOverlay({ workoutJson: JSON_W, ftpW: FTP, power: [], hr: hrOf(610) })).not.toBeNull()
    expect(workoutOverlay({ workoutJson: JSON_W, ftpW: FTP, power: [], hr: hrOf(900) })).toBeNull()
  })

  it('has nothing for a ride with no workout, one it can’t read, or no FTP', () => {
    expect(workoutOverlay({ workoutJson: undefined, ftpW: FTP, power: [], hr: hrOf(600) })).toBeNull()
    expect(workoutOverlay({ workoutJson: '{not json', ftpW: FTP, power: [], hr: hrOf(600) })).toBeNull()
    expect(workoutOverlay({ workoutJson: JSON_W, ftpW: 0, power: [], hr: hrOf(600) })).toBeNull()
  })
})
