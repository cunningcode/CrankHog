import { describe, expect, it } from 'vitest'
import { countryAt, joshuaCountry, treeLineM, TURF } from './country'

describe('countryAt', () => {
  it('knows the country the shipped journeys go through', () => {
    expect(countryAt(10.37, 46.47, 1_250)).toBe('temperate') // Bormio
    expect(countryAt(10.45, 46.53, 2_700)).toBe('alpine') // the Stelvio
    expect(countryAt(5.18, 44.12, 330)).toBe('mediterranean') // Bédoin
    expect(countryAt(-115.4, 36.13, 1_100)).toBe('desert') // Red Rock
    expect(countryAt(-4.9, 56.7, 300)).toBe('heath') // Glen Coe
    expect(countryAt(-43.3, -23, 10)).toBe('tropical') // Rio
    expect(countryAt(135.8, 34.8, 60)).toBe('humid') // Uji
    expect(countryAt(-98, 35.5, 400)).toBe('prairie') // Oklahoma
    expect(countryAt(-124, 44, 20)).toBe('northwest') // Oregon
    expect(countryAt(-0.1, 51.5, 20)).toBe('temperate') // London
  })

  it('has the tree line lower the further from the equator, and Joshua trees only in the Mojave', () => {
    expect(treeLineM(57)).toBeLessThan(treeLineM(46))
    expect(treeLineM(-34)).toBe(treeLineM(34))
    expect(joshuaCountry(-115.4, 36.1)).toBe(true)
    expect(joshuaCountry(-106, 35)).toBe(false)
  })

  it('has the thinnest grass in the desert', () => {
    for (const [c, t] of Object.entries(TURF)) if (c !== 'desert') expect(t.thick).toBeGreaterThan(TURF.desert.thick)
  })
})
