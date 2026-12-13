// A coach named by id from someone else's app (a bribe's line on the smack board, a roast): the built-in coach's name,
// or "Their coach" for one this build doesn't offer (the iPhone's parodies), a custom coach (their own words, which
// never travel), or a coach behind a secret this rider hasn't found, so the line never gives the secret away.
import { PACKS } from '@core/persona'
import { personaHidden, SECRET_COACHES } from '../coach/available'
import { settingsStore } from '../stores/settings'

export function coachLabel(id: string | null | undefined): { name: string; known: boolean } {
  const pack = id ? PACKS.find((p) => p.meta.id === id) : undefined
  if (!pack || personaHidden(pack.meta.id)) return { name: 'Their coach', known: false }
  const secret = Object.hasOwn(SECRET_COACHES, pack.meta.id) ? SECRET_COACHES[pack.meta.id]! : null
  if (secret && !settingsStore.getState().wardrobe.secrets.includes(secret)) return { name: 'Their coach', known: false }
  return { name: pack.meta.name, known: true }
}
