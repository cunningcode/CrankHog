import { describe, expect, it } from 'vitest'
import { parseSession } from '../multisport/parse'
import { exerciseFact, exerciseName, gymFacts, readGymLog, setsText, volumeKg } from './model'
import { gymWeek, isKeySession, legClashes, legSets, plannedLegSets, type PlannedDay } from './muscles'
import { addSaid, currentExercise, logOf, reopen, routineChanges, routineText, setsToDo } from './session'

const FILE = `sport: other
kind: strength
name: Legs and core

Warm-up
- 3m Jumping jacks

Back squat 3x
- 8 reps Back squat @60kg
- 90s rest

Superset 2x
- 10 reps Push-up
- 10 reps Dumbbell row slow @20kg
- 1m rest

Plank
- 45s Plank
`
const routine = () => setsToDo(parseSession('x.txt', FILE).sections)

describe('a routine as sets to do', () => {
  it('writes out the repeats, with rests, and pairs a superset', () => {
    const r = routine()
    expect(r.map((e) => [e.name, e.sets.length, e.together])).toEqual([['Jumping jacks', 1, undefined], ['Back squat', 3, undefined], ['Push-up', 2, 1], ['Dumbbell row', 2, 1], ['Plank', 1, undefined]])
    expect(r[1]!.sets[0]).toEqual({ reps: 8, weightKg: 60, target: { reps: 8, weightKg: 60 }, restS: 90, done: false })
    expect(r[3]).toMatchObject({ note: 'slow', sets: [{ restS: 60 }, { restS: 60 }] })
  })
  it('goes back into the same file, sets and all', () => {
    const text = routineText({ name: 'Legs and core', exercises: routine(), unit: 'kg' })
    const again = setsToDo(parseSession('x.txt', text).sections)
    expect(parseSession('x.txt', text).errors).toEqual([])
    expect(again).toEqual(routine())
    expect(routineChanges(routine(), again, 'kg')).toEqual([])
  })
  it('takes turns in a superset', () => {
    const r = routine()
    r[0]!.sets[0]!.done = true
    r[1]!.sets.forEach((s) => (s.done = true))
    expect(currentExercise(r)).toBe(2)
    r[2]!.sets[0]!.done = true
    expect(currentExercise(r)).toBe(3)
    r[3]!.sets[0]!.done = true
    expect(currentExercise(r)).toBe(2)
  })
})

describe('what was done, and what it changes in the routine', () => {
  it('keeps the done sets and says which were skipped', () => {
    const r = routine()
    r[1]!.sets[0] = { ...r[1]!.sets[0]!, done: true }
    r[1]!.sets[1] = { ...r[1]!.sets[1]!, reps: 6, left: 0, done: true }
    const log = logOf(r)!
    expect(exerciseFact(log.exercises[1]!)).toBe('Back squat 8, 6 @ 60 kg (0 left), 1 of 3 planned sets skipped')
    expect(volumeKg(log)).toBe(840)
    expect(readGymLog(JSON.parse(JSON.stringify(log)))).toEqual(log)
    expect(reopen(log)[1]!.sets.map((s) => s.done)).toEqual([true, true, false])
    expect(logOf(routine())).toBeNull()
  })
  it('a set cut short or skipped is no change; more weight, more reps and a swap are', () => {
    const r = routine()
    r[1]!.sets[0] = { ...r[1]!.sets[0]!, reps: 5, done: true }
    expect(routineChanges(routine(), r, 'kg')).toEqual([])
    r[1]!.sets = r[1]!.sets.map((s) => ({ ...s, reps: 8, weightKg: 65, done: true }))
    r[4] = { name: 'Dead bug', sets: [{ reps: 10, done: true }] }
    r[2]!.sets.push({ reps: 12, done: true })
    expect(routineChanges(routine(), r, 'kg')).toEqual(['Plank: taken out', 'Back squat: 60 kg to 65 kg', 'Push-up: 2 sets to 3', 'Dead bug: added, 1 set'])
    const text = routineText({ name: 'x', exercises: r, unit: 'kg' })
    expect(text).toContain('Back squat 3x\n- 8 reps Back squat @65kg\n- 90s rest')
    expect(parseSession('x.txt', text).errors).toEqual([])
    // the superset's odd set comes back as that exercise's
    expect(setsToDo(parseSession('x.txt', text).sections).map((e) => [e.name, e.sets.length])).toEqual([['Jumping jacks', 1], ['Back squat', 3], ['Push-up', 3], ['Dumbbell row', 2], ['Dead bug', 1]])
  })
  it('puts what was said on the next sets, with the weight on the bar', () => {
    const r = addSaid(routine(), [{ name: 'Back squat', sets: [{ reps: 8 }, { reps: 7, left: 1 }] }, { name: null, sets: [{ reps: 9 }] }, { name: 'Face pull', sets: [{ reps: 15, weightKg: 20 }] }], 1)
    expect(r[1]!.sets.map((s) => [s.reps, s.weightKg, s.done])).toEqual([[8, 60, true], [7, 60, true], [9, 60, true]])
    expect(r.at(-1)).toEqual({ name: 'Face pull', sets: [{ reps: 15, weightKg: 20, done: true }] })
    // it leaves the one it was given alone
    expect(routine()[1]!.sets[0]!.done).toBe(false)
  })
})

