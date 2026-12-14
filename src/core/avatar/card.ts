import { fedOf, HAIR_COLOURS, itemById, petHatOf, resolveBody, resolveLook, SKIN_TONES, SLOTS, withPetFed, withPetHat, type BodyLook, type Look, type Outfit, type PetHatKind, type Sex } from '../wardrobe'

// The avatar as friends get it: what the rider wears and their body, as the
// ids the wardrobe keeps (never colours or words: a pet's name stays on the
// rider's own devices, out of reach of reports and moderation), so a friend's app draws it
// from its own catalogue. An id that app doesn't know yet (a newer item) is
// worn as that slot's default there. Put up with the profile; read back on a
// friend's profile page and with their waves.

export interface AvatarCard {
  v: 1
  outfit: Partial<Outfit>
  sex: Sex
  skin: string
  hair: string
  /**
   * A mustache a friend drew on in marker (a Hogbucks prank, core/hogbucks/tray.ts) until this, ms: friends' apps draw it
   * until then. Left out when there's none.
   */
  mustache?: number
  /** The pet's hat from the Hogbucks shop (core/wardrobe/pet-hats.ts), as an id; left out when there's none. */
  petHat?: PetHatKind
  /**
   * The treats the pet they have with them has had (core/wardrobe/pet-growth.ts: bigger with each, the crown at 50), a
   * count only; left out at none. Older apps ignore it and draw the pet at its starting size.
   */
  petFed?: number
}

/** A mustache lasts a day; one said to last much longer than that is nonsense, and isn't drawn. */
const MUSTACHE_MAX_MS = 2 * 86_400_000

const ID = /^[a-z0-9.-]{1,40}$/

/** The card for what the rider wears now; `sex` is already settled (their choice, else their profile's). */
export function avatarCard(worn: Outfit, body: { sex: Sex; skin: string; hair: string }, mustacheUntil: number | null = null, petHat: PetHatKind | null = null, petFed = 0): AvatarCard {
  return {
    v: 1,
    outfit: { ...worn },
    sex: body.sex,
    skin: body.skin,
    hair: body.hair,
    ...(mustacheUntil !== null ? { mustache: Math.round(mustacheUntil) } : {}),
    ...(petHat ? { petHat } : {}),
    ...(fedOf(petFed) > 0 ? { petFed: fedOf(petFed) } : {}),
  }
}

/** A card as it comes back from the cloud: anything that isn't one is null, and odd fields are dropped one by one. */
export function readAvatar(raw: unknown): AvatarCard | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  // a later version's card still has the fields this one knows: read those, so a friend on a newer app isn't drawn
  // as the default rider
  if (typeof r.v !== 'number' || !(r.v >= 1)) return null
  const outfit: Partial<Outfit> = {}
  const o = r.outfit && typeof r.outfit === 'object' && !Array.isArray(r.outfit) ? (r.outfit as Record<string, unknown>) : {}
  for (const s of SLOTS) {
    const id = o[s]
    if (typeof id === 'string' && ID.test(id)) outfit[s] = id
  }
  const known = (list: readonly { id: string }[], v: unknown, fallback: string) => (typeof v === 'string' && list.some((x) => x.id === v) ? v : fallback)
  return {
    v: 1,
    outfit,
    sex: r.sex === 'female' ? 'female' : 'male',
    skin: known(SKIN_TONES, r.skin, 'peach'),
    hair: known(HAIR_COLOURS, r.hair, 'dark-brown'),
    ...(typeof r.mustache === 'number' && Number.isFinite(r.mustache) && r.mustache > 0 ? { mustache: r.mustache } : {}),
    ...(petHatOf(r.petHat) ? { petHat: petHatOf(r.petHat)! } : {}),
    ...(fedOf(r.petFed) > 0 ? { petFed: fedOf(r.petFed) } : {}),
  }
}

export const cardBody = (card: AvatarCard): BodyLook => resolveBody({ sex: card.sex, skin: card.skin, hair: card.hair })

/** Whether a card's mustache is on at `now`: until a time still to come, and no further off than a mustache lasts. */
export const cardMustache = (card: AvatarCard | null, now: number): boolean => !!card?.mustache && card.mustache > now && card.mustache - now <= MUSTACHE_MAX_MS

/**
 * The look to draw for a card (the default rider when there's none), with a friend's mustache while it's on (`now`, the
 * clock, ms). On the iPhone (`phone`), anything behind a secret the iPhone never has (the shop's secret rider, catalog.ts
 * `secret`) is worn as that slot's default, as the rider's own would be there.
 */
export function cardLook(card: AvatarCard | null, accent: string, opts: { phone?: boolean; now?: number } = {}): Look {
  if (!card) return resolveLook({}, accent)
  const outfit = opts.phone ? Object.fromEntries(Object.entries(card.outfit).filter(([, id]) => !itemById(id)?.secret)) : card.outfit
  const look = withPetFed(withPetHat(resolveLook(outfit, accent, cardBody(card)), card.petHat ?? null), card.petFed ?? 0)
  return cardMustache(card, opts.now ?? Date.now()) ? { ...look, mustache: true } : look
}
