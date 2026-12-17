import { describe, expect, it } from 'vitest'
import { phonePage } from './phone-page'

const page = (o: Partial<Parameters<typeof phonePage>[0]> = {}) => phonePage({ nonce: 'n', wsPath: '/r/x/ws', allowControl: true, ...o })
const tilesIn = (html: string) => [...html.matchAll(/data-tile="([a-zA-Z]+)"/g)].map((m) => m[1])

describe('the phone remote page', () => {
  it('shows the numbers and buttons of the rider’s layout, in their order', () => {
    const html = page({ layout: { tiles: ['hr', 'speed', 'power'], controls: ['lap', 'shift'], coachLine: false } })
    expect(tilesIn(html)).toEqual(['hr', 'speed', 'power'])
    expect(html).toContain('class="tile hero" data-tile="hr"')
    expect(html.indexOf('{"type":"lap"}')).toBeLessThan(html.indexOf('{"type":"shift","direction":"down"}'))
    expect(html).not.toContain('{"type":"skip"}')
    expect(html).not.toContain('id="coach"')
  })

  it('has the Click stand-in by default, and no buttons when view only', () => {
    expect(page()).toContain('{"type":"shift","direction":"up"}')
    const viewOnly = page({ allowControl: false })
    expect(viewOnly).not.toContain("data-cmd='")
    expect(viewOnly).toContain('View only')
  })

  it('uses the rider’s units', () => {
    expect(page({ layout: { tiles: ['speed', 'distance'], controls: [], coachLine: true }, speedUnit: 'mph', units: 'imperial' })).toMatch(/mph[\s\S]*mi</)
    expect(page({ layout: { tiles: ['speed'], controls: [], coachLine: true }, speedUnit: 'kmh' })).toContain('km/h')
  })

  it('puts the script under the nonce', () => {
    expect(page()).toContain('<script nonce="n">')
  })
})
