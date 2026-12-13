import { describe, expect, it } from 'vitest'
import { draftFromText, draftText, newDraft, stepLine, type SessionDraft } from './draft'
import { SESSION_EXAMPLES } from './examples'
import { parseSession } from './parse'

describe('session drafts', () => {
  it('writes a new run and a new swim as files that read back without errors', () => {
    for (const sport of ['run', 'swim'] as const) {
      const { text } = draftText(newDraft(sport))
      const p = parseSession('x.txt', text)
      expect(p.errors).toEqual([])
      expect(p.header.sport).toBe(sport)
      expect(p.sections.map((s) => s.repeat)).toEqual([1, sport === 'run' ? 4 : 8, 1])
    }
    expect(draftText(newDraft('swim')).text).toContain('Main set 8x\n- 100mtr 95% Pace\n- 15s rest\n')
  })

  it('writes each kind of target, with paces per the sport’s unit', () => {
    const base = { amount: '8', unit: 'min' as const, rest: false, note: '' }
    expect(stepLine({ ...base, target: 'pace', value: '4:10 - 4:20' }, 'km')).toBe('- 8m 4:10-4:20/km Pace')
    expect(stepLine({ ...base, target: 'pace', value: '1:40' }, '100y')).toBe('- 8m 1:40/100y Pace')
    expect(stepLine({ ...base, target: 'pacePct', value: '90-95%' }, 'km')).toBe('- 8m 90-95% Pace')
    expect(stepLine({ ...base, target: 'lthrPct', value: '85' }, 'km')).toBe('- 8m 85% LTHR')
    expect(stepLine({ ...base, target: 'bpm', value: '140-150' }, 'km')).toBe('- 8m 140-150bpm')
    expect(stepLine({ ...base, amount: '1.5', unit: 'km', target: 'paceZone', value: '3', note: 'strides' }, 'km')).toBe('- 1.5km Z3 Pace strides')
    expect(stepLine({ ...base, amount: '30', unit: 'sec', target: 'none', value: '', rest: true }, 'km')).toBe('- 30s rest')
  })

  it('says which step each line came from', () => {
    const { text, steps } = draftText(newDraft('run'))
    const lines = text.split('\n')
    const [line, at] = [...steps.entries()][2]!
    expect(at).toEqual({ section: 1, step: 1 })
    expect(lines[line - 1]).toBe('- 2m Z1 HR')
  })

  it('reads the format guide’s examples back into drafts that write the same steps', () => {
    for (const ex of SESSION_EXAMPLES) {
      const p = parseSession(ex.fileName, ex.text)
      const r = draftFromText(ex.text)
      if (!('draft' in r)) {
        expect(p.sections.some((s) => s.steps.length > 0)).toBe(false)
        continue
      }
      const again = parseSession('x.txt', draftText(r.draft).text)
      expect(again.errors).toEqual([])
      expect(again.sections.map((s) => s.steps.map(({ line: _line, ...st }) => st))).toEqual(p.sections.map((s) => s.steps.map(({ line: _line, ...st }) => st)))
    }
  })

  it('shows a pace in the builder’s unit, and keeps a yard pool in yards', () => {
    const r = draftFromText('sport: run\n\n- 10m 4:00/km Pace\n', 'mi')
    expect('draft' in r && r.draft.sections[0]!.steps[0]).toMatchObject({ target: 'pace', value: '6:26' })
    const swim = draftFromText('sport: swim\npool: 25y\n\n- 100y 1:30/100y Pace\n')
    expect('draft' in swim && swim.draft.sections[0]!.steps[0]).toMatchObject({ amount: '100', unit: 'y', value: '1:30' })
  })

  it('keeps a swim written in yards in yards, with or without a pool line', () => {
    const body = '- 300y easy\n\nDrills 4x\n- 50y drill\n- 15s rest\n\nMain set 8x\n- 100y 100% Pace\n- 15s rest\n\n- 200y easy\n'
    for (const text of [`sport: swim\nname: CSS 8x100\npool: 25y\n\n${body}`, `sport: swim\nname: CSS 8x100\n\n${body}`]) {
      const r = draftFromText(text)
      if (!('draft' in r)) throw new Error(r.error)
      expect(r.draft.pool).toBe('25y')
      const lengths = r.draft.sections.flatMap((s) => s.steps.filter((st) => st.unit !== 'sec').map((st) => `${st.amount}${st.unit}`))
      expect(lengths).toEqual(['300y', '50y', '100y', '200y'])
      expect(draftText(r.draft).text).toContain('- 300y easy\n')
    }
  })

  it('keeps a distance in the unit it was written in when the builder has that unit', () => {
    const swim = draftFromText('sport: swim\npool: 25m\n\n- 400mtr easy\n- 100y kick\n')
    expect('draft' in swim && swim.draft.sections[0]!.steps.map((st) => [st.amount, st.unit])).toEqual([
      ['400', 'mtr'],
      ['100', 'y'],
    ])
    const run = draftFromText('sport: run\n\n- 1mi 7:00/mi Pace\n- 1.5km easy\n- 800mtr easy\n', 'mi')
    expect('draft' in run && run.draft.sections[0]!.steps.map((st) => [st.amount, st.unit])).toEqual([
      ['1', 'mi'],
      ['1.5', 'km'],
      ['800', 'mtr'],
    ])
  })

  it('won’t make a draft of a file with errors, or a session without steps', () => {
    expect(draftFromText('sport: run\n\n- 10m Z2 HR 4:00/km Pace\n')).toEqual({ error: expect.stringContaining('line 3: one target per step') })
    expect(draftFromText('sport: run\nduration: 45m\n')).toEqual({ error: expect.stringContaining('no steps') })
  })

  it('keeps an untitled plain section apart from the one before it', () => {
    const d: SessionDraft = { ...newDraft('run'), sections: [{ title: 'Warmup', repeat: 1, steps: [] }, { title: '', repeat: 1, steps: [{ amount: '5', unit: 'min', target: 'none', value: '', rest: false, note: '' }] }] }
    expect(parseSession('x.txt', draftText(d).text).errors).toEqual([])
  })
})

