import { describe, expect, it } from 'vitest'
import {
  addProfile,
  atLaunch,
  cleanProfileName,
  DEFAULT_PROFILE_ID,
  emptyRegistry,
  isProfileId,
  MAX_PROFILES,
  parseRegistry,
  profileLabel,
  removeProfile,
  renameProfile,
  switchProfile,
  type ProfileRegistry,
} from './registry'
import { cloudAuthKeyFor, phoneFilesRootFor, profileDbNameFor, profileKeyFor, webProfilePrefix } from './web-keys'
import { isOtherAccount, maskEmail } from './sign-in'

const withJo = (): ProfileRegistry => {
  const r = addProfile(emptyRegistry(), 'Jo', 5, 'a1b2c3')
  if (!r.ok) throw new Error(r.problem)
  return r.registry
}

describe('parseRegistry', () => {
  it('is the default profile alone when there is nothing, or nothing readable', () => {
    for (const raw of [null, undefined, 'x', 3, [], { profiles: 'no' }]) expect(parseRegistry(raw)).toEqual(emptyRegistry())
  })

  it('keeps default first, drops bad and repeated entries, and opens one that exists', () => {
    const reg = parseRegistry({
      current: 'gone-1',
      profiles: [{ id: 'jo-1', name: '  Jo  ', createdAt: 2 }, { id: 'Bad Id', name: 'x' }, { id: 'jo-1', name: 'again' }, { id: 'default', name: 'Ray', createdAt: 99 }],
    })
    expect(reg.profiles).toEqual([
      { id: 'default', name: 'Ray', createdAt: 0 },
      { id: 'jo-1', name: 'Jo', createdAt: 2 },
    ])
    expect(reg.current).toBe(DEFAULT_PROFILE_ID)
  })

  it('reads what it wrote', () => {
    const reg = withJo()
    expect(parseRegistry(JSON.parse(JSON.stringify(reg)))).toEqual(reg)
  })

  it('never keeps more than the most profiles', () => {
    const profiles = Array.from({ length: 20 }, (_, i) => ({ id: `p-${i}`, name: `P${i}` }))
    expect(parseRegistry({ profiles }).profiles).toHaveLength(MAX_PROFILES)
  })
})

describe('changing the list', () => {
  it('adds a profile with a folder-safe id from its name', () => {
    const r = addProfile(emptyRegistry(), '  Zoë  Smith ', 7, 'A1-b2')
    expect(r.ok && r.profile).toEqual({ id: 'zoe-smith-a1b2', name: 'Zoë Smith', createdAt: 7 })
    expect(r.ok && isProfileId(r.profile.id)).toBe(true)
  })

  it('gives a name with no letters a stand-in id, and two of one name two ids', () => {
    let reg = emptyRegistry()
    const ids: string[] = []
    for (const name of ['🚴', '🚴']) {
      const r = addProfile(reg, name, 1, 'ff')
      if (!r.ok) throw new Error(r.problem)
      reg = r.registry
      ids.push(r.profile.id)
    }
    expect(ids).toEqual(['rider-ff', 'rider-ff2'])
  })

  it('refuses no name, and a full device', () => {
    expect(addProfile(emptyRegistry(), '   ', 1, 'a')).toEqual({ ok: false, problem: 'name' })
    let reg = emptyRegistry()
    for (let i = 1; i < MAX_PROFILES; i++) {
      const r = addProfile(reg, `P${i}`, 1, String(i))
      if (!r.ok) throw new Error(r.problem)
      reg = r.registry
    }
    expect(addProfile(reg, 'One more', 1, 'z')).toEqual({ ok: false, problem: 'full' })
  })

  it('renames, cleaning the name', () => {
    const r = renameProfile(withJo(), 'jo-a1b2c3', ' Jo   Bloggs ')
    expect(r.ok && r.registry.profiles[1]!.name).toBe('Jo Bloggs')
    expect(renameProfile(withJo(), 'nobody', 'X')).toEqual({ ok: false, problem: 'missing' })
  })

  it('never removes the default profile or the one open', () => {
    expect(removeProfile(withJo(), 'default')).toEqual({ ok: false, problem: 'default' })
    expect(removeProfile({ ...withJo(), current: 'jo-a1b2c3' }, 'jo-a1b2c3')).toEqual({ ok: false, problem: 'current' })
    const r = removeProfile(withJo(), 'jo-a1b2c3')
    expect(r.ok && r.registry.profiles.map((p) => p.id)).toEqual(['default'])
  })

  it('switching marks the launch it causes, which then does not ask', () => {
    const r = switchProfile(withJo(), 'jo-a1b2c3')
    if (!r.ok) throw new Error(r.problem)
    expect(r.registry).toMatchObject({ current: 'jo-a1b2c3', switched: true })
    const launch = atLaunch(r.registry)
    expect(launch.ask).toBe(false)
    expect(launch.registry.switched).toBeUndefined()
    // and the next plain launch asks
    expect(atLaunch(launch.registry).ask).toBe(true)
    expect(switchProfile(withJo(), 'nobody')).toEqual({ ok: false, problem: 'missing' })
  })

  it('asks who is riding only with more than one profile', () => {
    expect(atLaunch(emptyRegistry()).ask).toBe(false)
    expect(atLaunch(withJo()).ask).toBe(true)
  })
})

