// The page's Hogbucks calls, over the community channel (src/cloud/hogbucks.ts
// does the work, in main on the Mac and in the page on the web and iPhone).
import type { BoarCounts, BoarResult, DareResult, EarnResult, HogbucksCard, HogbucksInvites, HogbucksMe, LedgerRow, MyChase, MyDare, PaidRef, PetFed, SendResult, TossResult, WaitingRoast } from '@cloud/hogbucks'
import type { Flair } from '@core/hogbucks/flair'
import type { DareMode } from '@core/hogbucks/tray'
import type { BetMetric, MyBets } from '@core/hogbucks/bets'
import type { BigHog } from '@core/hogbucks/big-hog'
import type { BigHogUnlock } from '@core/hogbucks/big-hog-unlocks'
import type { CrewHogbucks } from '@core/hogbucks/crew-pot'
import type { MyHype } from '@core/hogbucks/hype'
import type { RaceFinish } from '@core/hogbucks/race-finish'
import type { Owned } from '@core/hogbucks/shop'
import type { MyBoard, Showcase, SillyRoad } from '@core/hogbucks/silly'
import type { CommunityOp } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'

/** One Hogbucks op over the community channel; throws the cloud's words. */
export async function call<T>(op: CommunityOp): Promise<T> {
  const r = await bridge().invoke('community', op)
  if (!r.ok) throw new Error(r.error ?? 'The cloud refused that.')
  return r.data as T
}

