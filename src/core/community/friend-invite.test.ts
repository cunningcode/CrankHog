import { describe, expect, it } from 'vitest'
import { friendCode, inviteLink, inviteText, whoToAdd } from './friend-invite'

describe('a rider’s invite link', () => {
  it('carries their friend code, and gives it back from a link or a whole message', () => {
    const link = inviteLink('ABCD2345')
    expect(link).toBe('https://raytfitzgerald.github.io/CrankHog/#/community/add/ABCD-2345')
    expect(whoToAdd(link)).toBe('ABCD2345')
    expect(whoToAdd(`${inviteText('Will')} ${link}`)).toBe('ABCD2345')
  })
  it('leaves an email or a code as typed, and takes no code from anyone else’s link', () => {
    expect(whoToAdd(' jo@example.com ')).toBe('jo@example.com')
    expect(whoToAdd('abcd-2345')).toBe('abcd-2345')
    expect(whoToAdd('https://evil.example/#/community/add/ABCD-2345')).toBe('https://evil.example/#/community/add/ABCD-2345')
  })
  it('reads a code with any dash or none, and nothing that isn’t one', () => {
    expect(friendCode('abcd – 2345')).toBe('ABCD2345')
    expect(friendCode('ABCD-234')).toBeNull()
    expect(friendCode('../../../x')).toBeNull()
  })
  it('names nobody until the rider has a name', () => {
    expect(inviteText('Rider')).not.toContain('Rider')
  })
})
