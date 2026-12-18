// The rider's wardrobe: what there is to wear on the road, how each piece is
// earned, and the look both the 2D and the 3D rider draw from.
export { CATALOG, HATCH, itemById, itemsFor, type WardrobeItem } from './catalog'
export { DEFAULT_BODY, DEFAULT_BODY_CHOICE, HAIR_COLOURS, resolveBody, SKIN_TONES, type BodyChoice, type Sex, type Swatch } from './body'
export { EARLY_COLOURS } from './colours'
export {
  ACCENT,
  COACH_COSTUMES,
  COSTUME_PATTERNS,
  EXTRA_SLOTS,
  GLOVES,
  NO_EXTRAS,
  SHOP_COSTUMES,
  SKIN,
  SLOTS,
  type AuraKind,
  type AuraLook,
  type BackKind,
  type BackLook,
  type BikeLook,
  type BitsKind,
  type BitsLook,
  type BodyLook,
  type CoachCostume,
  type CostumePattern,
  type ExtraLook,
  type ExtraSlot,
  type EyewearLook,
  type FaceKind,
  type FaceLook,
  type HatKind,
  type HatLook,
  type HelmetLook,
  type JerseyLook,
  type Look,
  type LookOf,
  type PantsLook,
  type PetKind,
  type PetHatKind,
  type PetLook,
  type ShopCostume,
  RIDER_PATTERNS,
  type RiderPattern,
  type ShopFrame,
  type Slot,
  type TrailKind,
  type TrailLook,
  type WheelsKind,
  type WheelsLook,
} from './look'
export {
  BLUR_RPM,
  canStand,
  carriesBaguette,
  carriesPet,
  carriesSirLoin,
  crestU,
  FIRE_ONLY,
  fireFree,
  directDrive,
  flameAt,
  gallops,
  hasWheels,
  HOP,
  hopAt,
  isShopFrame,
  petRides,
  previewHop,
  previewSpin,
  RIDING_PETS,
  SHOP_FRAMES,
  SPIN,
  spinAt,
} from './bike-kinds'
export { DEFAULT_OUTFIT, grownBy, resolveLook, type Outfit } from './outfit'
export { hiddenUntilOpen, MINUTES_FROM, type Unlock } from './unlock'
export { progressLabel, unlockLabel } from './unlock-label'
export { minutesShown, troughCost } from './trough-cost'
export { inscribes, keyMatcher, MOG_SECRET, ROMAN_SECRET } from './secret'
export { darken } from './tint'
export { carriesBikeKit, COACH_INK, COSTUME_INK, COSTUME_PANTS, costumeCoversLegs, costumeHat, isShopCostume, LONG_SLEEVES, shopCostume } from './costumes'
export { BELLY, BONE, CLAV_HAIR, CLAV_SKIN, DEEP, HIDE, HIDE_DARK, HOOF, isRider, riderOf, riderOver, SNOUT, SNOUT_DISC, SUIT, TUSK } from './riders'
export { PET_HATS, petHatOf, withPetHat } from './pet-hats'
export { CROWN_ART, CROWN_K, CROWN_WORDS, crownBanner, crownWords, fedOf, PET_FULL, PET_KINDS, PET_STEP, petFull, petKindOf, petSize, readPetFed, toCrown, withPetFed } from './pet-growth'
export { PET_NAME_MAX, petCalled, petNameProblem, petNoun, tidyPetName } from './pet-name'
export { computeUnlocks, hatchAtS, newlyUnlocked, wornOutfit, type Progress, type UnlockInput, type UnlockRide, type Unlocks } from './unlocks'
