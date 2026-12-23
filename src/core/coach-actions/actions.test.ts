import { describe, expect, it } from 'vitest'
import type { DayMark } from '../workout/plan'
import { calendarDiff, describeOp, readProposal, relayNotes, resolveProposal, type ActionWorld, type Proposal } from './actions'
import { byRef, refOf } from './refs'

const world = (over: Partial<ActionWorld> = {}): ActionWorld => ({
  today: '2026-11-17',
  entries: [
    { id: 'e-thr', date: '2026-11-18', name: 'Threshold 2x20', sport: 'ride', planId: 'p1' },
    { id: 'e-run', date: '2026-11-19', name: 'Easy run', sport: 'run' },
    { id: 'e-old', date: '2026-11-16', name: 'Sweet spot', sport: 'ride', done: true },
  ],
  marks: [{ id: 'race', date: '2027-05-02', kind: 'event', name: 'Gran fondo', priority: 'A' } satisfies DayMark, { id: 'off', date: '2026-11-21', kind: 'rest' }],
  workouts: [
    { id: 'w-ss', name: 'Sweet Spot 3x15', sport: 'ride' },
    { id: 's-css', name: 'CSS 10x100', sport: 'swim' },
  ],
  ...over,
})
const c = (id: string) => refOf('c', id)
const m = (id: string) => refOf('m', id)
const day = (d: string) => d
const proposal = (actions: unknown[], summary = 'Changes'): Proposal => {
  const r = readProposal({ summary, actions })
  if (!r.ok) throw new Error(r.error)
  return r.proposal
}

describe('a gym session logged with its sets', () => {
  const at = { today: '2026-11-18', entries: [], marks: [], workouts: [] }
  const log = (sets: string, sport = 'other') => resolveProposal({ summary: 's', actions: [{ type: 'log_activity', date: '2026-11-18', sport, name: 'Legs', minutes: 50, effort: 'hard', sets }] } as Proposal, at)
  it('keeps them with it, and says them on the card', () => {
    const r = log('Back squat 3x8 @84kg\nPush-up 20, 15 to failure')
    expect(r.problems).toEqual([])
    expect(r.ops[0]).toMatchObject({ op: 'log', sets: { exercises: [{ name: 'Back squat', sets: [{ reps: 8, weightKg: 84 }, {}, {}] }, { name: 'Push-up', sets: [{ reps: 20 }, { reps: 15, kind: 'max', left: 0 }] }] } })
    expect(describeOp(r.ops[0]!, (d) => d)).toContain('Back squat 3 × 8 @ 84 kg; Push-up 20; 15 (0 left) max')
  })
  it('logs nothing from sets it can’t read whole', () => {
    for (const r of [log('Back squat, quite a lot'), log('3x8'), log('Back squat 3x8', 'run')]) {
      expect(r.ops).toEqual([])
      expect(r.problems).toHaveLength(1)
    }
  })
})

describe('refs', () => {
  it('are short, stable and find what they name', () => {
    expect(refOf('c', 'plan-p1-i2')).toMatch(/^c[0-9a-z]{7}$/)
    expect(refOf('c', 'plan-p1-i2')).toBe(refOf('c', 'plan-p1-i2'))
    expect(refOf('c', 'plan-p1-i2')).not.toBe(refOf('m', 'plan-p1-i2'))
    expect(byRef('c', [{ id: 'a' }, { id: 'b' }], ` ${refOf('c', 'b').toUpperCase()} `)).toEqual({ id: 'b' })
    expect(byRef('c', [{ id: 'a' }], 'c0000000')).toBeUndefined()
  })
})

describe('readProposal', () => {
  it('reads sports, efforts and kinds in any case, and one bare action as a list of one', () => {
    const r = readProposal({ type: 'add_session', date: '2026-11-20', sport: 'Ride', name: 'Spin', minutes: 45, effort: 'Easy' })
    expect(r).toMatchObject({ ok: true, proposal: { summary: '', actions: [{ type: 'add_session', sport: 'bike', effort: 'easy' }] } })
    expect(readProposal({ summary: 's', actions: [{ type: 'Move', ref: 'c1', to: '2026-11-20' }] }).ok).toBe(true)
  })

  it('says what is wrong with one that does not fit, and refuses none or too many', () => {
    expect(readProposal({ summary: 's', actions: [{ type: 'teleport' }] })).toMatchObject({ ok: false, error: expect.stringContaining('actions.0') })
    expect(readProposal({ summary: 's', actions: [] })).toEqual({ ok: false, error: 'The coach proposed no changes.' })
    expect(readProposal({ summary: 's', actions: Array.from({ length: 61 }, () => ({ type: 'remove', ref: 'c1' })) }).ok).toBe(false)
    expect(readProposal('move it').ok).toBe(false)
  })
})

