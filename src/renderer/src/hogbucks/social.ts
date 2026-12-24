// Hogbucks with friends, over the community channel (src/cloud/hogbucks-social.ts
// does the work): the boards on Community → Boards, a year of Hogbucks for the
// year in review, and the boars beside a profile's meter. The database works it
// all out; a friend's only while they show their meter, never a balance.
import { useEffect, useState } from 'react'
import type { HogBoardPeriod, HogBoards, HogSocialCard, HogYear } from '@core/hogbucks/social'
import { call } from './client'

export const hogbucksSocial = {
  boards: (period: HogBoardPeriod) => call<HogBoards>({ op: 'hogbucksBoards', period }),
  week: (from: number) => call<HogBoards>({ op: 'hogbucksWeek', from }),
  year: (userId: string, year: number) => call<HogYear | null>({ op: 'hogbucksYear', userId, year }),
  card: (userId: string) => call<HogSocialCard | null>({ op: 'hogbucksSocialCard', userId }),
}

/** A year of a rider's Hogbucks, or null while it loads, they don't show it, or there's none (signed out, no cloud). */
export function useHogYear(userId: string | null | undefined, year: number): HogYear | null {
  const [got, setGot] = useState<{ key: string; y: HogYear | null } | null>(null)
  const key = `${userId ?? ''}:${year}`
  useEffect(() => {
    if (!userId || year < 2026) return
    let live = true
    hogbucksSocial
      .year(userId, year)
      .then((y) => live && setGot({ key, y }))
      .catch(() => live && setGot({ key, y: null }))
    return () => {
      live = false
    }
  }, [userId, year, key])
  return got?.key === key ? got.y : null
}
