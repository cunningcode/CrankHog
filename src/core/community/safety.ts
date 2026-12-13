// Keeping Community safe (supabase/migrations/*_community_safety.sql): the
// terms a rider agrees to before using it, reporting a ride, comment or rider,
// and blocking. What the database does with each is described there.
import { CONTACT_EMAIL } from '../support/contact'

/** `hog_name` is a star's or hill's name from the Hogbucks shop, `hog_board` a billboard a friend put on the rider's road. */
export type ReportKind = 'ride' | 'comment' | 'rider' | 'cheer' | 'gift' | 'crew' | 'challenge' | 'crew_post' | 'crew_race' | 'crew_list_item' | 'watch_cheer' | 'hog_name' | 'hog_board'
export type ReportReason = 'offensive' | 'harassment' | 'sexual' | 'spam' | 'other'

/** Why a rider reports something, in the order the report form lists them. */
export const REPORT_REASONS: readonly { id: ReportReason; label: string }[] = [
  { id: 'offensive', label: 'Hateful or offensive' },
  { id: 'harassment', label: 'Bullying or harassment' },
  { id: 'sexual', label: 'Sexual content' },
  { id: 'spam', label: 'Spam or a fake account' },
  { id: 'other', label: 'Something else' },
]

export const REPORT_NOTE_MAX = 500

/** What the report form says happens next. */
export const REPORT_PROMISE = 'It disappears for you straight away. The developer reads every report and acts on it within 24 hours.'

/**
 * The terms a rider agrees to. Bump the version when they change enough that
 * riders must agree again, and change the site's terms page (crankhog.app/terms)
 * to match.
 */
export const COMMUNITY_TERMS_VERSION = '2026-12-13'

export const COMMUNITY_TERMS: readonly string[] = [
  'No hate, harassment, threats, bullying, sexual content or spam: not in comments, smack board posts, stickers or pictures, cheers while watching a friend ride, names, photos, race names, ride titles or notes. CrankHog has zero tolerance for objectionable content and abusive riders.',
  'Report anything that breaks these rules. It disappears for you at once, and the developer acts on every report within 24 hours: content that breaks them is removed, and so is the rider who posted it.',
  'Block anyone, any time. You stop seeing each other’s rides and comments, and they can’t find, add or watch you again.',
  'Hogbucks are for fun: they have no cash value, can’t be bought, sold or cashed out, and can be corrected after a bug. Dares are your choice, and stop at once for safety.',
  `Questions or problems: ${CONTACT_EMAIL}.`,
]

/**
 * The version CrankHog 2.0 asks about. It reads only `termsAgreed` and `termsAsked`, and wants exactly this there, so
 * newer versions keep their own answers in `termsAccepted` and `termsAskedLatest` and only ever raise the old pair to
 * this: a rider with a 2.0 device and a newer one is never asked back and forth, and never has sharing turned off by
 * the older one.
 */
export const LEGACY_TERMS_VERSION = '2026-12-02'

/** The Community settings the terms touch (settings.community). */
export interface TermsPrefs {
  shareRides: boolean
  /** What 2.0 reads: raised to LEGACY_TERMS_VERSION when a newer version agrees, never lowered. */
  termsAgreed: string | null
  termsAsked: string | null
  /** The newest version agreed to, by a version newer than 2.0. */
  termsAccepted?: string | null
  /** The newest version asked about, by a version newer than 2.0. */
  termsAskedLatest?: string | null
  sharingPaused: boolean
}

/** The newest of some versions (dates sort as text), or null with none. */
const newest = (...versions: (string | null | undefined)[]): string | null => versions.filter((v): v is string => !!v).sort().at(-1) ?? null

/** Whether a rider has agreed to the terms as they are now (or newer ones). */
export function agreedToTerms(p: Pick<TermsPrefs, 'termsAgreed' | 'termsAccepted'>): boolean {
  const v = newest(p.termsAgreed, p.termsAccepted)
  return v !== null && v >= COMMUNITY_TERMS_VERSION
}

/**
 * Whether to put the terms to a signed-in rider when the app opens: once for
 * each version, and never once they've agreed to it. New riders agree as they
 * sign up, so only riders who were already signed in get asked.
 */
export function shouldAskTerms(p: TermsPrefs): boolean {
  const asked = newest(p.termsAsked, p.termsAskedLatest)
  return !agreedToTerms(p) && !(asked !== null && asked >= COMMUNITY_TERMS_VERSION)
}

/**
 * What to put back for a rider who agreed on a newer version when a 2.0 device (which knows nothing of
 * `termsAccepted`) got in the way: 2.0's own fields back up to its version, so it doesn't ask again; and sharing back
 * on, if that device's "Not now" paused it (nothing else can pause sharing for a rider who has agreed). Null when
 * nothing needs it.
 */
export function termsRepair(p: TermsPrefs): Partial<TermsPrefs> | null {
  if (!(p.termsAccepted && p.termsAccepted >= COMMUNITY_TERMS_VERSION)) return null
  const agreed = newest(p.termsAgreed, LEGACY_TERMS_VERSION)
  const asked = newest(p.termsAsked, LEGACY_TERMS_VERSION)
  const fix: Partial<TermsPrefs> = {}
  if (agreed !== p.termsAgreed) fix.termsAgreed = agreed
  if (asked !== p.termsAsked) fix.termsAsked = asked
  if (p.sharingPaused) Object.assign(fix, { shareRides: true, sharingPaused: false })
  return Object.keys(fix).length ? fix : null
}

/**
 * The settings after a rider answers. Agreeing turns sharing back on if "Not
 * now" turned it off; "Not now" stops sharing rides with friends until they
 * agree (on the Community page), and remembers whether sharing was on. No
 * version is ever lowered.
 */
export function answerTerms<T extends TermsPrefs>(p: T, agree: boolean): T {
  const askedLatest = newest(p.termsAskedLatest, COMMUNITY_TERMS_VERSION)
  if (agree) {
    return {
      ...p,
      termsAccepted: newest(p.termsAccepted, COMMUNITY_TERMS_VERSION),
      termsAskedLatest: askedLatest,
      termsAgreed: newest(p.termsAgreed, LEGACY_TERMS_VERSION),
      termsAsked: newest(p.termsAsked, LEGACY_TERMS_VERSION),
      shareRides: p.shareRides || p.sharingPaused,
      sharingPaused: false,
    }
  }
  return { ...p, termsAskedLatest: askedLatest, shareRides: false, sharingPaused: p.sharingPaused || p.shareRides }
}
