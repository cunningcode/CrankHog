import { describe, expect, it } from 'vitest'
import { DEFAULT_BIKE, steadySpeedForPower } from '../physics/bike'
import { IDLE_TICK, type PlanInput, type PlanTick } from '../ride/plan'
import { bridgeAt, courseFromData, type JourneyData } from './course'
import { encodePolyline } from './polyline'
import { FlatRoadLayer } from '../ride/flat-road'
import { JourneyLayer, foldPosition, type JourneyLayerOptions } from './layer'

/** 20 km due north from the Eiffel Tower: flat for 10 km, then a steady 5 % climb. */
function data(): JourneyData {
  const pts: [number, number][] = []
  for (let m = 0; m <= 20_000; m += 500) pts.push([48.8584 + m / 111_195, 2.2945])
  const ele: number[] = []
  for (let m = 0; m <= 20_000; m += 50) ele.push(m <= 10_000 ? 35 : 35 + (m - 10_000) * 0.05)
  return {
    v: 1, id: 'test', name: 'Test Road', kind: 'drop', blurb: '', start: 'Eiffel Tower', end: 'Hilltop', lengthM: 20_000, gainM: 500,
    line: encodePolyline(pts), ele: { stepM: 50, m: ele },
    milestones: [{ m: 5_000, name: 'Village', kind: 'place' }, { m: 20_000, name: 'Hilltop', kind: 'finish' }],
  }
}
const course = courseFromData(data())
const plan = (over: Partial<JourneyLayerOptions> = {}) => new JourneyLayer({ course, journeyId: null, startM: 0, terrain: 'real', rider: {}, gps: true, ...over })
const input = (movingS: number, power: number | null): PlanInput => ({ now: movingS * 1000, movingS, dtS: 0.25, power, cadence: 90, hr: 140 })
function ride(p: JourneyLayer, fromS: number, toS: number, power: number | null, base: PlanTick = IDLE_TICK) {
  const ticks = [p.tick(input(fromS, power), base)]
  for (let k = Math.round(fromS * 4) + 1; k <= Math.round(toS * 4); k++) ticks.push(p.tick(input(k / 4, power), base))
  return ticks
}

