import { describe, expect, it } from 'vitest'
import { settingsTabShown } from './tabs-shown'

const mac = { cloud: true, iphone: false }
const iphone = { cloud: true, iphone: true }

describe('Settings tabs per build', () => {
  it('the Mac app keeps every tab, accounts only with a cloud project', () => {
    for (const id of ['account', 'athlete', 'connections', 'coach', 'community', 'ai', 'remote', 'data', 'about']) expect(settingsTabShown(id, mac)).toBe(true)
    expect(settingsTabShown('account', { ...mac, cloud: false })).toBe(false)
    expect(settingsTabShown('community', { ...mac, cloud: false })).toBe(false)
  })

  it('the iPhone app leaves out the Mac’s remote and mini-HUD, and keeps the rest', () => {
    expect(settingsTabShown('remote', iphone)).toBe(false)
    for (const id of ['account', 'athlete', 'connections', 'coach', 'community', 'ai', 'data', 'about']) expect(settingsTabShown(id, iphone)).toBe(true)
  })
})
