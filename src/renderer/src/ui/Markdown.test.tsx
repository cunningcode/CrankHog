import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('../platform/bridge', () => ({ bridge: () => ({ invoke }) }))
import { Markdown } from './Markdown'

const html = (text: string, breaks = false) => {
  const { container } = render(<Markdown text={text} breaks={breaks} />)
  return container.firstElementChild!
}
afterEach(() => cleanup())

describe('Markdown', () => {
  it('keeps single line breaks in a chat, and runs lines together elsewhere', () => {
    expect(html('one\ntwo', true).querySelectorAll('br')).toHaveLength(1)
    expect(html('one\ntwo').textContent).toBe('one two')
    expect(html('one\n\ntwo').querySelectorAll('p')).toHaveLength(2)
  })
  it('nests lists, and keeps numbering across blank lines', () => {
    const el = html('1. Warm-up\n   - 10m easy\n   - 3 strides\n\n2. Main set\n\n3. Home')
    expect(el.querySelectorAll('ol')).toHaveLength(1)
    expect(el.querySelectorAll('ol > li')).toHaveLength(3)
    expect(el.querySelectorAll('ol > li:first-child ul > li')).toHaveLength(2)
    expect(html('3. three').querySelector('ol')!.getAttribute('start')).toBe('3')
  })
  it('reads a table, with a row that’s short a cell', () => {
    const el = html('| Day | Ride |\n|:--|--:|\n| Tue | **2x20** |\n| Wed |\n\nAfter')
    expect([...el.querySelectorAll('th')].map((x) => x.textContent)).toEqual(['Day', 'Ride'])
    expect([...el.querySelectorAll('td')].map((x) => x.textContent)).toEqual(['Tue', '2x20', 'Wed', ''])
    expect(el.querySelector('td strong')).not.toBeNull()
    expect(el.querySelector('p')!.textContent).toBe('After')
  })
  it('shows code as it is, even before its end has come, and copies it', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    expect(html('```\n- 10m 65%\n**not bold**').querySelector('pre')!.textContent).toBe('- 10m 65%\n**not bold**')
    fireEvent.click(screen.getByRole('button', { name: 'Copy this' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy())
    expect(writeText).toHaveBeenCalledWith('- 10m 65%\n**not bold**')
    vi.unstubAllGlobals()
  })
  it('never lets HTML or an odd link through, and opens an https one in the browser', () => {
    const el = html('<img src=x onerror=alert(1)> [bad](javascript:alert(1)) [good](https://example.com/a)')
    expect(el.querySelector('img, a')).toBeNull()
    expect(el.textContent).toContain('[bad](javascript:alert(1))')
    fireEvent.click(screen.getByRole('button', { name: 'good' }))
    expect(invoke).toHaveBeenCalledWith('files.openUrl', { url: 'https://example.com/a' })
  })
  it('leaves sums and asterisks that aren’t emphasis alone', () => {
    expect(html('3 * 8 * 100 and 2*3*4').querySelector('em')).toBeNull()
    expect(html('do it *now* and **never *ever* stop**').querySelectorAll('em')).toHaveLength(2)
  })
})