describe('JourneyLayer', () => {
  it('builds the course from the shipped format', () => {
    expect(course.lengthM).toBeGreaterThan(19_900)
    expect(course.lengthM).toBeLessThan(20_100)
    expect(course.milestones.map((m) => m.name)).toEqual(['Village', 'Halfway', 'Hilltop'])
  })

  it('keeps the bridges in order along the course, and finds the one under a spot', () => {
    const withBridges = courseFromData({ ...data(), bridges: [{ m: [12_000, 12_400], name: 'High Bridge', structure: 'arch' }, { m: [2_000, 2_060] }] })
    expect(withBridges.bridges.map((b) => Math.round(b.fromM / 10) * 10)).toEqual([2_000, 12_000])
    expect(bridgeAt(withBridges.bridges, 12_200)?.name).toBe('High Bridge')
    expect(bridgeAt(withBridges.bridges, 2_030)?.name).toBeUndefined()
    expect(bridgeAt(withBridges.bridges, 2_030)).not.toBeNull()
    expect(bridgeAt(withBridges.bridges, 5_000)).toBeNull()
    expect(course.bridges).toEqual([])
  })

  it('just for the view, moves along the road but writes nothing of where into the ride', () => {
    const last = ride(plan({ scenery: true, gps: true, startM: 15_000 }), 0, 60, 200).at(-1)!
    expect(last.journey!.positionM).toBeGreaterThan(15_100)
    expect(last.journey!.gradePct).toBeGreaterThan(4)
    // and says so, so the screen doesn't show its climb as the ride's (shownGrade)
    expect(last.journey).toMatchObject({ scenery: true, terrain: 'real' })
    expect(ride(plan({ startM: 15_000 }), 0, 4, 200).at(-1)!.journey).toMatchObject({ scenery: false, terrain: 'real' })
    expect(last.lat).toBeUndefined()
    expect(last.lon).toBeUndefined()
    expect(last.altitude).toBeUndefined()
    expect(last.grade).toBeUndefined()
  })

  it('just for the view, records exactly what a flat road with no journey would, even up a climb', () => {
    const scenery = plan({ scenery: true, startM: 12_000, rider: { riderKg: 60 } })
    const flat = new FlatRoadLayer({ riderKg: 60 })
    // riding, coasting, a dropout, riding again: power until each moving second
    const phases: [number, number | null][] = [[120, 250], [150, 0], [160, null], [200, 180]]
    for (let k = 1; k <= 200 * 4; k++) {
      const power = phases.find(([until]) => k / 4 <= until)![1]
      const got = scenery.tick(input(k / 4, power), IDLE_TICK)
      const want = flat.tick(input(k / 4, power), IDLE_TICK)
      expect(got.speed).toBe(want.speed)
      expect(got.freewheels).toBe(want.freewheels)
      expect(got.desired).toBe(want.desired)
    }
    const last = scenery.tick(input(200.25, 180), IDLE_TICK)
    expect(last.journey!.gradePct).toBeGreaterThan(3)
    expect(last.speed).toBeCloseTo(steadySpeedForPower(180, 0, { ...DEFAULT_BIKE, riderKg: 60 }), 0)
    // the dot follows the distance that speed makes
    expect(last.journey!.rideM).toBeGreaterThan(1000)
  })

  it('just for the view, a bike with only a speed sensor keeps its wheel speed and the dot follows it', () => {
    const p = plan({ scenery: true })
    let t = IDLE_TICK
    for (let k = 1; k <= 240; k++) t = p.tick({ ...input(k / 4, null), cadence: null, speed: 8 }, IDLE_TICK)
    expect('speed' in t).toBe(false)
    expect(t.freewheels).toBeUndefined()
    expect(t.journey!.speedMps).toBe(8)
    expect(t.journey!.rideM).toBeCloseTo(480, 5)
  })

  it('on a journey, a bike with only a speed sensor rides at its wheel speed, and the ride keeps it', () => {
    const p = plan({ startM: 12_000 })
    let t = IDLE_TICK
    for (let k = 1; k <= 240; k++) t = p.tick({ ...input(k / 4, null), cadence: null, speed: 8 }, IDLE_TICK)
    // no virtual speed over the wheel's: the ride records the wheel
    expect('speed' in t).toBe(false)
    expect(t.journey!.speedMps).toBe(8)
    expect(t.journey!.rideM).toBeCloseTo(480, 5)
    // and the journey's road is still in the ride
    expect(t.grade).toBeGreaterThan(3)
    expect(t.lat).toBeGreaterThan(48.8584)
  })

  it('moves at the physics speed for the power on the flat, and writes it as the ride speed and GPS', () => {
    const p = plan()
    const last = ride(p, 0, 300, 200).at(-1)!
    const v = steadySpeedForPower(200, 0, DEFAULT_BIKE)
    expect(last.journey!.speedMps).toBeCloseTo(v, 1)
    expect(last.speed).toBeCloseTo(v, 1)
    expect(last.journey!.rideM).toBeGreaterThan(v * 280)
    expect(last.lat).toBeGreaterThan(48.8584)
    expect(last.lon).toBeCloseTo(2.2945, 4)
  })

  it('is slower up the climb on real terrain, and not on flat terrain', () => {
    const real = ride(plan({ startM: 12_000 }), 0, 120, 200).at(-1)!
    const flat = ride(plan({ startM: 12_000, terrain: 'flat' }), 0, 120, 200).at(-1)!
    expect(real.journey!.gradePct).toBeGreaterThan(3)
    expect(flat.journey!.gradePct).toBe(0)
    expect(real.journey!.speedMps).toBeLessThan(flat.journey!.speedMps * 0.6)
  })

  it('freewheels without power: rolls to a stop on the flat', () => {
    const p = plan()
    ride(p, 0, 120, 250)
    const coasted = ride(p, 120, 600, null).at(-1)!
    expect(coasted.journey!.speedMps).toBeLessThan(0.5)
    expect(coasted.journey!.rideM).toBeGreaterThan(0)
  })

  it('starting from a stop with no power, the flat goes nowhere and a descent rolls, like the road', () => {
    expect(ride(plan(), 0, 120, null).at(-1)!.journey!.rideM).toBe(0)
    // past the end the dot rides back down the 5 % climb
    const downhill = ride(plan({ startM: 20_500 }), 0, 60, null).at(-1)!
    expect(downhill.journey!.gradePct).toBeLessThan(-3)
    expect(downhill.journey!.speedMps).toBeGreaterThan(5)
    expect(downhill.speed).toBeCloseTo(downhill.journey!.speedMps, 5)
  })

  it('stands still and shows 0 while the ride is paused, even on a descent', () => {
    const p = plan({ startM: 20_500 })
    ride(p, 0, 60, 200)
    // moving time stops at 60 s while the wall clock runs on
    let t = p.tick({ now: 61_000, movingS: 60, dtS: 0.25, power: 200, cadence: 90, hr: 140 }, IDLE_TICK)
    expect(t.speed).toBeGreaterThan(5)
    const before = t.journey!.rideM
    p.tick({ now: 63_000, movingS: 60, dtS: 0.25, power: 0, cadence: 0, hr: 140 }, IDLE_TICK)
    t = p.tick({ now: 70_000, movingS: 60, dtS: 0.25, power: null, cadence: null, hr: 140 }, IDLE_TICK)
    expect(t.speed).toBe(0)
    expect(t.journey!.speedMps).toBe(0)
    expect(t.journey!.rideM).toBe(before)
  })

  it('leaves out GPS when the rider turned the track off', () => {
    const last = ride(plan({ gps: false }), 0, 30, 200).at(-1)!
    expect(last.lat).toBeUndefined()
    expect(last.journey!.lat).toBeTypeOf('number')
  })

  it('fires each milestone once, says it, and knows what is next', () => {
    const ticks = ride(plan({ startM: 4_900 }), 0, 60, 250)
    const fired = ticks.filter((t) => t.milestone)
    expect(fired.map((t) => t.milestone!.name)).toEqual(['Village'])
    expect(fired[0]!.cue).toMatch(/^Village · 5 km in/)
    expect(ticks.at(-1)!.journey!.next).toMatchObject({ name: 'Halfway', kind: 'halfway' })
  })

  it('does not celebrate milestones from an earlier ride again', () => {
    const ticks = ride(plan({ startM: 6_000 }), 0, 30, 250)
    expect(ticks.some((t) => t.milestone)).toBe(false)
  })

  it('rides back the way it came past the end', () => {
    expect(foldPosition(500, 1000)).toEqual({ positionM: 500, reversed: false })
    expect(foldPosition(1200, 1000)).toEqual({ positionM: 800, reversed: true })
    expect(foldPosition(2300, 1000)).toEqual({ positionM: 300, reversed: false })
    const ticks = ride(plan({ startM: 19_990 }), 0, 30, 250)
    const t = ticks.at(-1)!
    expect(t.journey!.reversed).toBe(true)
    expect(t.journey!.finished).toBe(true)
    expect(t.journey!.progressM).toBeCloseTo(course.lengthM, 0)
    // and the map goes on for the whole ride: every second still has a place, now heading back south
    expect(ticks.every((k) => typeof k.lat === 'number' && typeof k.lon === 'number')).toBe(true)
    expect(t.lat).toBeLessThan(48.8584 + 20_000 / 111_195)
  })

  it('leaves the trainer, the target and the cues to the ride underneath', () => {
    const base: PlanTick = { ...IDLE_TICK, desired: { mode: 'erg', watts: 250 }, targetW: 250, segmentLabel: 'VO2 1/5', cue: 'Go' }
    const t = plan().tick(input(1, 200), base)
    expect(t.desired).toEqual({ mode: 'erg', watts: 250 })
    expect(t.targetW).toBe(250)
    expect(t.segmentLabel).toBe('VO2 1/5')
    expect(t.cue).toBe('Go')
    expect(t.journey!.name).toBe('Test Road')
  })

  it('leaves the trainer alone, and says so, unless the ride follows the road', () => {
    const t = ride(plan({ startM: 12_000 }), 0, 10, 200).at(-1)!
    expect(t.desired).toBeNull()
    expect(t.journey!.trainerOnRoad).toBe(false)
  })

  describe('Road', () => {
    const onRoad: PlanTick = { ...IDLE_TICK, followsRoad: true }

    it('lets a coast roll on past auto-pause only in Road on real terrain, where the rider rides the real course', () => {
      expect(ride(plan({ startM: 12_000 }), 0, 4, 250, onRoad).at(-1)!.freewheels).toBe(true)
      // ERG, Level or Slope (or a drop from Road): a stop is a stop
      expect(ride(plan({ startM: 12_000 }), 0, 4, 250).at(-1)!.freewheels).toBe(false)
      // flat terrain gives the trainer 0 %, not the course's grade
      expect(ride(plan({ startM: 12_000, terrain: 'flat' }), 0, 4, 250, onRoad).at(-1)!.freewheels).toBe(false)
      expect(ride(plan({ startM: 12_000, scenery: true }), 0, 4, 250, onRoad).at(-1)!.freewheels).toBeUndefined()
    })

    it("gives the trainer the road's grade under the dot, flat then up the climb", () => {
      const flat = ride(plan({ startM: 9_000 }), 0, 4, 250, onRoad).at(-1)!
      expect(flat.desired).toEqual({ mode: 'sim', gradePct: 0 })
      expect(flat.journey!.trainerOnRoad).toBe(true)
      const climb = ride(plan({ startM: 12_000 }), 0, 30, 250, onRoad).at(-1)!
      expect(climb.desired).toEqual({ mode: 'sim', gradePct: climb.journey!.gradePct })
      expect(climb.journey!.gradePct).toBeCloseTo(5, 0)
      // the grade the ride records is the same one
      expect(climb.grade).toBe(climb.journey!.gradePct)
    })

    it('follows the dot from the flat onto the climb as it rides', () => {
      const ticks = ride(plan({ startM: 9_000 }), 0, 300, 250, onRoad)
      const grades = ticks.map((t) => (t.desired as { gradePct: number }).gradePct)
      expect(grades[0]).toBe(0)
      expect(grades.at(-1)).toBeGreaterThan(4)
      // never ahead of the dot: each tick's grade is the one where the dot is
      expect(ticks.every((t) => (t.desired as { gradePct: number }).gradePct === t.journey!.gradePct)).toBe(true)
    })

    it('rides back down past the end of an out-and-back: the climb is a descent the other way', () => {
      const t = ride(plan({ startM: 20_500 }), 0, 10, 100, onRoad).at(-1)!
      expect(t.journey!.reversed).toBe(true)
      expect(t.desired).toEqual({ mode: 'sim', gradePct: t.journey!.gradePct })
      expect(t.journey!.gradePct).toBeLessThan(-4)
    })

    it('on flat terrain the road is flat, climb or not', () => {
      const t = ride(plan({ startM: 12_000, terrain: 'flat' }), 0, 10, 250, onRoad).at(-1)!
      expect(t.desired).toEqual({ mode: 'sim', gradePct: 0 })
      expect(t.journey!.trainerOnRoad).toBe(true)
    })

    it('never on scenery: the trainer stays as the ride had it', () => {
      const t = ride(plan({ startM: 12_000, scenery: true }), 0, 10, 250, onRoad).at(-1)!
      expect(t.desired).toBeNull()
      expect(t.journey!.trainerOnRoad).toBe(false)
      const flatRoad = new FlatRoadLayer({}).tick(input(1, 250), onRoad)
      expect(flatRoad.desired).toBeNull()
    })

    it("an ERG-off step's road becomes the journey's, and ERG steps keep their watts", () => {
      const ergOff: PlanTick = { ...IDLE_TICK, desired: { mode: 'sim', gradePct: 0 }, road: { mode: 'sim', gradePct: 0 }, followsRoad: true, segmentLabel: 'Free ride' }
      const t = ride(plan({ startM: 12_000 }), 0, 10, 250, ergOff).at(-1)!
      expect(t.desired).toEqual({ mode: 'sim', gradePct: t.journey!.gradePct })
      expect(t.road).toEqual(t.desired)
      expect(t.segmentLabel).toBe('Free ride')
      const erg: PlanTick = { ...IDLE_TICK, desired: { mode: 'erg', watts: 280 }, targetW: 280 }
      const e = ride(plan({ startM: 12_000 }), 0, 10, 250, erg).at(-1)!
      expect(e.desired).toEqual({ mode: 'erg', watts: 280 })
      expect(e.road).toBeUndefined()
      expect(e.journey!.trainerOnRoad).toBe(false)
    })

    it("coasting down, a trainer's flywheel spinning down never slows the dot", () => {
      const p = plan({ startM: 20_200 })
      ride(p, 0, 20, 150, onRoad)
      // no pedalling: 0 W while the trainer's flywheel slows and stops, then the power pedals go to sleep (no power
      // reading at all) while the trainer still says its flywheel is standing still
      let t = IDLE_TICK
      for (let k = 21 * 4; k <= 140 * 4; k++) {
        const s = k / 4
        const flywheel = Math.max(0, 9 - (s - 20) * 0.5)
        t = p.tick({ ...input(s, s < 60 ? 0 : null), cadence: s < 60 ? 0 : null, speed: flywheel }, onRoad)
      }
      expect(t.journey!.gradePct).toBeLessThan(-4)
      expect(t.journey!.speedMps).toBeGreaterThan(12)
      expect(t.speed).toBe(t.journey!.speedMps)
      expect(t.desired).toEqual({ mode: 'sim', gradePct: t.journey!.gradePct })
    })

    it('a power meter that dies mid-ride: a minute of coasting, then the dot rides on the wheel that is still turning', () => {
      const p = plan()
      let t = IDLE_TICK
      for (let k = 1; k <= 120 * 4; k++) t = p.tick({ ...input(k / 4, 200), speed: 8 }, IDLE_TICK)
      // the meter's battery goes; the classic trainer's speed sensor still says 8 m/s
      for (let k = 120 * 4 + 1; k <= 170 * 4; k++) t = p.tick({ ...input(k / 4, null), speed: 8 }, IDLE_TICK)
      expect(t.journey!.speedMps).toBeLessThan(7)
      for (let k = 170 * 4 + 1; k <= 200 * 4; k++) t = p.tick({ ...input(k / 4, null), speed: 8 }, IDLE_TICK)
      expect(t.journey!.speedMps).toBe(8)
      expect('speed' in t).toBe(false)
    })
  })

  it('lists the places passed this ride, for the Strava description', () => {
    const p = plan({ startM: 4_900 })
    ride(p, 0, 1800, 250)
    expect(p.passedThisRide).toEqual(['Village'])
  })
})
