import { describe, expect, it } from 'vitest'
import { compileWorkout } from '../../workout/compile'
import { CLOSE_CALL_NOISE, HoarfrostDirector, MAX_RATE, MIN_RATE, missionComplete, rateFor, type DirectorView } from './director'
import { clipS, type ClipId } from './footage'
import { ESCAPE_AT_S, GUSTS, hoarfrostWorkout, JUMP_AT_S, LANDED_AT_S, LAP_LABELS, MEDAL_AT_S, MISSION_S, SCENES, SPRINTS, STEALTH_AT_S } from './script'

const FTP = 250

interface Played {
  clip: ClipId
  at: number
}

/**
 * Rides the whole mission at `power(t)` watts, the player playing each clip out at the director's rate, and returns
 * the clips as they started, with the final view.
 */
function ride(power: (t: number) => number | null, opts: { step?: number } = {}): { played: Played[]; view: DirectorView; radio: string[] } {
  const d = new HoarfrostDirector()
  const step = opts.step ?? 0.1
  const played: Played[] = []
  const radio: string[] = []
  let seq = -1
  let left = 0
  let view = d.tick({ t: 0, dtS: 0, powerW: power(0), ftpW: FTP, paused: false })
  for (let t = 0; t <= MISSION_S + 0.5; t = Math.round((t + step) * 1000) / 1000) {
    view = d.tick({ t, dtS: step, powerW: power(t), ftpW: FTP, paused: false })
    if (view.seq !== seq) {
      seq = view.seq
      played.push({ clip: view.clip, at: t })
      left = clipS(view.clip)
    } else if (!view.holding) {
      left -= step * view.rate
      if (left <= 0) view = d.clipEnded(view.seq, t)
      if (view.seq !== seq) {
        seq = view.seq
        played.push({ clip: view.clip, at: t })
        left = clipS(view.clip)
      }
    }
    for (const e of d.drain()) if (e.type === 'radio') radio.push(e.text)
  }
  return { played, view, radio }
}

/** Power that rides each step as written: the climb at 87 %, the gusts at 115 %, quiet in the depot, flat out in the sprints. */
const onPlan = (t: number): number => {
  if (GUSTS.some((g) => t >= g.atS && t < g.atS + g.durationS)) return 1.15 * FTP
  if (t < STEALTH_AT_S) return 0.87 * FTP
  if (t < ESCAPE_AT_S) return 0.45 * FTP
  if (SPRINTS.some((s) => t >= s.atS && t < s.atS + s.durationS)) return 1.5 * FTP
  return 0.65 * FTP
}

const near = (played: Played[], clip: ClipId, at: number, within = 1) => played.some((p) => p.clip === clip && Math.abs(p.at - at) <= within)

describe('the workout', () => {
  it('runs the scenes back to back, 2:51 in all, with a lap for each', () => {
    const w = hoarfrostWorkout()
    const tl = compileWorkout(w)
    expect(tl.durationS).toBe(MISSION_S)
    expect(MISSION_S).toBe(171)
    for (let i = 1; i < SCENES.length; i++) expect(SCENES[i]!.startS).toBe(SCENES[i - 1]!.endS)
    expect(LAP_LABELS).toEqual(['Climb', 'Stealth', 'Escape', 'Ceremony'])
  })

  it('puts a gust step at each gust and a max effort at each sprint', () => {
    const tl = compileWorkout(hoarfrostWorkout())
    const stepAt = (t: number) => tl.steps.find((s) => t >= s.startS && t < s.startS + s.durationS)!
    for (const g of GUSTS) expect(stepAt(g.atS + 1).label).toBe('Gust')
    for (const s of SPRINTS) expect(stepAt(s.atS + 1).kind).toBe('maxeffort')
    expect(stepAt(STEALTH_AT_S + 10).kind).toBe('freeride')
    // the wall is ridden on a slope, not in ERG: the rider's legs set the pace
    expect(stepAt(5)).toMatchObject({ kind: 'freeride', flatRoad: false, gradePct: 6 })
    expect(stepAt(GUSTS[0]!.atS + 1)).toMatchObject({ kind: 'freeride', gradePct: 9 })
  })
})