describe('resolveProposal', () => {
  it('moves, swaps and removes planned sessions by ref, and shows the days before and after', () => {
    const r = resolveProposal(proposal([{ type: 'swap', ref: c('e-thr'), with: c('e-run') }, { type: 'move', ref: c('e-run'), to: '2026-11-22' }]), world())
    expect(r.problems).toEqual([])
    expect(r.ops.map((o) => o.op)).toEqual(['move', 'move', 'move'])
    expect(r.diff.map((d) => d.date)).toEqual(['2026-11-18', '2026-11-19', '2026-11-22'])
    const wed = r.diff.find((d) => d.date === '2026-11-18')!
    expect(wed.rows).toEqual([
      { name: 'Threshold 2x20', sport: 'ride', change: 'removed' },
      { name: 'Easy run', sport: 'run', change: 'added' },
    ])
  })

  it('refuses a ref that is not there, a session already done, and a day that is not a day', () => {
    const r = resolveProposal(proposal([{ type: 'remove', ref: 'cnothere' }, { type: 'move', ref: c('e-old'), to: '2026-11-20' }, { type: 'move', ref: c('e-run'), to: '2026-02-30' }]), world())
    expect(r.ops).toEqual([])
    expect(r.problems).toEqual(["Change 1: There's no session cnothere on the calendar.", 'Change 2: Sweet spot on 2026-11-16 is done already.', 'Change 3: "2026-02-30" isn\'t a day.'])
    expect(r.diff).toEqual([])
  })

  it('makes workouts and sessions, plans library workouts by name, and needs steps or a length', () => {
    const r = resolveProposal(
      proposal([
        { type: 'create_workout', date: '2026-11-20', sport: 'bike', name: 'VO2 5x4', steps: '- 10m ramp 50-75%\n5x\n- 4m 115%\n- 4m 50%' },
        { type: 'create_workout', sport: 'run', name: 'Hills', steps: '- 10m Z2 HR' },
        { type: 'add_session', date: '2026-11-20', sport: 'other', name: 'Squash', minutes: 60, effort: 'hard' },
        { type: 'schedule_workout', date: '2026-11-23', workout: 'sweet spot 3X15' },
      ]),
      world(),
    )
    expect(r.problems).toEqual([])
    expect(r.ops).toMatchObject([
      { op: 'create', date: '2026-11-20', session: { sport: 'bike', name: 'VO2 5x4' } },
      { op: 'create', session: { sport: 'run' } },
      { op: 'add-session', session: { minutes: 60, effort: 'hard' } },
      { op: 'schedule', workout: { id: 'w-ss' } },
    ])
    expect(r.ops[1]).not.toHaveProperty('date')
    const bad = resolveProposal(
      proposal([
        { type: 'create_workout', sport: 'bike', name: 'Empty', steps: '  ' },
        { type: 'schedule_workout', date: '2026-11-23', workout: 'Nope' },
        { type: 'replace', ref: c('e-run'), sport: 'run', name: 'Shorter', steps: '' },
      ]),
      world(),
    )
    expect(bad.problems).toEqual(['Change 1: Empty has no steps.', 'Change 2: There\'s no workout called "Nope" in your library.', 'Change 3: Shorter needs steps, or minutes and an effort.'])
  })

  it('marks days off without doubling a day already marked, and refuses a range that ends first', () => {
    const r = resolveProposal(proposal([{ type: 'days_off', kind: 'rest', from: '2026-11-20', to: '2026-11-22', note: 'Wrecked' }]), world())
    expect(r.ops).toEqual([{ op: 'days-off', kind: 'rest', dates: ['2026-11-20', '2026-11-22'], note: 'Wrecked' }])
    expect(r.diff.flatMap((d) => d.marks)).toEqual([
      { label: 'Rest day', change: 'added' },
      { label: 'Rest day', change: 'added' },
    ])
    expect(resolveProposal(proposal([{ type: 'days_off', kind: 'sick', from: '2026-11-22', to: '2026-11-20' }]), world()).problems[0]).toContain('end')
  })

  it('adds, changes and removes events and days off', () => {
    const r = resolveProposal(
      proposal([
        { type: 'add_event', name: 'Club TT', date: '2027-03-01', priority: 'c' },
        { type: 'change_event', ref: m('race'), date: '2027-05-09' },
        { type: 'remove_day_mark', ref: m('off') },
      ]),
      world(),
    )
    expect(r.problems).toEqual([])
    expect(r.ops).toMatchObject([{ op: 'add-event', priority: 'C' }, { op: 'change-event', patch: { date: '2027-05-09' } }, { op: 'remove-mark', mark: { id: 'off' } }])
    expect(relayNotes(r.ops, world())).toEqual(['Plans built to this event re-lay to its new date.'])
    expect(resolveProposal(proposal([{ type: 'change_event', ref: m('off'), name: 'x' }]), world()).problems).toEqual([`${m('off')} is a rest day, not an event.`])
    expect(resolveProposal(proposal([{ type: 'change_event', ref: m('race'), name: 'Gran fondo', priority: 'A' }]), world()).problems).toEqual(["It doesn't change Gran fondo."])
  })

  it('changes only the priority of the crew’s race, which the crew page keeps on the calendar', () => {
    const crew: DayMark = { id: 'crew-race-r1', date: '2027-05-02', kind: 'event', name: 'Gran fondo', priority: 'A' }
    const w = { ...world(), marks: [...world().marks, crew] }
    const own = resolveProposal(proposal([{ type: 'remove_day_mark', ref: m('race') }, { type: 'change_event', ref: m('crew-race-r1'), priority: 'B' }]), w)
    expect(own.problems).toEqual([])
    expect(own.ops).toMatchObject([{ op: 'remove-mark', mark: { id: 'race' } }, { op: 'change-event', mark: { id: 'crew-race-r1' }, patch: { priority: 'B' } }])
    expect(resolveProposal(proposal([{ type: 'remove_day_mark', ref: m('crew-race-r1') }]), w).problems).toEqual([
      "Gran fondo is the crew's race: it stays on the calendar while the rider is in it. Leave the race on the crew's page to take it off.",
    ])
    for (const change of [{ date: '2027-05-09' }, { name: 'Fondo' }]) {
      expect(resolveProposal(proposal([{ type: 'change_event', ref: m('crew-race-r1'), ...change }]), w).problems).toEqual([
        "Gran fondo is the crew's race: its day and name come from the crew's page. Only its priority can change here.",
      ])
    }
  })

  it('logs only what has happened, and sets only sensible thresholds', () => {
    const r = resolveProposal(
      proposal([
        { type: 'log_activity', date: '2026-11-17', sport: 'other', name: 'Squash', minutes: 60, effort: 'hard', distanceKm: null },
        { type: 'set_thresholds', ftpW: 262, runThresholdPace: '4:30/km', swimCss: '1:45' },
      ]),
      world(),
    )
    expect(r.problems).toEqual([])
    expect(r.ops).toEqual([
      { op: 'log', date: '2026-11-17', session: { sport: 'other', name: 'Squash', steps: '', minutes: 60, effort: 'hard' }, distanceM: null },
      { op: 'thresholds', ftpW: 262, profile: { runThresholdPaceSPerKm: 270, swimCssSPer100m: 105 } },
    ])
    const bad = resolveProposal(proposal([{ type: 'log_activity', date: '2026-11-18', sport: 'run', name: 'Run', minutes: 30, effort: 'easy' }, { type: 'set_thresholds', ftpW: 4000 }, { type: 'set_thresholds' }]), world())
    expect(bad.problems).toEqual(["Change 1: 2026-11-18 hasn't happened yet: log it on the day, or plan it instead.", "Change 2: 4000 isn't a sensible FTP in watts.", 'Change 3: It changes no threshold.'])
  })

  it('says what plan sessions days off move', () => {
    const r = resolveProposal(proposal([{ type: 'days_off', kind: 'travel', from: '2026-11-18', to: '2026-11-19' }]), world())
    expect(relayNotes(r.ops, world())).toEqual(['Plan sessions on that day move to the next free training day.'])
  })
})

