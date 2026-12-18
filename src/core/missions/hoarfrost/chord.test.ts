import { describe, expect, it } from 'vitest'
import { ChordHold } from './chord'

describe('ChordHold', () => {
  it('fires once both are held together for two seconds', () => {
    const c = new ChordHold()
    c.down('up', 0)
    c.down('down', 500)
    expect(c.poll(2400)).toBe(false)
    expect(c.poll(2500)).toBe(true)
    expect(c.poll(3000)).toBe(false)
  })

  it('starts again when either is let go', () => {
    const c = new ChordHold()
    c.down('up', 0)
    c.down('down', 0)
    c.up('down')
    expect(c.poll(5000)).toBe(false)
    c.down('down', 5000)
    expect(c.poll(7000)).toBe(true)
  })

  it('needs both', () => {
    const c = new ChordHold()
    c.down('up', 0)
    expect(c.poll(10_000)).toBe(false)
  })
})