describe('names', () => {
  it('cleans and caps them', () => {
    expect(cleanProfileName('a'.repeat(60))).toHaveLength(40)
    expect(cleanProfileName(' \n ')).toBeNull()
    expect(cleanProfileName(4)).toBeNull()
  })

  it('labels an unnamed default profile', () => {
    expect(profileLabel({ id: 'default', name: null })).toBe('Main profile')
    expect(profileLabel({ id: 'jo-1', name: 'Jo' })).toBe('Jo')
  })
})

describe('web keys', () => {
  it('leaves everything of the first profile where it was', () => {
    expect(profileKeyFor('default', 'freegaz.web.settings')).toBe('freegaz.web.settings')
    expect(profileKeyFor('default', 'crankhog.crew.mentionsSeenAt')).toBe('crankhog.crew.mentionsSeenAt')
    expect(profileDbNameFor('default')).toBe('freegaz')
    expect(phoneFilesRootFor('default')).toBe('CrankHog')
    // a signed-in session stays signed in
    expect(cloudAuthKeyFor('default', 'crankhog-cloud')).toBe('crankhog-cloud')
  })

  it('gives another profile its own, all under one prefix, and never inside the first one’s folder', () => {
    expect(profileKeyFor('jo-1', 'freegaz.web.settings')).toBe('freegaz.web.p.jo-1.settings')
    expect(profileKeyFor('jo-1', 'freegaz.web.cloud.')).toBe('freegaz.web.p.jo-1.cloud.')
    expect(profileKeyFor('jo-1', 'crankhog.crew.mentionsSeenAt')).toBe('freegaz.web.p.jo-1.crankhog.crew.mentionsSeenAt')
    for (const k of ['freegaz.web.settings', 'freegaz.web.journal.', 'crankhog.x']) expect(profileKeyFor('jo-1', k).startsWith(webProfilePrefix('jo-1'))).toBe(true)
    // one profile's prefix never takes in another's keys
    expect(profileKeyFor('jo-12', 'freegaz.web.settings').startsWith(webProfilePrefix('jo-1'))).toBe(false)
    expect(profileDbNameFor('jo-1')).toBe('freegaz.p.jo-1')
    expect(phoneFilesRootFor('jo-1').startsWith('CrankHog/')).toBe(false)
    // its own supabase-js channel, never the first profile's
    expect(cloudAuthKeyFor('jo-1', 'crankhog-cloud')).toBe('crankhog-cloud.jo-1')
  })
})

describe('signing in as someone else', () => {
  it('is another account only when this profile has synced with a different one', () => {
    expect(isOtherAccount(null, 'jo@example.com')).toBe(false)
    expect(isOtherAccount('Jack@Example.com', ' jack@example.com ')).toBe(false)
    expect(isOtherAccount('jack@example.com', 'jo@example.com')).toBe(true)
  })

  it('masks the email it names', () => {
    expect(maskEmail('jack@example.com')).toBe('j•••@example.com')
    expect(maskEmail('nope')).toBe('•••')
  })
})