describe('describeOp', () => {
  it('says each change plainly', () => {
    const w = world()
    const lines = resolveProposal(
      proposal([
        { type: 'move', ref: c('e-thr'), to: '2026-11-20' },
        { type: 'replace', ref: c('e-run'), sport: 'run', name: 'Recovery jog', steps: '', minutes: 30, effort: 'easy' },
        { type: 'days_off', kind: 'sick', from: '2026-11-23', to: '2026-11-25' },
        { type: 'set_thresholds', ftpW: 262, lthr: 168 },
        { type: 'log_activity', date: '2026-11-16', sport: 'swim', name: 'Pool swim', minutes: 45, effort: 'moderate', distanceKm: 2 },
      ]),
      w,
    ).ops.map((o) => describeOp(o, day))
    expect(lines).toEqual([
      'Move Threshold 2x20 from 2026-11-18 to 2026-11-20',
      'Change Easy run on 2026-11-19 to Recovery jog, 30 min easy',
      'Mark 3 days, 2026-11-23 to 2026-11-25, as sick days',
      'Set FTP 262 W, threshold heart rate 168 bpm from today',
      'Log Pool swim, 45 min moderate, 2000 m, on 2026-11-16',
    ])
  })
})

describe('calendarDiff', () => {
  it('leaves out days nothing changes, and a move to the same day', () => {
    const w = world()
    expect(calendarDiff([{ op: 'move', entry: w.entries[1]!, to: '2026-11-19' }], w)).toEqual([])
  })
})