describe('other sessions in the builder', () => {
  it('starts every kind with a session that reads with no errors and names Garmin’s exercises', () => {
    for (const kind of ['strength', 'cardio', 'yoga', 'pilates'] as const) {
      const d = newDraft('other', kind, 'kg')
      expect(d.kind).toBe(kind)
      const p = parseSession('x.txt', draftText(d).text)
      expect(p.errors).toEqual([])
      expect(p.header).toMatchObject({ sport: 'other', kind })
    }
    // weights in the rider's unit, rounded to 5 lb
    const lb = newDraft('other', 'strength', 'lb')
    expect(draftText(lb).text).toContain('- 10 reps Goblet squat @35lb')
  })

  it('reads an other session into a draft and writes it back the same, reps, weights and kind', () => {
    const text = ['sport: other', 'name: Flow', 'kind: yoga', '', 'Sun 3x', '- 30s Downward dog', '- 8 reps Cat-cow', '', '- 1m rest', ''].join('\n')
    const r = draftFromText(text)
    if (!('draft' in r)) throw new Error(r.error)
    expect(r.draft).toMatchObject({ sport: 'other', kind: 'yoga' })
    expect(r.draft.sections[0]!.steps[1]).toMatchObject({ amount: '8', unit: 'reps', note: 'Cat-cow' })
    expect(draftText(r.draft).text).toBe(text)
    const lifted = draftFromText('sport: other\nkind: strength\n\n- 5 reps Deadlift @225lb\n')
    expect('draft' in lifted && lifted.draft.sections[0]!.steps[0]).toMatchObject({ weight: '225', weightUnit: 'lb' })
  })

  it('gives a session from before kinds a kind from its name, and leaves one with no steps as text', () => {
    const old = draftFromText('sport: other\nname: Morning yoga\n\n- 5m Sun salutations\n')
    expect('draft' in old && old.draft.kind).toBe('yoga')
    expect(draftFromText('sport: other\nname: Squash\nduration: 1h\n')).toEqual({ error: expect.stringContaining('no steps') })
  })

  it('writes a step’s weight with its unit, whatever was typed after the number', () => {
    expect(stepLine({ amount: '8', unit: 'reps', target: 'none', value: '', rest: false, note: 'Back squat', weight: '60kg', weightUnit: 'kg' }, 'km')).toBe('- 8 reps Back squat @60kg')
    expect(stepLine({ amount: '90', unit: 'sec', target: 'none', value: '', rest: true, note: '' }, 'km')).toBe('- 90s rest')
  })
})