describe('readGymLog', () => {
  it('leaves out what makes no sense, and is null with nothing left', () => {
    expect(readGymLog(null)).toBeNull()
    expect(readGymLog({ exercises: [{ name: 'Squat', sets: [{ weightKg: 60 }, { reps: -1 }, { reps: 1e9 }] }] })).toBeNull()
    expect(readGymLog({ app: ' Pushup Pro ', exercises: [{ name: 'Push-up', sets: [{ reps: 0 }, { reps: 20, kind: 'max', left: 0, junk: 1 }] }, { sets: [{ reps: 1 }] }] })).toEqual({ app: 'Pushup Pro', exercises: [{ name: 'Push-up', sets: [{ reps: 0 }, { reps: 20, kind: 'max', left: 0 }] }] })
  })
  it('names exercises as the list does', () => {
    expect(['pushups', 'RDL', 'pull-ups', 'nordic curl'].map(exerciseName)).toEqual(['Push-up', 'Romanian deadlift', 'Pull-up', 'Nordic curl'])
    expect(exerciseName('pushup')).toBe('Push-up')
  })
  it('writes sets in a line', () => {
    expect(setsText([{ reps: 5, weightKg: 100, kind: 'warmup' }, { reps: 3, weightKg: 110 }, { reps: 3, weightKg: 110, left: 1 }], 'kg')).toBe('5 @ 100 kg warm-up; 2 × 3 @ 110 kg (1 left)')
  })
  it('gives the coach a line an exercise', () => {
    expect(gymFacts({ app: 'Pushup Pro', exercises: [{ name: 'Push-up', sets: [{ reps: 20 }, { reps: 25, kind: 'max' }] }] })).toEqual({ routine: undefined, app: 'Pushup Pro', volumeKg: undefined, exercises: ['Push-up 20; 25 max'] })
  })
})

describe('leg days', () => {
  const squats = { exercises: [{ name: 'Back squat', sets: Array.from({ length: 6 }, () => ({ reps: 8 })) }, { name: 'Pull-up', sets: [{ reps: 8 }, { reps: 8, kind: 'warmup' as const }] }] }
  it('counts working sets by muscle and finds the last one', () => {
    expect(legSets(squats)).toBe(6)
    expect(plannedLegSets(parseSession('x', FILE).sections)).toBe(3)
    const w = gymWeek([{ day: '2026-12-14', name: 'Old', log: squats }, { day: '2026-12-20', name: 'Legs', log: squats }], '2026-12-22')
    expect(w.lastLegDay).toEqual({ day: '2026-12-20', sets: 6, name: 'Legs' })
    expect(w.sets.slice(0, 2)).toEqual([{ muscle: 'glutes', sets: 6 }, { muscle: 'quads', sets: 6 }])
    expect(w.sets.find((s) => s.muscle === 'back')).toEqual({ muscle: 'back', sets: 1 })
  })
  const p = (o: Partial<PlannedDay> & Pick<PlannedDay, 'day' | 'name'>): PlannedDay => ({ id: o.name + o.day, sport: 'other', durationS: 3600, load: null, ...o })
  it('knows a session that matters', () => {
    expect(isKeySession({ sport: 'run', durationS: 5400, load: null })).toBe(true)
    expect(isKeySession({ sport: 'ride', durationS: 5400, load: 60 })).toBe(false)
    expect(isKeySession({ sport: 'ride', durationS: 3600, load: 85 })).toBe(true)
    expect(isKeySession({ sport: 'swim', durationS: 9000, load: 200 })).toBe(false)
  })
  it('warns of a leg day before a long run, with a better day that isn’t beside another', () => {
    const planned = [p({ day: '2026-12-25', name: 'Legs', legSets: 9 }), p({ day: '2026-12-26', name: 'Long run', sport: 'run', durationS: 7200 }), p({ day: '2026-12-22', name: 'Lower body', legSets: null })]
    const c = legClashes({ today: '2026-12-22', planned, races: [] })
    expect(c).toHaveLength(1)
    expect(c[0]!.text).toBe('Legs on Friday is the day before Long run (120 min).')
    // Saturday is the run; Thursday is clear and two days after Tuesday's
    expect(c[0]!.better).toBe('2026-12-24')
  })
  it('keeps heavy legs out of race week, and says nothing about upper body', () => {
    const races = [{ day: '2027-07-25', name: 'Lake Placid', priority: 'A' as const }]
    const c = legClashes({ today: '2027-07-10', planned: [p({ day: '2027-07-19', name: 'Legs', legSets: 8 }), p({ day: '2027-07-20', name: 'Push day', legSets: 0 })], races })
    expect(c.map((x) => [x.text, x.better])).toEqual([['Legs on Monday is 6 days before Lake Placid.', '2027-07-17']])
  })
})
