import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Field, Select } from './form'

afterEach(cleanup)

const classesIn = (el: Element) => [el, ...el.querySelectorAll('*')].flatMap((e) => [...e.classList])

// jsdom does no layout, so these pin the rule rather than the pixels. Field's columns once followed the
// window (`md:`), and a Settings card in a mid-size window, far narrower than the window, pushed its
// controls past the card's edge.
describe('Field', () => {
  it('sets label and control side by side from its own width, never the window’s', () => {
    const { container } = render(
      <Field label="Weight" hint="Used for W/kg.">
        <input aria-label="Weight" />
      </Field>,
    )
    const row = container.firstElementChild!
    expect(row.classList.contains('@container')).toBe(true)
    const classes = classesIn(row)
    expect(classes).toContain('@md:grid-cols-[minmax(160px,220px)_minmax(0,1fr)]')
    expect(classes.filter((c) => /^(sm|md|lg|xl|2xl):/.test(c))).toEqual([])
    expect(screen.getByText('Used for W/kg.')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Weight' })).toBeTruthy()
  })

  it('places the whole row with className, as in a two-column card', () => {
    const { container } = render(
      <div className="grid sm:grid-cols-2">
        <Field label="Notes" className="sm:col-span-2">
          <textarea aria-label="Notes" />
        </Field>
      </div>,
    )
    const row = container.firstElementChild!.firstElementChild!
    expect(row.classList.contains('sm:col-span-2')).toBe(true)
    expect(row.firstElementChild!.classList.contains('sm:col-span-2')).toBe(false)
  })
})

describe('Select', () => {
  it('never grows past its row for a long option, unless the caller says otherwise', () => {
    render(
      <>
        <Select aria-label="Journey">
          <option>Paris → Rome · 1132 mi, a very long name for a narrow card</option>
        </Select>
        <Select aria-label="Voice" className="max-w-sm" />
      </>,
    )
    expect(screen.getByRole('combobox', { name: 'Journey' }).classList.contains('max-w-full')).toBe(true)
    const voice = screen.getByRole('combobox', { name: 'Voice' }).classList
    expect(voice.contains('max-w-sm')).toBe(true)
    expect(voice.contains('max-w-full')).toBe(false)
  })
})
