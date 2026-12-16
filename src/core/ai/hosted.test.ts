import { describe, expect, it } from 'vitest'
import { dollars, extraWords, isHostedPlan, priceWords, yearSaving } from './hosted'

describe('AI set up for you: the words for its plans', () => {
  it('writes prices in dollars, by the month or the year', () => {
    expect(dollars(299)).toBe('$2.99')
    expect(dollars(10799)).toBe('$107.99')
    expect(priceWords(499, 'month')).toBe('$4.99 a month')
    expect(priceWords(3399, 'year')).toBe('$33.99 a year')
  })

  it('says what a year saves over twelve months, in whole percent', () => {
    expect(yearSaving(299, 3399)).toBe(5)
    expect(yearSaving(499, 5599)).toBe(6)
    expect(yearSaving(999, 10799)).toBe(10)
    expect(yearSaving(299, null)).toBe(0)
    expect(yearSaving(299, 4000)).toBe(0)
  })

  it('puts extra months in words, and nothing for none', () => {
    expect(extraWords(0)).toBeNull()
    expect(extraWords(0.01)).toBeNull()
    expect(extraWords(0.3)).toBe('about 30% of a month')
    expect(extraWords(0.5)).toBe('about half a month')
    expect(extraWords(1)).toBe('about a month')
    expect(extraWords(1.46)).toBe('about 1.5 months')
  })

  it('knows its plans', () => {
    expect(isHostedPlan('plus')).toBe(true)
    expect(isHostedPlan('gold')).toBe(false)
  })
})
