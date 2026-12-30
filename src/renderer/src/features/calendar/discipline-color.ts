import type { Discipline } from '@core/sport/discipline'

/** Each discipline's colour, from the metric series (docs/BRAND.md, "Sport colours"). Always on a mark beside its icon or name, never the only sign. */
export const DISCIPLINE_COLOR: Record<Discipline, string> = {
  ride: 'var(--color-cadence)',
  run: 'var(--color-power)',
  swim: 'var(--color-speed)',
  strength: 'var(--color-wbal)',
  other: 'var(--color-z1)',
}

/** How much of the colour a surface takes: done is solid enough to read as filled, planned is a wash. */
export const wash = (d: Discipline, pct: number) => `color-mix(in oklab, ${DISCIPLINE_COLOR[d]} ${pct}%, var(--color-panel))`
