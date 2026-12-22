import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogbucksMe, LedgerRow } from '@cloud/hogbucks'

const DAY = 86_400_000
const NOW = Date.now()
let cloud = { signedIn: true, available: true }
let birthdayAsked = true

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))
vi.mock('../../cloud/runtime', () => ({ useCloud: <T,>(pick: (s: { status: typeof cloud }) => T) => pick({ status: cloud }) }))
vi.mock('../../hogbucks/runtime', () => ({ refreshHogbucks: async () => undefined }))
// the bets card has its own test; here, only whether it shows (left out of the iPhone build with the book)
const book = vi.hoisted(() => ({ shown: true }))
vi.mock('../../community/crew-race', () => ({ bookShown: () => book.shown }))
vi.mock('./Bets', () => ({ BetsCard: () => <div data-testid="hogbucks-bets" /> }))
vi.mock('../../hogbucks/earn-pass', () => ({ moreLedger: async () => undefined }))
const { saveMaxHr } = vi.hoisted(() => ({ saveMaxHr: vi.fn(async () => undefined) }))
let profile: { maxHr: number } | null = null
let seenRows: { rideId: string; at: number; maxHr: number }[] | undefined
vi.mock('../../db/athlete-repo', () => ({ currentProfile: async () => profile, updateProfile: async () => ({}), saveMaxHr }))
vi.mock('../../db/db', () => ({
  db: () => ({
    kv: { get: async (key: string) => (key === 'hogbucks.seen' && seenRows ? { value: seenRows } : undefined) },
    rides: { get: async (id: string) => (id === 'r1' ? { name: 'Tempo Tuesday' } : undefined) },
    activities: { get: async () => ({ name: 'Morning Run' }) },
  }),
}))
vi.mock('../../stores/settings', () => ({
  useSettings: <T,>(pick: (s: { hogbucks: { liveChip: string; birthdayAsked: boolean } }) => T) => pick({ hogbucks: { liveChip: 'peek', birthdayAsked } }),
  patchSettings: async () => undefined,
  settingsStore: { getState: () => ({ hogbucks: { liveChip: 'peek', birthdayAsked } }) },
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { PiggyBank } = await import('./PiggyBank')
const { unlocksStore } = await import('../../hogbucks/big-hog-unlocks')

const me = (over: Partial<HogbucksMe> = {}): HogbucksMe => ({
  startedAt: NOW - 40 * DAY,
  balance: 1_240,
  earned: 3_100,
  earnedYear: 3_100,
  lastWorkout: new Date(NOW - DAY).toISOString().slice(0, 10),
  hungryFrom: null,
  hungryBase: null,
  carryMilli: 0,
  owed: 0,
  rates: [1, 2, 3, 5, 7],
  ftpPerWatt: 10,
  ...over,
})
const row = (id: number, over: Partial<LedgerRow>): LedgerRow => ({ id, at: NOW, kind: 'earn', amount: 100, earned: true, dated: NOW - DAY, ref: 'workout:db:rides:r1', detail: null, ...over })

afterEach(() => {
  cleanup()
  hogbucksStore.setState({ ...EMPTY })
  cloud = { signedIn: true, available: true }
  birthdayAsked = true
  profile = null
  seenRows = undefined
})

describe('the piggy bank', () => {
  it('shows the balance, the meter and rank, and the list in words', async () => {
    hogbucksStore.setState({
      me: me(),
      loaded: true,
      payZones: { maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'intervals', at: NOW, loweredAt: null },
      ledger: [row(3, { kind: 'ftp', amount: 120, earned: false, ref: 'ftp:d.2', detail: { from: 250, to: 262 } }), row(2, {}), row(1, { kind: 'hungry', amount: -4, earned: false, ref: 'hungry:2026-12-01' })],
    })
    render(<PiggyBank />)
    expect(screen.getByTestId('piggy-bank').textContent).toContain('1,240')
    // 3,100 earned is a Shoat, 6,900 short of Porker
    expect(screen.getByText('Shoat')).toBeTruthy()
    expect(screen.getByText('6,900 to Porker')).toBeTruthy()
    const list = screen.getByTestId('hogbucks-ledger')
    expect(within(list).getByText('FTP jackpot · 250 W to 262 W')).toBeTruthy()
    expect(within(list).getByText('The hungry hog ate')).toBeTruthy()
    expect(await within(list).findByText('Tempo Tuesday · zone minutes')).toBeTruthy()
    // Garmin's five zones and what a minute pays in each
    const zones = screen.getByTestId('hogbucks-zones')
    expect(zones.textContent).toContain('From intervals.icu · Max 190 bpm')
    expect(zones.querySelectorAll('tbody tr')).toHaveLength(5)
    expect(zones.textContent).toContain('152–170 bpm')
    expect(zones.textContent).toContain('171+ bpm')
    expect(zones.textContent).not.toContain('Z5c')
    expect(zones.textContent).toContain('Anything under Zone 1 pays as Zone 1')
    // "Set yours" goes to max heart rate in Athlete & FTP
    expect(within(zones).getByText('Set yours')).toBeTruthy()
  })

  it('gives a week no figure until the list read holds all of it, as the top bar does', () => {
    hogbucksStore.setState({ me: me(), loaded: true, ledger: [row(1, { amount: 120, dated: NOW, at: NOW })], more: true })
    render(<PiggyBank />)
    // more pages, and the oldest row read is this week's: this week may have more
    expect(screen.getAllByTestId('week-bar').at(-1)!.textContent).not.toContain('120')
    act(() => hogbucksStore.setState({ more: false }))
    expect(screen.getAllByTestId('week-bar').at(-1)!.textContent).toContain('120')
  })

  it('shows a Garmin’s own zones as they are, with the way to overrule them in Settings', () => {
    hogbucksStore.setState({ me: me(), loaded: true, payZones: { maxHr: 199, bottoms: [102, 120, 140, 164, 180], source: 'garmin', own: true, at: NOW, loweredAt: null } })
    render(<PiggyBank />)
    const zones = screen.getByTestId('hogbucks-zones')
    expect(zones.textContent).toContain('From your Garmin · Max 199 bpm')
    expect(zones.textContent).toContain('102–119 bpm')
    expect(zones.textContent).toContain('164–179 bpm')
    expect(zones.textContent).toContain('Your Garmin’s own zones')
    expect(within(zones).queryByText('Set yours')).toBeNull()
    // Garmin's come first, and a max of the rider's own overrules them (Athlete & FTP)
    expect(within(zones).getByText('Use your own')).toBeTruthy()
    // 1, 2, 3, 5 and 7 a minute
    expect([...zones.querySelectorAll('tbody tr td:last-child')].map((td) => td.textContent?.replace(/\D/g, ''))).toEqual(['1', '2', '3', '5', '7'])
  })

  it('offers the most the strap has seen over the max in use, and makes it the one the zones go by', async () => {
    seenRows = [1, 2, 3].map((n) => ({ rideId: `r${n}`, at: NOW - n * DAY, maxHr: 190 }))
    // typed, but intervals.icu's comes before it and is higher than anything seen
    profile = { maxHr: 180 }
    const zones = { bottoms: [98, 117, 137, 156, 176], source: 'intervals' as const, at: NOW, loweredAt: null }
    hogbucksStore.setState({ me: me(), loaded: true, payZones: { ...zones, maxHr: 195 }, ledger: [] })
    render(<PiggyBank />)
    await act(async () => undefined)
    expect(screen.queryByRole('button', { name: 'Use 190' })).toBeNull()
    act(() => hogbucksStore.setState({ payZones: { ...zones, maxHr: 185 } }))
    await act(async () => screen.getByRole('button', { name: 'Use 190' }).click())
    expect(saveMaxHr).toHaveBeenCalledWith(190)
  })

  it('lists bets in words, and shows the bets card only where the book is', () => {
    hogbucksStore.setState({
      me: me(),
      loaded: true,
      ledger: [
        row(6, { kind: 'stake', amount: -300, earned: false, ref: 'stake:bet:b1', detail: { kind: 'h2h' } }),
        row(5, { kind: 'win', amount: 600, earned: false, ref: 'win:bet:b1:me', detail: { kind: 'h2h' } }),
        row(4, { kind: 'bighog', amount: -30, earned: false, ref: 'house:win:bet:b1:me', detail: { house: true } }),
        row(3, { kind: 'side', amount: 150, earned: false, ref: 'hogweek:2026-11-30' }),
        row(2, { kind: 'refund', amount: 200, earned: false, ref: 'refund:roast:r1', detail: { item: 'coach-roast', roast: 'r1' } }),
        row(1, { kind: 'stake', amount: -20, earned: false, ref: 'stake:hype:h1:k1', detail: { hype: 'h1' } }),
      ],
    })
    const { unmount } = render(<PiggyBank />)
    const list = screen.getByTestId('hogbucks-ledger')
    expect(within(list).getByText('On a head to head · held')).toBeTruthy()
    expect(within(list).getByText('Won a head to head')).toBeTruthy()
    expect(within(list).getByText('The house hog’s cut, to the Big Hog')).toBeTruthy()
    expect(within(list).getByText('Hog of the week')).toBeTruthy()
    expect(within(list).getByText('A roast that couldn’t play · back')).toBeTruthy()
    expect(screen.getByTestId('hogbucks-bets')).toBeTruthy()
    unmount()
    // where bets are left out (the iPhone), the same rows in plain words, never betting's
    book.shown = false
    render(<PiggyBank />)
    expect(screen.queryByTestId('hogbucks-bets')).toBeNull()
    const plain = screen.getByTestId('hogbucks-ledger')
    expect(within(plain).getByText('Held')).toBeTruthy()
    expect(within(plain).getByText('Won')).toBeTruthy()
    expect(within(plain).getByText('To the Big Hog')).toBeTruthy()
    expect(within(plain).getByText('A roast that couldn’t play · back')).toBeTruthy()
    // a friend's hype train is on the iPhone too, and keeps its words
    expect(within(plain).getByText('On a friend’s hype train · held')).toBeTruthy()
    expect(plain.textContent).not.toMatch(/head to head|bet|house hog/i)
    book.shown = true
  })

  it('says when it’s a Hog Day weekend, and words its doubles', () => {
    // the last UTC Saturday, today included: its weekend is on now only on the Saturday and Sunday
    const wd = new Date(NOW).getUTCDay()
    const weekend = new Date(NOW - ((wd + 1) % 7) * DAY).toISOString().slice(0, 10)
    const onNow = wd === 6 || wd === 0
    unlocksStore.setState({ unlocks: [{ id: 'hogday-1', kind: 'hogday', atTotal: 250_000, reachedAt: NOW - 7 * DAY, weekend }], total: 300_000 })
    hogbucksStore.setState({
      me: me(),
      loaded: true,
      ledger: [
        row(3, { kind: 'side', amount: 150, earned: false, ref: 'hogday:hogweek:2026-11-30', detail: { hogday: true } }),
        row(2, { kind: 'ftp', amount: 120, earned: false, ref: 'hogday:ftp:d.2', detail: { from: 250, to: 262, hogday: true } }),
        row(1, { kind: 'side', amount: 500, earned: false, ref: 'hogday:race:r9', detail: { name: 'Ironman 70.3', hogday: true } }),
      ],
    })
    render(<PiggyBank />)
    const list = screen.getByTestId('hogbucks-ledger')
    expect(within(list).getByText('Hog Day double · Hog of the week')).toBeTruthy()
    expect(within(list).getByText('Hog Day double · FTP jackpot · 250 W to 262 W')).toBeTruthy()
    expect(within(list).getByText('Hog Day double · Finished Ironman 70.3')).toBeTruthy()
    // the line shows only on the UTC Saturday and Sunday
    expect(screen.queryByTestId('hogbucks-hog-day') !== null).toBe(onNow)
    unlocksStore.setState({ unlocks: [], total: null })
  })

  it('warns that the hungry hog is about to wake, and says when it’s eating', () => {
    hogbucksStore.setState({ me: me({ lastWorkout: new Date(NOW - 12 * DAY).toISOString().slice(0, 10) }), loaded: true })
    const { unmount } = render(<PiggyBank />)
    expect(screen.getByTestId('hungry-hog').textContent).toContain('wakes in 3 days')
    unmount()
    hogbucksStore.setState({ me: me({ lastWorkout: new Date(NOW - 20 * DAY).toISOString().slice(0, 10), hungryFrom: '2026-01-01', hungryBase: 1_240 }), loaded: true })
    render(<PiggyBank />)
    expect(screen.getByTestId('hungry-hog').textContent).toContain('eating your Hogbucks')
  })

  it('says a negative balance has to be earned back', () => {
    hogbucksStore.setState({ me: me({ balance: -50 }), loaded: true })
    render(<PiggyBank />)
    expect(screen.getByTestId('piggy-bank').textContent).toContain('earn it back before you can buy anything')
  })

  it('asks for a sign-in when signed out, and asks the birthday once when the zones are a guess', () => {
    cloud = { signedIn: false, available: true }
    const { unmount } = render(<PiggyBank />)
    expect(screen.getByTestId('piggy-bank-signed-out')).toBeTruthy()
    unmount()
    cloud = { signedIn: true, available: true }
    birthdayAsked = false
    hogbucksStore.setState({ me: me(), loaded: true, payZones: { maxHr: 185, bottoms: [93, 111, 130, 148, 167], source: 'guess', at: NOW, loweredAt: null } })
    render(<PiggyBank />)
    expect(screen.getByTestId('birthday-input')).toBeTruthy()
  })
})