describe('what is refused, and what comes with a warning', () => {
  const w = () =>
    world({
      entries: [
        { id: 'e-missed', date: '2026-11-15', name: 'Missed tempo', sport: 'ride' },
        { id: 'e-icu', date: '2026-11-20', name: 'Club run', sport: 'run', fromIntervals: true },
        { id: 'e-run', date: '2026-11-19', name: 'Easy run', sport: 'run' },
      ],
    })

  it('plans nothing on a day that has passed, and leaves a past session as it is', () => {
    const r = resolveProposal(
      proposal([
        { type: 'add_session', date: '2026-11-16', sport: 'other', name: 'Yoga', minutes: 30, effort: 'easy' },
        { type: 'create_workout', date: '2026-11-10', sport: 'bike', name: 'Old', steps: '- 1h 65%' },
        { type: 'schedule_workout', date: '2026-11-01', workout: 'CSS 10x100' },
        { type: 'move', ref: c('e-run'), to: '2026-11-16' },
        { type: 'replace', ref: c('e-missed'), sport: 'bike', name: 'Easier', steps: '- 30m 60%' },
        { type: 'swap', ref: c('e-missed'), with: c('e-run') },
      ]),
      w(),
    )
    expect(r.ops).toEqual([])
    expect(r.problems).toEqual([
      'Change 1: 2026-11-16 has passed, so nothing can be planned on it.',
      'Change 2: 2026-11-10 has passed, so nothing can be planned on it.',
      'Change 3: 2026-11-01 has passed, so nothing can be planned on it.',
      'Change 4: 2026-11-16 has passed, so nothing can be planned on it.',
      "Change 5: 2026-11-15 has passed, so Missed tempo can't be changed.",
      'Change 6: 2026-11-15 has passed, so nothing can be planned on it.',
    ])
    // a missed session can still go, and today is not past
    const ok = resolveProposal(proposal([{ type: 'remove', ref: c('e-missed') }, { type: 'move', ref: c('e-run'), to: '2026-11-17' }]), w())
    expect(ok.problems).toEqual([])
    expect(ok.ops).toHaveLength(2)
  })

  it("won't rewrite a session from intervals.icu, and warns when one is moved or removed", () => {
    expect(resolveProposal(proposal([{ type: 'replace', ref: c('e-icu'), sport: 'run', name: 'Shorter', steps: '- 30m Z2 HR' }]), w()).problems).toEqual([
      'Club run came from intervals.icu, and the next import puts it back as it is there. Change it on intervals.icu.',
    ])
    const moved = resolveProposal(proposal([{ type: 'move', ref: c('e-icu'), to: '2026-11-21' }, { type: 'swap', ref: c('e-icu'), with: c('e-run') }]), w())
    expect(moved.problems).toEqual([])
    expect(moved.warnings).toEqual(['Club run came from intervals.icu, and the next import puts it back as it is there. Change it on intervals.icu.'])
  })

  it("carries the coach's reason with each change, a swap's two moves too", () => {
    const r = resolveProposal(proposal([{ type: 'swap', ref: c('e-thr'), with: c('e-run'), why: 'Legs need the easy day first.' }, { type: 'remove', ref: c('e-thr') }]), world())
    expect(r.ops.map((o) => o.why)).toEqual(['Legs need the easy day first.', 'Legs need the easy day first.', undefined])
  })
})
