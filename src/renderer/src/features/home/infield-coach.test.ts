import { describe, expect, it } from 'vitest'
import { toonFor } from '../../coach/toon/heads'
import { coachBody, freshLine, headSources, standsPx } from './infield-coach'

describe('the body a coach stands in on the infield', () => {
  it('stands a pixel coach as themselves', () => {
    const body = coachBody('drill-sergeant', { name: 'Drill Sergeant' })
    expect(body.kind).toBe('pixel')
  })

  it('puts a famous face’s photo head and jaw on a suit, with their tie', () => {
    const toon = toonFor('dj-khaled')!
    const body = coachBody('dj-khaled', { toon, name: 'DJ Khaled' })
    expect(body).toMatchObject({ kind: 'bobble', head: { kind: 'toon', head: toon.heads[0]!.head, jaw: toon.heads[0]!.jaw } })
    expect(body.kind === 'bobble' && body.bobble.tie?.colour).toBe(toon.tie.color)
  })

  it('keeps a long caricature tie short enough to stand in', () => {
    const body = coachBody('trump', { toon: toonFor('trump'), name: 'Trump' })
    expect(body.kind === 'bobble' && body.bobble.tie!.length).toBeLessThanOrEqual(1.2)
  })

  it('puts a custom coach’s own photo on the suit, or their initials without one', () => {
    const photo = 'data:image/png;base64,AAAA'
    expect(coachBody('custom-abc123', { photo, name: 'Coach Dee' })).toMatchObject({ kind: 'bobble', head: { kind: 'photo', src: photo } })
    expect(coachBody('custom-abc123', { photo: null, name: 'Big Kev' })).toMatchObject({ kind: 'bobble', head: { kind: 'monogram', text: 'BK' } })
  })

  it('picks the custom photo first, as the round heads do', () => {
    // a rider's own photo on a coach id that also has a caricature or a pixel figure wins
    expect(coachBody('drill-sergeant', { photo: 'data:image/png;base64,AAAA', name: 'Drill Sergeant' }).kind).toBe('bobble')
  })

  it('stands a bobblehead taller than a pixel coach', () => {
    expect(standsPx(coachBody('custom-x12345', { name: 'Big Kev' }))).toBeGreaterThan(standsPx(coachBody('drill-sergeant', { name: 'Drill Sergeant' })))
  })
})

describe('what a bobblehead waits on before a still painting', () => {
  it('waits on a caricature’s head and jaw, or a custom photo, and nothing else', () => {
    const toon = toonFor('dj-khaled')!
    expect(headSources(coachBody('dj-khaled', { toon, name: 'DJ Khaled' }))).toEqual([toon.heads[0]!.head, toon.heads[0]!.jaw])
    expect(headSources(coachBody('custom-abc123', { photo: 'data:image/png;base64,AAAA', name: 'Coach Dee' }))).toEqual(['data:image/png;base64,AAAA'])
    expect(headSources(coachBody('custom-abc123', { name: 'Big Kev' }))).toEqual([])
    expect(headSources(coachBody('drill-sergeant', { name: 'Drill Sergeant' }))).toEqual([])
  })
})

describe('a fresh line', () => {
  it('skips the line just said', () => {
    const lines = ['Saddle.', 'Saddle.', 'Now.']
    let i = 0
    expect(freshLine(() => lines[i++]!, 'Saddle.')).toBe('Now.')
  })

  it('says it again when it’s the only line there is', () => {
    expect(freshLine(() => 'Saddle.', 'Saddle.')).toBe('Saddle.')
  })

  it('passes on no line at all', () => {
    expect(freshLine(() => null, 'Saddle.')).toBeNull()
  })
})
