// The countries and states a rider has ridden through on the shipped journeys (Ray, December 2026: a group of "all the
// countries that rider has been through" in the Passport). Worked out from where each journey starts and the borders on
// its road (the course data's `border` milestones), so a friend's Passport card, which carries only course ids and how
// far along, gives the same answer on any device. Imported routes don't count: there's no country lookup offline.

export interface StartPlace {
  country: string
  /** The state or nation it starts in, where the course goes on to cross into others of them. */
  region?: string
}

/** Where each shipped course starts. A new journey needs a line here (a test checks). */
export const COURSE_START: Readonly<Record<string, StartPlace>> = {
  'alpe-dhuez': { country: 'France' },
  amsterdam: { country: 'Netherlands' },
  banff: { country: 'Canada' },
  'big-sur': { country: 'United States', region: 'California' },
  'brandenburg-gate': { country: 'Germany' },
  'central-park': { country: 'United States', region: 'New York' },
  'coast-to-coast': { country: 'United States', region: 'California' },
  colosseum: { country: 'Italy' },
  copacabana: { country: 'Brazil' },
  danube: { country: 'Germany' },
  'eiffel-tower': { country: 'France' },
  'golden-gate': { country: 'United States', region: 'California' },
  'kyoto-nara': { country: 'Japan' },
  lejog: { country: 'United Kingdom', region: 'England' },
  'pacific-coast': { country: 'United States', region: 'Washington' },
  'paris-rome': { country: 'France' },
  'red-rock': { country: 'United States', region: 'Nevada' },
  'route-66': { country: 'United States', region: 'Illinois' },
  shibuya: { country: 'Japan' },
  stelvio: { country: 'Italy' },
  sydney: { country: 'Australia' },
  'table-mountain': { country: 'South Africa' },
  'tokyo-hiroshima': { country: 'Japan' },
  'tower-bridge': { country: 'United Kingdom', region: 'England' },
  ventoux: { country: 'France' },
}

/** Border milestones that are countries. Every border in the shipped data is in this set or BORDER_REGIONS (a test checks). */
export const BORDER_COUNTRIES: ReadonlySet<string> = new Set(['Austria', 'Slovakia', 'Hungary', 'Italy', 'Switzerland', 'France', 'Germany', 'Belgium', 'Netherlands', 'Luxembourg', 'Croatia', 'Serbia', 'Slovenia'])

/** Border milestones that are states or nations inside the country the road is in. */
export const BORDER_REGIONS: ReadonlySet<string> = new Set([
  'Arizona',
  'California',
  'Illinois',
  'Indiana',
  'Iowa',
  'Kansas',
  'Missouri',
  'Nebraska',
  'Nevada',
  'New Mexico',
  'New York',
  'Ohio',
  'Oklahoma',
  'Oregon',
  'Pennsylvania',
  'Scotland',
  'Texas',
  'Utah',
  'Wyoming',
])

export interface Border {
  atM: number
  name: string
}

export interface PlaceRidden {
  name: string
  /** The country a state or nation is in; the country itself for a country. */
  country: string
  /** The journeys that took the rider there, by course id, in the order given. */
  via: string[]
}

export interface PlacesRidden {
  countries: PlaceRidden[]
  regions: PlaceRidden[]
}

/**
 * Countries and regions reached on these journeys: a course's start once the rider has ridden any of it, each border
 * once they're past it. `bordersOf` gives a course's border milestones in order, or null for one this build doesn't know.
 */
export function placesRidden(entries: readonly { courseId: string; progressM: number }[], bordersOf: (courseId: string) => readonly Border[] | null): PlacesRidden {
  const countries = new Map<string, PlaceRidden>()
  const regions = new Map<string, PlaceRidden>()
  const add = (to: Map<string, PlaceRidden>, name: string, country: string, via: string) => {
    const p = to.get(name)
    if (!p) to.set(name, { name, country, via: [via] })
    else if (!p.via.includes(via)) p.via.push(via)
  }
  for (const e of entries) {
    const start = COURSE_START[e.courseId]
    const borders = bordersOf(e.courseId)
    if (!start || !borders || e.progressM <= 0) continue
    let country = start.country
    add(countries, country, country, e.courseId)
    if (start.region) add(regions, start.region, country, e.courseId)
    for (const b of [...borders].sort((x, y) => x.atM - y.atM)) {
      if (b.atM > e.progressM) break
      if (BORDER_COUNTRIES.has(b.name)) {
        country = b.name
        add(countries, country, country, e.courseId)
      } else if (BORDER_REGIONS.has(b.name)) add(regions, b.name, country, e.courseId)
    }
  }
  return { countries: [...countries.values()], regions: [...regions.values()] }
}
