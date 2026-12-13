import type { Look, PetHatKind } from './look'

// The pet hats from the Hogbucks shop (core/hogbucks/shop.ts `pet-hat`, Ray's
// pick: "a tiny helmet for the dog, a crown for the dragon"). Bought once, they
// all open, and the rider picks one for whatever pet follows them. A hat is a
// layer on the pet, never a slot, so it's kept as a field of its own in
// `settings.wardrobe` (`petHat`) and on the avatar card, and an outfit or a
// patch from before it is still whole. Ids are persisted keys: never rename one.

export const PET_HATS: readonly { id: PetHatKind; name: string }[] = [
  { id: 'helmet', name: 'Tiny helmet' },
  { id: 'crown', name: 'Crown' },
  { id: 'party', name: 'Party hat' },
  { id: 'top', name: 'Top hat' },
]

/** A pet hat's id as kept (a setting, an avatar card), or null for none or one this version doesn't know. */
export const petHatOf = (v: unknown): PetHatKind | null => (typeof v === 'string' && PET_HATS.some((h) => h.id === v) ? (v as PetHatKind) : null)

/** The look with the pet in `hat` (or none), the same object when nothing changes. No pet, no hat. */
export function withPetHat(look: Look, hat: PetHatKind | null): Look {
  const want = look.pet.kind === 'none' ? undefined : (hat ?? undefined)
  if (look.pet.hat === want) return look
  const { hat: _old, ...pet } = look.pet
  return { ...look, pet: want ? { ...pet, hat: want } : pet }
}
