// Sessions a rider logged in CrankHog themselves (the Gym page, typed in, a FIT file) as friends get them, for riders who
// turn it on (Settings → Community → Sessions I log myself, community.shareSessions, off until they do): what sport,
// when, how long, how far. Never their words, effort, heart rate, sets or notes. A row beside Garmin's in sport_shares,
// under an 'own-' id, with a name from a fixed list, which the database holds it to: these cards can't be reported one by
// one, so nothing a rider wrote may reach a friend through them.
import { activityGroup, type SportGroup } from '../sport/group'
import { SHARE_WINDOW_DAYS } from './activity'
import type { SportSharePush } from './garmin-share'

/** What starts a logged session's share id; the rest is the activity's own. */
export const OWN_PREFIX = 'own-'

/** The names a logged session can go by, as the database has them (migration *_every_sport_social.sql session_name). */
export const SESSION_NAMES = ['Run', 'Swim', 'Workout', 'Strength training', 'Cardio', 'Yoga', 'Pilates', 'Mobility', 'Stretching', 'Squash', 'Tennis', 'Padel', 'Pickleball', 'Badminton', 'Basketball', 'Soccer', 'Hockey', 'Golf', 'Boxing', 'Climbing', 'Hiking', 'Walking', 'Rowing', 'Elliptical', 'Skiing', 'Snowboarding', 'Skating', 'Surfing', 'Kayaking', 'Dancing'] as const
export type SessionName = (typeof SESSION_NAMES)[number]

/** Words that say which, first match wins: the more particular before the general. */
const WORDS: [RegExp, SessionName][] = [
  [/\bsquash\b/i, 'Squash'],
  [/\bpickle ?ball\b/i, 'Pickleball'],
  [/\bpadel\b/i, 'Padel'],
  [/\bbadminton\b/i, 'Badminton'],
  [/\btennis\b/i, 'Tennis'],
  [/\bbasketball\b/i, 'Basketball'],
  [/\b(soccer|football|futsal)\b/i, 'Soccer'],
  [/\bhockey\b/i, 'Hockey'],
  [/\bgolf\b/i, 'Golf'],
  [/\b(kick)?boxing\b/i, 'Boxing'],
  [/\b(climbing|bouldering)\b/i, 'Climbing'],
  [/\bhik(e|ing)\b/i, 'Hiking'],
  [/\bwalk(ing)?\b/i, 'Walking'],
  [/\b(row|rowing|rower|erg)\b/i, 'Rowing'],
  [/\belliptical\b/i, 'Elliptical'],
  [/\bsnowboard(ing)?\b/i, 'Snowboarding'],
  [/\bski(ing)?\b/i, 'Skiing'],
  [/\bskat(e|ing)\b/i, 'Skating'],
  [/\bsurf(ing)?\b/i, 'Surfing'],
  [/\b(kayak(ing)?|paddl(e|ing))\b/i, 'Kayaking'],
  [/\bdanc(e|ing)\b/i, 'Dancing'],
  [/\byoga\b/i, 'Yoga'],
  [/\bpilates\b/i, 'Pilates'],
  [/\bmobility\b/i, 'Mobility'],
  [/\bstretch(ing)?\b/i, 'Stretching'],
  [/\b(strength|gym|weights?|lift(ing)?|core|circuit|crossfit|kettlebells?|calisthenics|body ?weight|push day|pull day|leg day|upper body|lower body|push ?ups?)\b/i, 'Strength training'],
  [/\bcardio\b/i, 'Cardio'],
]

export interface LoggedSession {
  id: string
  startedAt: number
  sport: string
  subSport?: string | null
  name: string
  label?: string
  group?: SportGroup
  source?: string
  movingS: number
  distanceM: number | null
  climbM?: number | null
}

/** What friends see it called: from the list, never the rider's words. `gym`: it has sets logged on the Gym page. */
export function sessionName(a: Pick<LoggedSession, 'sport' | 'subSport' | 'name' | 'label' | 'group'>, gym = false): SessionName {
  const group = activityGroup(a)
  if (group === 'run') return 'Run'
  if (group === 'swim') return 'Swim'
  const words = `${a.label ?? ''} ${a.name} ${a.sport} ${a.subSport ?? ''}`.replaceAll('_', ' ')
  return WORDS.find(([re]) => re.test(words))?.[1] ?? (gym ? 'Strength training' : 'Workout')
}

export const ownShareId = (a: Pick<LoggedSession, 'id'>): string => OWN_PREFIX + a.id

/**
 * Whether it's the rider's own to share: typed in, from the Gym page or a FIT file (rows from before 1.1 say no source
 * and are FIT files). Garmin's go their own way (garmin-share.ts); intervals.icu's can hold another app's data, so they
 * stay. Rides aren't here: they'd be ride totals, which count in challenges and duels.
 */
export const isLoggedSession = (a: LoggedSession): boolean =>
  (a.source === undefined || a.source === 'manual' || a.source === 'fit') && activityGroup(a) !== 'ride' && /^[0-9A-Za-z_-]{1,64}$/.test(a.id)

/** In the feed's five weeks, a minute to a day long. */
export const shouldShareSession = (a: LoggedSession, now: number): boolean =>
  isLoggedSession(a) && a.movingS >= 60 && a.movingS <= 86_400 && a.startedAt >= now - SHARE_WINDOW_DAYS * 86_400_000 && a.startedAt <= now + 86_400_000

export function sessionShareFrom(a: LoggedSession, gym = false): SportSharePush {
  const sport = activityGroup(a)
  return {
    shareId: ownShareId(a),
    startedAt: a.startedAt,
    name: sessionName(a, gym),
    sport: sport === 'run' || sport === 'swim' ? sport : 'other',
    movingS: Math.round(a.movingS),
    distanceM: Math.max(0, a.distanceM ?? 0),
    climbM: a.climbM && a.climbM > 0 ? a.climbM : null,
    path: null,
    shape: null,
  }
}
