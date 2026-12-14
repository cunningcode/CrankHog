import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { MINUTES_FROM, MOG_SECRET, petHatOf, resolveBody, resolveLook, withPetFed, withPetHat, wornOutfit } from '@core/wardrobe'
import { owns } from '@core/hogbucks/shop'
import { currentProfile, DEFAULT_WEIGHT_KG, ftpHistory } from '../db/athlete-repo'
import { db } from '../db/db'
import { isNative } from '../platform/native'
import { useSettings } from '../stores/settings'
import { chosenOutfit, freshUnlocks, WARDROBE_ACCENT, wardrobeStore } from './store'
import { finishingRide, unlocksOf } from './unlock-data'
import { useHogbucks } from '../hogbucks/store'
import { boughtWardrobe } from '../hogbucks/shop'
import { mustacheUntilOf } from '@core/hogbucks/tray'

// Keeps the wardrobe store in step with the rider's rides, journeys and
// settings. Mounted once, at the root; draws nothing.

export function WardrobeSync() {
  const wardrobe = useSettings((s) => s.wardrobe)
  // what the rider has bought with Hogbucks opens in the wardrobe too (the `bought` unlock)
  const owned = useHogbucks((s) => s.owned)
  const bought = useMemo(() => boughtWardrobe(owned), [owned])
  // the treats each pet has had (core/wardrobe/pet-growth.ts), with the piggy bank
  const petFed = useHogbucks((s) => s.me?.petFed)
  // a mustache a friend drew on while watching (a Hogbucks prank): on the look everywhere it's drawn, until it runs out
  // (`washed` comes round as it does, so the look is worked out again then)
  const [washed, setWashed] = useState(0)
  useEffect(() => {
    const o = owned.find((x) => x.item === 'prank-mustache')
    if (!o?.until || o.until <= Date.now()) return
    const t = setTimeout(() => setWashed((n) => n + 1), Math.min(o.until - Date.now() + 50, 2 ** 31 - 1))
    return () => clearTimeout(t)
  }, [owned])
  const base = useLiveQuery(async () => {
    const [rides, ftp, profile, finished, others] = await Promise.all([
      db().rides.toArray(),
      ftpHistory(),
      currentProfile(),
      db().journeys.filter((j) => j.finishedAt !== null).toArray(),
      // the other sports only count on the minutes ladder when they're meant to (core/wardrobe/unlock.ts)
      MINUTES_FROM === 'all' ? db().activities.toArray() : Promise.resolve([]),
    ])
    const otherMinutes = others.reduce((s, a) => s + (Number.isFinite(a.movingS) ? Math.max(0, a.movingS) : 0), 0) / 60
    return { rides, ftp, weightKg: profile?.weightKg ?? DEFAULT_WEIGHT_KG, sex: profile?.sex ?? null, journeysFinishedBy: finished.map(finishingRide), otherMinutes }
  }, [])

  useEffect(() => {
    if (!base) return
    const { sex: profileSex, ...rest } = base
    // the brainrot set never opens on the iPhone, where its word does nothing (core/wardrobe/secret.ts)
    const data = { ...rest, secrets: isNative() ? wardrobe.secrets.filter((s) => s !== MOG_SECRET) : wardrobe.secrets, bought }
    const unlocks = unlocksOf(data)
    const worn = wornOutfit(chosenOutfit(wardrobe), unlocks.unlocked)
    const body = resolveBody(wardrobe, profileSex)
    const prev = wardrobeStore.getState()
    // the same look object while nothing changes, so nothing downstream redraws for nothing (the minutes trained grow
    // the ducklings, the beard and the egg's crack, so they're in it too)
    // the pet's hat from the shop, while the hats are the rider's (a layer on the pet, kept as its own setting)
    const hatted = withPetHat(resolveLook(worn, WARDROBE_ACCENT, body, unlocks.minutes), owns(owned, 'pet-hat', Date.now()) ? petHatOf(wardrobe.petHat) : null)
    // as big as its treats have made it
    const resolved = withPetFed(hatted, hatted.pet.kind === 'none' ? 0 : (petFed?.[hatted.pet.kind] ?? 0))
    const next = mustacheUntilOf(owned, Date.now()) !== null ? { ...resolved, mustache: true } : resolved
    const look = JSON.stringify(next) === JSON.stringify(prev.look) ? prev.look : next
    wardrobeStore.setState({ data, unlocks, worn, look, fresh: freshUnlocks(unlocks, wardrobe.seen) })
  }, [base, wardrobe, bought, owned, washed, petFed])

  return null
}
