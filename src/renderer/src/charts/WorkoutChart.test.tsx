import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkoutChart, type ProfileBlock } from './WorkoutChart'

// Ten minutes: five easy, two at threshold, three easy.
const BLOCKS: ProfileBlock[] = [
  { startS: 0, endS: 300, from: 0.55, to: 0.55, kind: 'steady' },
  { startS: 300, endS: 420, from: 1.05, to: 1.05, kind: 'steady' },
  { startS: 420, endS: 600, from: 0.5, to: 0.5, kind: 'steady' },
]
const RAY = [102, 120, 140, 164, 180]

/** Heart rate for the first `n` seconds: easy (Z2), then climbing through Z3 into Z4, with a strap dropout. */
function hrFor(n: number): (number | null)[] {
  const out = new Array<number | null>(600).fill(null)
  for (let i = 0; i < n; i++) out[i] = i < 300 ? 125 : Math.min(170, 125 + (i - 300) * 0.5)
  for (let i = 200; i < 210; i++) out[i] = 0 // a strap that lost contact sends 0: not drawn
  return out
}

describe('the workout chart’s heart rate', () => {
  afterEach(cleanup)

  it('draws heart rate in its zones’ colours, Garmin’s, with a bpm scale ticked where Zones 2 to 5 start', () => {
    render(<WorkoutChart blocks={BLOCKS} durationS={600} ftpW={250} hr={hrFor(420)} hrBottoms={RAY} cursorS={420} title="Workout" />)
    const line = screen.getByTestId('actual-hr-line')
    const zones = [...line.querySelectorAll('path[data-zone]')].map((p) => p.getAttribute('data-zone'))
    // Z2 before and after the dropout, then Z3 and Z4 as it climbs
    expect(zones).toEqual(['2', '2', '3', '4'])
    const strokes = [...line.querySelectorAll('path[data-zone]')].map((p) => p.getAttribute('stroke'))
    expect(strokes).toEqual(['var(--color-z2)', 'var(--color-z2)', 'var(--color-z3)', 'var(--color-z5)'])
    expect(screen.getByTestId('hr-scale').textContent).toBe('bpm120140164180')
  })

  it('has no scale in the compact strip under the full window’s cockpit, and the line all the same', () => {
    render(<WorkoutChart blocks={BLOCKS} durationS={600} ftpW={250} hr={hrFor(420)} hrBottoms={RAY} cursorS={420} height={44} compact title="Workout" />)
    expect(screen.getByTestId('actual-hr-line')).toBeTruthy()
    expect(screen.queryByTestId('hr-scale')).toBeNull()
  })

  it('draws nothing of heart rate before there is any, nor without a strap', () => {
    render(<WorkoutChart blocks={BLOCKS} durationS={600} ftpW={250} hr={hrFor(0)} hrBottoms={RAY} cursorS={0} title="Workout" />)
    expect(screen.queryByTestId('actual-hr-line')).toBeNull()
    expect(screen.queryByTestId('hr-scale')).toBeNull()
    cleanup()
    render(<WorkoutChart blocks={BLOCKS} durationS={600} ftpW={250} cursorS={0} title="Workout" />)
    expect(screen.queryByTestId('actual-hr-line')).toBeNull()
  })

  it('draws heart rate in heart-rate red when the zones aren’t known yet', () => {
    render(<WorkoutChart blocks={BLOCKS} durationS={600} ftpW={250} hr={hrFor(420)} hrBottoms={null} cursorS={420} title="Workout" />)
    const line = screen.getByTestId('actual-hr-line')
    const strokes = new Set([...line.querySelectorAll('path')].slice(1).map((p) => p.getAttribute('stroke')))
    expect([...strokes]).toEqual(['var(--color-hr)'])
    expect(screen.getByTestId('hr-scale').textContent).toBe('bpm')
  })

  // Jack's ride (December 2026): the strap came in after the chart was drawn, the scale took its room on the right, and
  // the blocks kept their old width, so the cursor sat well short of an interval's end with 13 s of it left.
  it('keeps the blocks under the cursor and the lines when heart rate comes in after the start', () => {
    const chart = (n: number) => <WorkoutChart blocks={BLOCKS} durationS={600} ftpW={250} actual={hrFor(n)} hr={hrFor(n)} hrBottoms={RAY} cursorS={420} title="Workout" />
    const drawn = () => [...screen.getByRole('img').querySelectorAll('path')].map((p) => p.getAttribute('d'))
    const { rerender } = render(chart(0))
    rerender(chart(420))
    const late = drawn()
    cleanup()
    render(chart(420))
    expect(late).toEqual(drawn())
  })
})