export const hogbucksCloud = {
  me: (feed = true) => call<HogbucksMe | null>({ op: 'hogbucksMe', feed }),
  ledger: (before?: number, limit?: number) => call<LedgerRow[]>({ op: 'hogbucksLedger', ...(before ? { before } : {}), ...(limit ? { limit } : {}) }),
  paidRefs: (since: number) => call<PaidRef[]>({ op: 'hogbucksPaidRefs', since }),
  earn: (kind: 'db:rides' | 'db:activities' | 'db:garminActivities', key: string, zoneS: number[], basis: string, max: number) => call<EarnResult>({ op: 'hogbucksEarn', kind, key, zoneS, basis, max }),
  invites: () => call<HogbucksInvites>({ op: 'hogbucksInvites' }),
  ftp: (key: string) => call<{ paid: number; from?: number; to?: number; reason?: string }>({ op: 'hogbucksFtp', key }),
  card: (userId: string) => call<HogbucksCard | null>({ op: 'hogbucksCard', userId }),
  prices: () => call<{ item: string; price: number | null }[]>({ op: 'hogbucksPrices' }),
  owned: () => call<Owned[]>({ op: 'hogbucksOwned' }),
  buy: (item: string, key: string) => call<{ price: number; balance: number }>({ op: 'hogbucksBuy', item, key }),
  use: (item: string, key: string) => call<boolean>({ op: 'hogbucksUse', item, key }),
  burn: (amount: number, key: string) => call<{ balance: number }>({ op: 'hogbucksBurn', amount, key }),
  send: (rider: string, item: string, amount: number | null, key: string) => call<SendResult>({ op: 'hogbucksSend', rider, item, amount, key }),
  watchMode: (mode: DareMode) => call<void>({ op: 'hogbucksWatchMode', mode }),
  feedPet: (pet: string, key: string) => call<PetFed>({ op: 'hogbucksFeedPet', pet, key }),
  dietPet: (pet: string, key: string) => call<PetFed>({ op: 'hogbucksDietPet', pet, key }),
  tossTreat: (rider: string, amount: number | null, key: string) => call<TossResult>({ op: 'hogbucksTossTreat', rider, amount, key }),
  watchTreats: () => call<void>({ op: 'hogbucksWatchTreats' }),
  shaveBlocked: () => call<boolean>({ op: 'hogbucksShaveBlocked' }),
  myFlair: () => call<Flair>({ op: 'hogbucksMyFlair' }),
  wear: (slot: 'title' | 'frame' | 'wave', item: string | null) => call<Flair>({ op: 'hogbucksWear', slot, item }),
  bribe: (what: string, coach: string | null, key: string) => call<{ paid: number; balance: number; crews: number }>({ op: 'hogbucksBribe', what, coach, key }),
  roast: (friend: string, coach: string | null, line: number, key: string) => call<{ paid: number; balance: number }>({ op: 'hogbucksRoast', friend, coach, line, key }),
  roastsWaiting: () => call<WaitingRoast[]>({ op: 'hogbucksRoastsWaiting' }),
  roastPlayed: (id: string) => call<boolean>({ op: 'hogbucksRoastPlayed', id }),
  roastMode: (mode: DareMode) => call<void>({ op: 'hogbucksRoastMode', mode }),
  roastsBack: () => call<number>({ op: 'hogbucksRoastsBack' }),
  sillyRoad: () => call<SillyRoad>({ op: 'hogbucksSillyRoad' }),
  showcase: (userId: string) => call<Showcase | null>({ op: 'hogbucksShowcase', userId }),
  nameSet: (kind: 'star' | 'hill', name: string, course: string | null, climb: string | null) => call<void>({ op: 'hogbucksNameSet', kind, name, course, climb }),
  statueSet: (course: string, atM: number) => call<void>({ op: 'hogbucksStatueSet', course, atM: Math.round(atM) }),
  boardBuy: (friend: string, words: string, key: string) => call<{ id: string; until: number | null; balance: number }>({ op: 'hogbucksBoardBuy', friend, words, key }),
  boardDown: (id: string) => call<boolean>({ op: 'hogbucksBoardDown', id }),
  boardsMine: () => call<MyBoard[]>({ op: 'hogbucksBoardsMine' }),
  dare: (rider: string, item: string, double: boolean, stake: number, key: string) => call<DareResult>({ op: 'hogbucksDare', rider, item, double, stake, key }),
  storm: (rider: string, amount: number, key: string) => call<{ id: string; pooled: number; full: boolean }>({ op: 'hogbucksStorm', rider, amount, key }),
  dareGate: (open: boolean, shield: boolean, budget: number, offer: readonly string[]) => call<void>({ op: 'hogbucksDareGate', open, shield, budget, offer: [...offer] }),
  dareStart: (id: string) => call<number | 'busy' | null>({ op: 'hogbucksDareStart', id }),
  dareResult: (id: string, result: string) => call<{ status: string; won: number; capped: boolean }>({ op: 'hogbucksDareResult', id, result }),
  daresMine: (since: number) => call<MyDare[]>({ op: 'hogbucksDaresMine', since }),
  dareWire: () => call<boolean>({ op: 'hogbucksDareWire' }),
  myBets: () => call<MyBets>({ op: 'hogbucksMyBets' }),
  challenge: (other: string, metric: 'zone' | 'days' | 'longest' | 'ftp20', stake: number, key: string) => call<string>({ op: 'hogbucksChallenge', other, metric, stake, key }),
  answerChallenge: (bet: string, accept: boolean) => call<void>({ op: 'hogbucksAnswerChallenge', bet, accept }),
  postBounty: (crew: string, metric: 'zone' | 'kj', stake: number, key: string) => call<string>({ op: 'hogbucksPostBounty', crew, metric, stake, key }),
  enterBounty: (bet: string) => call<void>({ op: 'hogbucksEnterBounty', bet }),
  callShot: (metric: Extract<BetMetric, 'zone' | 'power'>, value: number, stake: number, crew: string | null, key: string) => call<string>({ op: 'hogbucksCallShot', metric, value, stake, crew, key }),
  cancelBet: (bet: string) => call<void>({ op: 'hogbucksCancelBet', bet }),
  settle: (bet: string) => call<string>({ op: 'hogbucksSettle', bet }),
  setHouse: (on: boolean) => call<void>({ op: 'hogbucksSetHouse', on }),
  bigHog: () => call<BigHog>({ op: 'hogbucksBigHog' }),
  bigHogUnlocks: () => call<{ unlocks: BigHogUnlock[]; total: number }>({ op: 'hogbucksBigHogUnlocks' }),
  feedBigHog: (amount: number, key: string) => call<{ balance: number; total: number }>({ op: 'hogbucksFeedBigHog', amount, key }),
  crew: (crew: string) => call<CrewHogbucks>({ op: 'hogbucksCrew', crew }),
  crewDues: (crew: string, amount: number, key: string) => call<{ pot: number; balance: number }>({ op: 'hogbucksCrewDues', crew, amount, key }),
  crewBuy: (crew: string, item: string, key: string) => call<{ pot: number }>({ op: 'hogbucksCrewBuy', crew, item, key }),
  raceFinish: (race: string) => call<{ paid: number; reason?: string; details?: RaceFinish }>({ op: 'hogbucksRaceFinish', race }),
  hypeChip: (rider: string, amount: number, lengthS: number | null, key: string) => call<{ pot: number; balance: number }>({ op: 'hogbucksHypeChip', rider, amount, lengthS, key }),
  hypeSettle: (hype: string) => call<string>({ op: 'hogbucksHypeSettle', hype }),
  myHype: () => call<MyHype | null>({ op: 'hogbucksMyHype' }),
  boar: (rider: string, item: string, double: boolean, stake: number, key: string) => call<BoarResult>({ op: 'hogbucksBoar', rider, item, double, stake, key }),
  stampede: (rider: string, amount: number, key: string) => call<{ id: string; pooled: number; full: boolean }>({ op: 'hogbucksStampede', rider, amount, key }),
  boarResult: (id: string, result: 'pass' | 'fail' | 'void' | 'declined') => call<{ status: string; won: number; capped: boolean }>({ op: 'hogbucksBoarResult', id, result }),
  boarWire: () => call<boolean>({ op: 'hogbucksBoarWire' }),
  boarCounts: (userId: string) => call<BoarCounts | null>({ op: 'hogbucksBoarCounts', userId }),
  boarsMine: (since: number) => call<MyChase[]>({ op: 'hogbucksBoarsMine', since }),
}
