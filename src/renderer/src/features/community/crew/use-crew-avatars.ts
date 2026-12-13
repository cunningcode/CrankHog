// What each crew-mate wears, for the banner and the smack board's faces:
// loaded once per crew page (crew_avatars).
import { useEffect, useState } from 'react'
import type { AvatarCard } from '@core/avatar/card'
import { community } from '../../../community/client'
import { noteFlair } from '../../../hogbucks/flair'

export function useCrewAvatars(crewId: string): ReadonlyMap<string, AvatarCard | null> {
  const [avatars, setAvatars] = useState<{ crew: string; map: Map<string, AvatarCard | null> } | null>(null)
  useEffect(() => {
    let live = true
    community
      .crewAvatars(crewId)
      .then((rows) => {
        noteFlair(rows)
        if (live) setAvatars({ crew: crewId, map: new Map(rows.map((r) => [r.userId, r.avatar])) })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [crewId])
  return avatars?.crew === crewId ? avatars.map : EMPTY
}

const EMPTY: ReadonlyMap<string, AvatarCard | null> = new Map()
