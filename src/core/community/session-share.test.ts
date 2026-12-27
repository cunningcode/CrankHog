import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SESSION_NAMES, sessionName, shouldShareSession } from './session-share'

const of = (label: string, over: Record<string, unknown> = {}) => sessionName({ sport: 'Workout', subSport: null, name: label, label, group: 'other', ...over })

describe('a logged session’s name for friends', () => {
  it('comes from a fixed list, whatever the rider wrote', () => {
    expect(of('Squash v Dave')).toBe('Squash')
    expect(of('Bodyweight circuit')).toBe('Strength training')
    expect(of('Hot yoga')).toBe('Yoga')
    expect(of('Dr Smith physio')).toBe('Workout')
    expect(of('Tuesday special', {})).toBe('Workout')
    // sets logged on the Gym page
    expect(sessionName({ sport: 'Workout', name: 'Tuesday special', group: 'other' }, true)).toBe('Strength training')
    expect(of('Brutal', { group: 'run' })).toBe('Run')
  })

  it('is one the database keeps', () => {
    const dir = 'supabase/migrations'
    const sql = readFileSync(`${dir}/${readdirSync(dir).filter((f) => f.endsWith('_every_sport_social.sql'))[0]}`, 'utf8')
    const list = /when p_name in \((.*?)\) then/.exec(sql)![1]!
    expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...SESSION_NAMES])
  })

  it('leaves out what the database would refuse, which would hold back the rest', () => {
    const now = Date.now()
    const a = { id: 'x', startedAt: now, sport: 'Workout', name: 'Gym', group: 'other' as const, source: 'manual', movingS: 1800, distanceM: null }
    expect(shouldShareSession(a, now)).toBe(true)
    expect(shouldShareSession({ ...a, movingS: 90_000 }, now)).toBe(false)
    expect(shouldShareSession({ ...a, id: 'has space' }, now)).toBe(false)
    expect(shouldShareSession({ ...a, source: 'garmin' }, now)).toBe(false)
  })
})