describe('the director', () => {
  it('rides the running order on plan: gusts, the top out, mount up, the sprints, the jump, the medal', () => {
    const { played, view } = ride(onPlan)
    expect(played[0]).toEqual({ clip: 'climb', at: 0 })
    for (const g of GUSTS) expect(near(played, 'gust', g.atS)).toBe(true)
    expect(near(played, 'top-out', STEALTH_AT_S - 10)).toBe(true)
    expect(played.filter((p) => p.at >= STEALTH_AT_S && p.at < ESCAPE_AT_S && p.clip === 'creep')).toHaveLength(4)
    expect(near(played, 'mount-up', ESCAPE_AT_S - 8)).toBe(true)
    expect(played.some((p) => p.clip === 'alarm')).toBe(false)
    expect(played.some((p) => p.clip === 'slip')).toBe(false)
    // one sprint clip each sprint, lined up within a couple of seconds, and a sled loop between
    for (const s of SPRINTS) expect(played.filter((p) => p.clip === 'sprint' && p.at >= s.atS - 3 && p.at < s.atS + s.durationS)).toHaveLength(1)
    expect(played.filter((p) => p.clip === 'sprint')).toHaveLength(SPRINTS.length)
    expect(near(played, 'jump', JUMP_AT_S, 2)).toBe(true)
    expect(near(played, 'medal', MEDAL_AT_S, 0.2)).toBe(true)
    expect(view.finished).toBe(true)
    expect(view.holding).toBe(true)
  })

  it('starts each scene on its own footage the moment it begins', () => {
    const { played } = ride(onPlan)
    expect(near(played, 'creep', STEALTH_AT_S, 0.15)).toBe(true)
    expect(near(played, 'sled', ESCAPE_AT_S, 0.15)).toBe(true)
  })

  it('slips when the climb is ridden under 80 % of FTP', () => {
    const { played, radio, view } = ride((t) => (t < STEALTH_AT_S ? 0.6 * FTP : onPlan(t)))
    expect(played.some((p) => p.clip === 'slip' && p.at < STEALTH_AT_S)).toBe(true)
    expect(view.slips).toBeGreaterThan(0)
    expect(radio.some((r) => r.includes('slipped'))).toBe(true)
  })

  it('has a close call, then is spotted, when the depot is ridden loud, and goes out by the alarm', () => {
    const { played, view, radio } = ride((t) => (t >= STEALTH_AT_S && t < ESCAPE_AT_S ? 0.9 * FTP : onPlan(t)))
    expect(view.spotted).toBe(true)
    expect(view.closeCallAtS).not.toBeNull()
    expect(view.spottedAtS!).toBeGreaterThan(view.closeCallAtS!)
    expect(played.some((p) => p.clip === 'alarm')).toBe(true)
    expect(played.some((p) => p.clip === 'mount-up')).toBe(false)
    expect(radio.some((r) => r.includes('blown'))).toBe(true)
  })

  it('plays the close call but stays hidden when the rider eases off in time', () => {
    const { played, view } = ride((t) => (t >= STEALTH_AT_S + 4 && t < STEALTH_AT_S + 8 ? 0.75 * FTP : onPlan(t)))
    expect(view.noise).toBeLessThan(CLOSE_CALL_NOISE)
    expect(view.closeCallAtS).not.toBeNull()
    expect(view.spotted).toBe(false)
    expect(played.some((p) => p.clip === 'close-call')).toBe(true)
    expect(played.some((p) => p.clip === 'mount-up')).toBe(true)
  })

  it('keeps the running order at the slowest and fastest rates', () => {
    for (const k of [0.5, 2]) {
      const { played } = ride((t) => onPlan(t) * k)
      expect(played.filter((p) => p.clip === 'top-out' && p.at < STEALTH_AT_S)).toHaveLength(1)
      expect(played.filter((p) => p.clip === 'jump')).toHaveLength(1)
      expect(played.filter((p) => p.clip === 'medal')).toHaveLength(1)
      expect(played.filter((p) => p.clip === 'sprint').length).toBeGreaterThanOrEqual(SPRINTS.length)
    }
  })

  it('holds still with no power reading and never slips for it', () => {
    const { played } = ride(() => null)
    expect(played.some((p) => p.clip === 'slip')).toBe(false)
  })

  it('stops the footage while the ride is paused', () => {
    const d = new HoarfrostDirector()
    d.tick({ t: 5, dtS: 0.1, powerW: 200, ftpW: FTP, paused: false })
    expect(d.tick({ t: 5, dtS: 0.1, powerW: 200, ftpW: FTP, paused: true }).rate).toBe(0)
  })

  it('never goes back a scene when the clock steps back a moment', () => {
    const d = new HoarfrostDirector()
    d.tick({ t: STEALTH_AT_S - 0.5, dtS: 0.1, powerW: 200, ftpW: FTP, paused: false })
    d.tick({ t: STEALTH_AT_S + 0.2, dtS: 0.1, powerW: 200, ftpW: FTP, paused: false })
    expect(d.tick({ t: STEALTH_AT_S - 0.1, dtS: 0.1, powerW: 200, ftpW: FTP, paused: true }).scene).toBe('stealth')
    d.tick({ t: STEALTH_AT_S + 0.3, dtS: 0.1, powerW: 200, ftpW: FTP, paused: false })
    expect(d.drain().filter((e) => e.type === 'scene')).toHaveLength(2)
  })

  it('ignores the end of a clip it has already moved on from', () => {
    const d = new HoarfrostDirector()
    const v = d.tick({ t: 0, dtS: 0, powerW: 200, ftpW: FTP, paused: false })
    expect(d.clipEnded(v.seq + 5, 1).seq).toBe(v.seq)
  })
})

describe('rateFor', () => {
  it('follows the power within 0.7 to 1.3 times, and plays scenes with no effort to match at normal speed', () => {
    expect(rateFor('climb', 0.87 * FTP, FTP)).toBeCloseTo(1)
    expect(rateFor('climb', 2 * FTP, FTP)).toBe(MAX_RATE)
    expect(rateFor('climb', 0, FTP)).toBe(MIN_RATE)
    expect(rateFor('climb', null, FTP)).toBe(1)
    expect(rateFor('medal', 2 * FTP, FTP)).toBe(1)
    expect(rateFor('creep', 2 * FTP, FTP)).toBe(1)
  })
})

describe('missionComplete', () => {
  it('counts a ride that reached the ridge', () => {
    expect(missionComplete(LANDED_AT_S - 40, false)).toBe(false)
    expect(missionComplete(LANDED_AT_S + 1, false)).toBe(true)
    expect(missionComplete(null, true)).toBe(true)
  })
})
