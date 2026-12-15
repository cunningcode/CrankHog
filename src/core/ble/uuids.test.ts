import { describe, expect, it } from 'vitest'
import { ALL_OPTIONAL_SERVICES, CHAR, KNOWN_CHARACTERISTICS, SERVICE, normalizeUuid, uuid16 } from './uuids'

describe('uuids', () => {
  it('expands 16-bit uuids and normalizes spellings', () => {
    expect(uuid16(0x180d)).toBe('0000180d-0000-1000-8000-00805f9b34fb')
    expect(normalizeUuid('180D')).toBe(SERVICE.heartRate)
    expect(normalizeUuid('0x1826')).toBe(SERVICE.fitnessMachine)
    expect(normalizeUuid(0x1818)).toBe(SERVICE.cyclingPower)
  })

  it('knows a service for every characteristic, so a browser that cannot list them can still be asked', () => {
    const known = new Set(Object.values(KNOWN_CHARACTERISTICS).flat())
    for (const c of Object.values(CHAR)) expect(known, c).toContain(c)
  })

  it('only lists services a device may be asked for', () => {
    for (const s of Object.keys(KNOWN_CHARACTERISTICS)) expect(ALL_OPTIONAL_SERVICES).toContain(s)
  })
})
