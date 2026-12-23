import { describe, expect, it } from 'vitest'
import { setsText } from './model'
import { digits, readSaid } from './spoken'

const say = (text: string, unit: 'kg' | 'lb' = 'lb') => {
  const r = readSaid(text, unit)
  return [...r.exercises.map((e) => `${e.name}: ${setsText(e.sets, unit)}`), ...r.unread.map((u) => `? ${u}`)]
}

describe('digits', () => {
  it.each([
    ['three sets of eight', '3 sets of 8'],
    ['at one eighty five for eight', 'at 185 for 8'],
    ['two twenty five', '225'],
    ['one hundred five', '105'],
    ['two hundred', '200'],
    ['forty-five seconds', '45 seconds'],
    ['forty five, then ten', '45, then 10'],
    ['eight, eight, six', '8, 8, 6'],
    ['sixty', '60'],
    ['someone did it', 'someone did it'],
  ])('%s', (a, b) => expect(digits(a)).toBe(b))
})

describe('readSaid', () => {
  it.each([
    ['back squat 3x8 at 185', ['Back squat: 3 × 8 @ 185 lb']],
    ['3x8 back squat @185lb', ['Back squat: 3 × 8 @ 185 lb']],
    ['Back squat 3x8 @84kg', ['Back squat: 3 × 8 @ 185.2 lb']],
    ['bench press 185 for 8, 8, 6', ['Bench press: 8, 8, 6 @ 185 lb']],
    ['I did three sets of eight squats', ['Squat: 3 × 8']],
    ['squats, three sets of eight at one eighty five', ['Squat: 3 × 8 @ 185 lb']],
    ['RDLs three sets of ten at 135 with two left', ['Romanian deadlift: 3 × 10 @ 135 lb (2 left)']],
    ['plank 3 sets of 45 seconds', ['Plank: 3 × 45 s']],
    ['push-ups 20, 18 and 15 to failure', ['Push-up: 20, 18; 15 (0 left) max']],
    ['pull-ups 10 reps rpe 8', ['Pull-up: 10 (2 left)']],
    ['deadlift 5 reps at 100 kilos then bench press 3x5 at 80 kilos', ['Deadlift: 5 @ 220.5 lb', 'Bench press: 3 × 5 @ 176.4 lb']],
    ['deadlift 5 at 225. 5 at 245. 3 at 265', ['Deadlift: 5 @ 225 lb; 5 @ 245 lb; 3 @ 265 lb']],
    ['nordic curls 3x6', ['Nordic curls: 3 × 6']],
    ['185 for 8', ['null: 8 @ 185 lb']],
    ['back squat 3x8 at 185 but my knee hurt', ['? back squat 3x8 at 185 but my knee hurt']],
    ['felt good today', ['? felt good today']],
    ['dumbbell row 12.5 kg for 10', ['Dumbbell row: 10 @ 27.6 lb']],
  ])('%s', (text, out) => expect(say(text)).toEqual(out))

  it('leaves an exercise it doesn’t know for the AI when asked to', () => {
    expect(readSaid('nordic curls 3x6', 'kg', { strict: true })).toEqual({ exercises: [], unread: ['nordic curls 3x6'] })
  })
  it('never makes up a session from an absurd number', () => {
    expect(readSaid('squat 5000x8', 'kg').exercises).toEqual([])
    expect(readSaid('squat 3x8 at 9000 kg', 'kg').exercises).toEqual([])
  })
})
