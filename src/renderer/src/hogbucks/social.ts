// Hogbucks with friends, over the community channel (src/cloud/hogbucks-social.ts
// does the work): the boards on Community → Boards, a year of Hogbucks for the
// year in review, and the boars beside a profile's meter. The database works it
// all out; a friend's only while they show their meter, never a balance.
import { useEffect, useState } from 'react'
import { rankFor, type Rank } from '@core/hogbucks/ranks'
import type { HogBoardPeriod, HogBoards, HogSocialCard, HogYear } from '@core/hogbucks/social'
import { call } from './client'

export const hogbucksSocial = {
  boards: (period: HogBoardPeriod) => call<HogBoards>({ op: 'hogbucksBoards', period }),
  week: (from: number) => call<HogBoards>({ op: 'hogbucksWeek', from }),
  year: (userId: string, year: number) => call<HogYear | null>({ op: 'hogbucksYear', userId, year }),
  card: (userId: string) => call<HogSocialCard | null>({ op: 'hogbucksSocialCard', userId }),
}

/**
 * The Hogbucks rank of the rider and each friend who shows their meter, by user id, from the lifetime board; empty until
 * it's in, or signed out. Read once a visit, and again when who's a friend changes (`friends`, their ids as one string).
 */
export function useHogRanks(friends: string): ReadonlyMap<string, Rank> {
  const [ranks, setRanks] = useState<ReadonlyMap<string, Rank>>(NO_RANKS)
  useEffect(() => {
    if (!friends) return
    let live = true
    hogbucksSocial
      .boards('all')
      .then((b) => live && setRanks(new Map(b.riders.map((r) => [r.userId, rankFor(r.meter)]))))
      // a database without the boards, or offline: the list does without
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [friends])
  return friends ? ranks : NO_RANKS
}

const NO_RANKS: ReadonlyMap<string, Rank> = new Map()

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
