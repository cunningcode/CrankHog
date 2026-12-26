import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { CloudApi } from '../../src/cloud/api'
import { WatchSessions } from '../../src/cloud/watch'
import type { RideExtras } from '../../src/core/community/extras'
import { TICK_MS, type WatchHeard, type WatchHello, type WatchTick } from '../../src/core/community/watch'
import { nextRaceCard, type RaceCard } from '../../src/core/crew-race/card'
import { courseRoute, shareCourse } from '../../src/core/crew-race/course'
import { predictionSpread, predictSplit } from '../../src/core/crew-race/predict'
import { zonedStart } from '../../src/core/crew-race/zone'
import { syntheticPoints } from '../../src/core/routes/synthetic'
import { addDays } from '../../src/core/workout/schedule'
import { launchApp, type Launched } from '../e2e/launch'
import { codeFor, signIn, stack, type LocalStack } from '../e2e/local-supabase'
import { clip, CLIPPING } from './clip'
import { avatarPhoto } from './avatar-photo'
import { activityRow, seedRider, type Rider, type Seeded } from './community-seed'

/**
 * The README's Community pictures, into docs/screenshots/: the feed, a
 * friend's profile, the same friend out riding with a wave from her, a crew,
 * the Inbox, the crew's race, watching a friend ride, and Wrapped. Part of
 * `npm run screenshots`, but only when a Supabase stack runs on this machine,
 * never the hosted project, with Realtime for watching a ride:
 *
 *   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
 *   npm run build
 *   CRANKHOG_LIVE_SUPABASE=1 npx playwright test --config=playwright.screenshots.config.ts --project=readme tests/screenshots/community.spec.ts
 *
 * Everyone in them is made up (community-seed.ts). You and Marta are two Mac
 * app profiles, each with a year of rides, signed in to the local stack: the
 * app works out their trophy cases, profile cards and feed cards itself and
 * puts them up the way it always does. Kofi, Ines and Tom exist only in the
 * database, with a few weeks of rides each. Friendships, the crew, a duel,
 * kudos, reactions and comments are written straight into the database, as if
 * each of them had pressed the buttons. For the crew's race and the ride being
 * watched, the others sign in from here with the app's own cloud client and do
 * what their apps would: join the race and put a line up, post, open a room
 * and send the ride into it, watch and cheer.
 */

test.describe.configure({ mode: 'serial' })
test.skip(!process.env.CRANKHOG_LIVE_SUPABASE, 'opt-in: needs a local Supabase (npx supabase start)')

const OUT = join(__dirname, '../../docs/screenshots')
const WIDTH = 1600
const HEIGHT = 1000
/** The profile's totals down to the bottom of the power curve. */
const STATS_HEIGHT = 1220
const DAY = 86_400_000
const run = Date.now().toString(36)

let s: LocalStack
let you: Launched | null = null
const ids: Record<string, string> = {}

// --- The riders ----------------------------------------------------------------

const MARTA: Rider = {
  key: 'marta',
  seed: 7,
  ftp: [246, 268],
  weightKg: 61,
  lthr: 172,
  skip: 0.15,
  week: {
    1: { session: ['vo2', 'threshold', 'vo2', 'anaerobic'], hour: 6 },
    2: { session: 'drop', hour: 6 },
    3: { session: ['sweetspot', 'tempo'], hour: 6 },
    5: { session: 'long', hour: 8 },
    6: { session: 'endurance', hour: 8 },
  },
  grand: { from: '2026-06-27', courses: ['lejog', 'danube', 'pacific-coast'] },
  drops: ['ventoux', 'golden-gate', 'alpe-dhuez'],
  todayDrop: 'stelvio',
  todayScene: 'mountains',
}

const SAM: Rider = {
  key: 'sam',
  seed: 11,
  ftp: [226, 243],
  weightKg: 76,
  lthr: 168,
  skip: 0.2,
  week: {
    1: { session: ['threshold', 'vo2', 'sweetspot'], hour: 18 },
    3: { session: ['sweetspot', 'tempo'], hour: 18 },
    5: { session: 'long', hour: 9 },
    6: { session: 'drop', hour: 9 },
  },
  grand: { from: '2026-09-05', courses: ['danube'] },
  drops: ['golden-gate', 'central-park', 'tower-bridge'],
}
/** The site's Home is Ray's own (his ask), with made-up friends round him. */
const SITE_RIDER = 'Ray Fitzgerald'

/** For the site's Home (CRANKHOG_CLIPS=1): a regular, out every day, so the week and the streak look like one. */
const SAM_DAILY: Rider = {
  ...SAM,
  skip: 0.3,
  steadyDays: 11,
  week: { ...SAM.week, 0: { session: 'endurance', hour: 7 }, 2: { session: 'endurance', hour: 7 }, 4: { session: 'tempo', hour: 18 } },
}

/** The riders who exist only in the database: their name, FTP and weight, and a seed for their rides. */
const OTHERS = [
  { key: 'kofi', name: 'Kofi Asante', ftp: 281, weightKg: 74, lthr: 170, seed: 23, status: 'Base miles till March' },
  { key: 'ines', name: 'Ines Duarte', ftp: 214, weightKg: 58, lthr: 176, seed: 31, status: null },
  { key: 'tom', name: 'Tom Okafor', ftp: 252, weightKg: 82, lthr: 165, seed: 47, status: 'New baby, slow legs' },
] as const

// --- The database, as the service role ---------------------------------------------

async function admin<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST')
  const res = await fetch(`${s.url}${path}`, {
    method,
    headers: {
      apikey: s.service,
      authorization: `Bearer ${s.service}`,
      'content-type': 'application/json',
      ...(init.prefer ? { prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`)
  return (text ? JSON.parse(text) : null) as T
}

const insert = <T = unknown>(table: string, rows: unknown) => admin<T[]>(`/rest/v1/${table}`, { body: rows, prefer: 'return=representation' })

async function createUser(email: string): Promise<string> {
  const u = await admin<{ id: string }>('/auth/v1/admin/users', { body: { email, email_confirm: true } })
  return u.id
}

async function userIdOf(email: string): Promise<string> {
  const page = await admin<{ users: { id: string; email: string }[] }>(`/auth/v1/admin/users?per_page=200`)
  return page.users.find((u) => u.email === email)!.id
}

/** The pairs as accepted friendships. */
async function befriend(pairs: [string, string][]): Promise<void> {
  const at = new Date(Date.now() - 120 * DAY).toISOString()
  await insert('friendships', pairs.map(([a, b]) => ({ requester: ids[a], addressee: ids[b], status: 'accepted', created_at: at, accepted_at: at })))
}

// --- An app profile with a history -----------------------------------------------------

/** Writes a seeded history into a fresh profile's database, then reloads so every store reads it. */
async function seedProfile(page: Page, seeded: Seeded, extra: { name: string; weightKg: number; sex: 'female' | 'male'; lthr: number; race?: { date: string; name: string }; photo?: string }): Promise<void> {
  const streams = [...seeded.streams].map(([rideId, st]) => ({ rideId, startedAt: seeded.rides.find((r) => r.id === rideId)!.startedAt, ...st }))
  await page.evaluate(
    ({ rides, streams, ftp, journeys, extra }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('freegaz')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const database = open.result
          const tx = database.transaction(['rides', 'rideStreams', 'ftpHistory', 'profile', 'kv', 'journeys', 'dayMarks'], 'readwrite')
          for (const r of rides) tx.objectStore('rides').put(r)
          for (const st of streams) {
            const n = st.power.length
            const f32 = (xs: number[]) => (xs.length === n ? Float32Array.from(xs) : new Float32Array(n).fill(Number.NaN))
            const ts = new Float64Array(n)
            for (let i = 0; i < n; i++) ts[i] = st.startedAt + (i + 1) * 1000
            const none = () => new Float32Array(n).fill(Number.NaN)
            tx.objectStore('rideStreams').put({
              rideId: st.rideId,
              length: n,
              ts,
              power: f32(st.power),
              cadence: f32(st.cadence),
              hr: f32(st.hr),
              speed: f32(st.speed),
              distance: f32(st.distance),
              altitude: none(),
              grade: none(),
              targetW: f32(st.targetW),
              lrBalance: none(),
              coreTemp: none(),
              skinTemp: none(),
              smo2: none(),
              lap: new Uint16Array(n),
              rr: new Float32Array(0),
              rrOffsets: new Uint32Array(n + 1),
            })
          }
          // whatever a fresh profile starts with gives way to the rider's own history
          tx.objectStore('ftpHistory').clear()
          for (const f of ftp) tx.objectStore('ftpHistory').add(f)
          tx.objectStore('profile').clear()
          tx.objectStore('profile').add({ from: ftp[0]!.date - 86_400_000, weightKg: extra.weightKg, lthr: extra.lthr, sex: extra.sex })
          tx.objectStore('kv').put({ key: 'rider.identity', value: { name: extra.name, photo: extra.photo ?? null } })
          for (const j of journeys) tx.objectStore('journeys').put(j)
          if (extra.race) tx.objectStore('dayMarks').put({ id: 'shots-race', date: extra.race.date, kind: 'event', name: extra.race.name, priority: 'A' })
          tx.oncomplete = () => {
            database.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { rides: seeded.rides, streams, ftp: seeded.ftp, journeys: seeded.journeys, extra },
  )
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
}

async function launchRider(): Promise<Launched> {
  const app = await launchApp({ units: null, env: { CRANKHOG_CLOUD_URL: s.url, CRANKHOG_CLOUD_KEY: s.key, CRANKHOG_SHOW: '1' } })
  await app.app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(size.w, size.h)
  }, { w: WIDTH, h: HEIGHT })
  await app.page.evaluate(() => window.speechSynthesis?.cancel())
  return app
}

/** Waits until the rider's profile card and rides are up, which the app does after its first sync. */
async function published(userId: string, rides: number): Promise<void> {
  await expect
    .poll(async () => (await admin<{ card: unknown }[]>(`/rest/v1/profiles?user_id=eq.${userId}&select=card`))[0]?.card ?? null, { timeout: 120_000, intervals: [1000] })
    .not.toBeNull()
  await expect
    .poll(async () => (await admin<unknown[]>(`/rest/v1/activities?user_id=eq.${userId}&select=id`)).length, { timeout: 60_000, intervals: [1000] })
    .toBeGreaterThanOrEqual(rides)
}

const recent = (seeded: Seeded) => seeded.rides.filter((r) => r.startedAt >= Date.now() - 35 * DAY).length

async function clearToasts(page: Page): Promise<void> {
  const dismiss = page.locator('button[aria-label="Dismiss"]')
  for (let left = await dismiss.count(); left > 0; left = await dismiss.count()) {
    await dismiss.first().click()
    await expect(dismiss).toHaveCount(left - 1)
  }
}

async function shot(page: Page, name: string, height = HEIGHT): Promise<void> {
  await clearToasts(page)
  await page.mouse.move(WIDTH - 10, height - 10)
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(OUT, `${name}.png`), clip: { x: 0, y: 0, width: WIDTH, height } })
  const seconds = CLIPS[name]
  if (CLIPPING && seconds) await clip(page, OUT, name, seconds, { width: WIDTH, height: HEIGHT })
}

/** The Community pictures that move, for crankhog.app's moving pictures (CRANKHOG_CLIPS=1, see clip.ts). */
const CLIPS: Record<string, number> = { 'community-profile': 8, 'watch-along': 12, 'community-wrapped': 8, 'community-wave': 8, 'crew-race': 10 }

/** Scrolls the page's own scroller (the window doesn't scroll) until the card the element is in sits at the top, under the device pill. */
async function scrollToTop(el: ReturnType<Page['locator']>): Promise<void> {
  await el.evaluate((node) => {
    let card: HTMLElement | null = node as HTMLElement
    while (card && getComputedStyle(card).borderTopWidth === '0px') card = card.parentElement
    const target = card ?? (node as HTMLElement)
    target.scrollIntoView({ block: 'start' })
    let box = target.parentElement
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
    ;(box ?? document.scrollingElement)?.scrollBy(0, -40)
  })
}

/** A sidebar link by its name, with or without a badge ("Community 2 new in Community"). */
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp(`^${name}( \\d+ new in ${name})?$`) }).click()

// --- The others' apps, played from here ----------------------------------------------------

const memoryStorage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

async function mailIds(email: string): Promise<string[]> {
  const list = (await (await fetch(`${s.mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages?: { ID: string }[] }
  return (list.messages ?? []).map((m) => m.ID)
}

/** A rider signed in from here with the app's own cloud client, as their app would be. */
async function apiFor(key: string): Promise<CloudApi> {
  const email = `${key}-${run}@crankhog.test`
  const a = new CloudApi({ url: s.url, key: s.key }, memoryStorage())
  const seen = await mailIds(email)
  await a.sendCode(email)
  await a.verifyCode(email, await codeFor(s.mail, email, seen))
  return a
}

/** Opens the crew everyone's in from the Community page's Crews tab. */
async function openCrew(page: Page): Promise<void> {
  await nav(page, 'Community')
  await page.getByRole('tab', { name: /Crews/ }).click()
  await page.getByTestId('crew').filter({ hasText: 'Lakeside Wheelers' }).click()
}

// --- The pictures ----------------------------------------------------------------------

test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true })
  s = stack()
})

test.afterAll(async () => {
  await you?.close()
})

test('Marta: a year of rides, signed in, her profile card up', async () => {
  test.setTimeout(300_000)
  const seeded = seedRider(MARTA)
  // today's ride over the Stelvio: Sir Loin beaten, and her coach's line about a best on the climb
  const today = seeded.rides.at(-1)!
  const x: RideExtras = today.extras ?? {}
  x.hog = { gapM: -140, lead: 'you', waited: false, seconds: today.movingS }
  const best20 = today.mmp.find((p) => p.durationS === 1200)!.watts
  x.shoutout = { coachId: 'angry-goose', coachName: 'Angry Goose', text: `Twenty minutes at ${best20} watts up the Stelvio. I still want my bread back.`, for: 'curve:1200' }
  today.extras = x

  const marta = await launchRider()
  try {
    const email = `marta-${run}@crankhog.test`
    // her coach, her next race on her profile, and the coach's shout-outs going with her rides
    // and what her rider wears, all of it opened by her year of riding
    await marta.page.evaluate(() =>
      window.crankhog.invoke('settings.patch', {
        coach: { personaId: 'angry-goose' },
        community: { shareRace: true, shoutouts: true },
        wardrobe: { outfit: { helmet: 'helmet.cap', jersey: 'jersey.hoops-green', pants: 'pants.bibs-black', bike: 'bike.steel-green' }, eyewear: 'eyewear.classic', hair: 'auburn' },
      }),
    )
    const race = new Date(Date.now() + 101 * DAY)
    const raceKey = `${race.getFullYear()}-${String(race.getMonth() + 1).padStart(2, '0')}-${String(race.getDate()).padStart(2, '0')}`
    await seedProfile(marta.page, seeded, { name: 'Marta Lindqvist', weightKg: MARTA.weightKg, sex: 'female', lthr: MARTA.lthr, race: { date: raceKey, name: 'Lakes Spring Classic' } })
    await signIn(marta.page, s.mail, email)
    ids.marta = await userIdOf(email)
    await published(ids.marta, recent(seeded))
  } finally {
    await marta.close()
  }
})

test('Kofi, Ines and Tom: friends who only exist in the database', async () => {
  for (const o of OTHERS) {
    ids[o.key] = await createUser(`${o.key}-${run}@crankhog.test`)
    await insert('profiles', { user_id: ids[o.key], display_name: o.name, ftp_w: o.ftp, weight_kg: o.weightKg, status: o.status })
    const seeded = seedRider({
      key: o.key,
      seed: o.seed,
      ftp: [o.ftp - 10, o.ftp],
      weightKg: o.weightKg,
      lthr: o.lthr,
      skip: 0.25,
      week: { 0: { session: 'endurance', hour: 7 }, 2: { session: ['threshold', 'vo2'], hour: 19 }, 4: { session: 'sweetspot', hour: 7 }, 5: { session: 'long', hour: 9 } },
    })
    // nothing from today, so Marta's Stelvio this morning tops the feed whatever time the pictures are taken
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const last5 = seeded.rides.filter((r) => r.startedAt >= Date.now() - 35 * DAY && r.startedAt < today.getTime())
    await insert('activities', last5.map((r) => activityRow(ids[o.key]!, r, seeded.streams.get(r.id)?.power)))
  }
})

test('you: a year of rides, signed in, and friends with all of them', async () => {
  test.setTimeout(300_000)
  const seeded = seedRider(CLIPPING ? SAM_DAILY : SAM)
  // nothing of yours from today either, so Marta's ride this morning tops the feed on any day (a Sunday has a ride of yours)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  for (const r of seeded.rides) if (r.startedAt >= today.getTime()) seeded.streams.delete(r.id)
  seeded.rides = seeded.rides.filter((r) => r.startedAt < today.getTime())
  you = await launchRider()
  const email = `sam-${run}@crankhog.test`
  await seedProfile(you.page, seeded, { name: CLIPPING ? SITE_RIDER : 'Sam Carter', weightKg: SAM.weightKg, sex: 'male', lthr: SAM.lthr, ...(CLIPPING ? { photo: avatarPhoto(null) } : {}) })
  await signIn(you.page, s.mail, email)
  ids.sam = await userIdOf(email)
  await published(ids.sam, recent(seeded))

  await befriend([
    ['sam', 'marta'],
    ['sam', 'kofi'],
    ['sam', 'ines'],
    ['sam', 'tom'],
    ['marta', 'kofi'],
    ['marta', 'ines'],
    ['kofi', 'ines'],
  ])

  // the week's duel: you against Marta, on distance, Monday to Monday
  const monday = new Date()
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  await insert('duels', {
    challenger: ids.sam,
    opponent: ids.marta,
    metric: 'distance',
    starts_at: monday.toISOString(),
    ends_at: new Date(monday.getTime() + 7 * DAY).toISOString(),
    status: 'accepted',
    answered_at: new Date(monday.getTime() + 3_600_000).toISOString(),
  })

  // the crew, riding the Pacific Coast together for a fortnight or so; Tom's been asked
  const [crew] = await insert<{ id: string }>('crews', { owner: ids.sam, name: 'Lakeside Wheelers', journey_course: 'pacific-coast', journey_started_at: new Date(Date.now() - 16 * DAY).toISOString() })
  const joined = new Date(Date.now() - 30 * DAY).toISOString()
  await insert('crew_members', [
    ...['sam', 'marta', 'kofi', 'ines'].map((k) => ({ crew_id: crew!.id, user_id: ids[k], invited_by: k === 'sam' ? null : ids.sam, status: 'member', joined_at: joined })),
    { crew_id: crew!.id, user_id: ids.tom, invited_by: ids.sam, status: 'invited', joined_at: null },
  ])

  // Marta's ride this morning: kudos, reactions and two comments from her friends
  const [stelvio] = await admin<{ id: string }[]>(`/rest/v1/activities?user_id=eq.${ids.marta}&order=started_at.desc&limit=1&select=id`)
  const recently = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
  await insert('kudos', ['kofi', 'ines', 'sam'].map((k, i) => ({ activity_id: stelvio!.id, user_id: ids[k], created_at: recently(90 - i * 20) })))
  await insert('reactions', [
    { activity_id: stelvio!.id, user_id: ids.kofi, kind: 'fire' },
    { activity_id: stelvio!.id, user_id: ids.ines, kind: 'hog' },
    { activity_id: stelvio!.id, user_id: ids.tom, kind: 'hog' },
    { activity_id: stelvio!.id, user_id: ids.sam, kind: 'chapeau' },
  ])
  await insert('comments', [
    { activity_id: stelvio!.id, user_id: ids.kofi, body: 'The Stelvio before work. Who does that.', created_at: recently(75) },
    { activity_id: stelvio!.id, user_id: ids.ines, body: 'Save something for Saturday.', created_at: recently(40) },
  ])
  // and the rest of the feed gets a little love too
  const others = await admin<{ id: string; user_id: string }[]>(`/rest/v1/activities?user_id=in.(${ids.kofi},${ids.ines},${ids.sam})&order=started_at.desc&limit=8&select=id,user_id`)
  const fans = ['marta', 'kofi', 'ines']
  await insert(
    'kudos',
    others.flatMap((a) => fans.filter((k) => ids[k] !== a.user_id).slice(0, 2).map((k) => ({ activity_id: a.id, user_id: ids[k] }))),
  )
})

test('the feed, with reactions and a Pixel Road still', async () => {
  const page = you!.page
  // a fresh launch reads friends, crews and duels before anything is drawn
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await nav(page, 'Community')
  const card = page.getByTestId('feed-card').first()
  await expect(card.getByTestId('feed-rider')).toHaveText('Marta Lindqvist', { timeout: 30_000 })
  await expect(card.getByTestId('shoutout')).toBeVisible()
  await expect(card.locator('canvas')).toBeVisible()
  await shot(page, 'community-feed')
})

test('a friend’s profile: avatar, totals, trophy case and power curve', async () => {
  const page = you!.page
  await page.getByTestId('feed-card').first().getByTestId('feed-rider').click()
  await expect(page.getByTestId('profile-header')).toContainText('Marta Lindqvist')
  await expect(page.getByTestId('profile-header')).toContainText('Lakes Spring Classic')
  await shot(page, 'community-profile')
  // further down (her totals and form are up top, beside her avatar): a year of training, her levels, and her power curve beside yours. All of
  // it is taller than the window, which can't be taller than the screen, so the page gets a taller viewport
  // (through CDP: Playwright's setViewportSize would also drop the screen's scale the other pictures have)
  const scale = await page.evaluate(() => window.devicePixelRatio)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: STATS_HEIGHT, deviceScaleFactor: scale, mobile: false })
  await scrollToTop(page.getByText('A year of training', { exact: true }))
  await shot(page, 'community-profile-stats', STATS_HEIGHT)
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  await cdp.detach()
})

test('a friend out riding now, and a wave from her', async () => {
  test.setTimeout(180_000)
  const page = you!.page
  // Marta's out riding: the stamp her app renews every five minutes while she pedals
  await admin(`/rest/v1/profiles?user_id=eq.${ids.marta}`, { method: 'PATCH', body: { riding_at: new Date().toISOString() } })
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await nav(page, 'Community')
  await page.getByTestId('feed-card').first().getByTestId('feed-rider').click()
  const header = page.getByTestId('profile-header')
  await expect(header).toContainText('Riding now', { timeout: 30_000 })
  await expect(header.getByTestId('wave-open')).toBeVisible()
  // and she waves first: the app asks every minute while it's on screen and nobody here is riding
  await insert('waves', { from_user: ids.marta, to_user: ids.sam })
  await expect(page.getByTestId('toast-wave')).toBeVisible({ timeout: 90_000 })
  // the wave stays up for its note: no clearing the toasts for this one
  await page.mouse.move(WIDTH - 10, HEIGHT - 10)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: join(OUT, 'community-wave.png'), clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } })
  if (CLIPPING) await clip(page, OUT, 'community-wave', CLIPS['community-wave']!, { width: WIDTH, height: HEIGHT }, null, true)
  await clearToasts(page)
  await admin(`/rest/v1/profiles?user_id=eq.${ids.marta}`, { method: 'PATCH', body: { riding_at: null } })
})

test('a crew, on a journey together', async () => {
  const page = you!.page
  await openCrew(page)
  // the Board tab: the journey and the week's board, on their own, so the crew's tabs (the Mac's Book among them)
  // stay out of the picture
  await page.getByRole('tab', { name: /^Board/ }).click()
  await expect(page.getByTestId('crew-member')).toHaveCount(4, { timeout: 20_000 })
  await expect(page.getByText(/of [\d,.]+ (km|mi) \(\d+ %\)/)).toBeVisible({ timeout: 20_000 })
  await clearToasts(page)
  await page.mouse.move(WIDTH - 10, HEIGHT - 10)
  await page.waitForTimeout(800)
  await page.getByRole('tabpanel', { name: /^Board/ }).screenshot({ path: join(OUT, 'community-crew.png') })
})

test('the Inbox: what waits on you, and what friends did', async () => {
  const page = you!.page
  const recently = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
  // waiting: a request from someone new, a duel from Kofi, a workout from Ines and an ask into Kofi's crew
  ids.priya = await createUser(`priya-${run}@crankhog.test`)
  await insert('profiles', { user_id: ids.priya, display_name: 'Priya Nair', ftp_w: 238, weight_kg: 59 })
  await insert('friendships', { requester: ids.priya, addressee: ids.sam, status: 'pending', created_at: recently(50) })
  const monday = new Date()
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() + (((8 - monday.getDay()) % 7) || 7))
  await insert('duels', { challenger: ids.kofi, opponent: ids.sam, metric: 'climb', starts_at: monday.toISOString(), ends_at: new Date(monday.getTime() + 7 * DAY).toISOString(), status: 'pending', created_at: recently(140) })
  const zwo = '<workout_file><author>Ines Duarte</author><name>Over-unders 4x8</name><description>Two minutes over, two under. Four times.</description><sportType>bike</sportType><tags/><workout><Warmup Duration="600" PowerLow="0.5" PowerHigh="0.75"/><IntervalsT Repeat="8" OnDuration="120" OffDuration="120" OnPower="1.05" OffPower="0.9"/><SteadyState Duration="300" Power="0.5"/><IntervalsT Repeat="8" OnDuration="120" OffDuration="120" OnPower="1.05" OffPower="0.9"/><Cooldown Duration="600" PowerLow="0.7" PowerHigh="0.45"/></workout></workout_file>'
  await insert('gifts', { from_user: ids.ines, to_user: ids.sam, workout: { v: 1, format: 'zwo', zwo, minutes: 89 }, name: 'Over-unders 4x8', note: 'For Tuesday. You can thank me after.', created_at: recently(200) })
  const [hills] = await insert<{ id: string }>('crews', { owner: ids.kofi, name: 'Hill Repeat Club' })
  await insert('crew_members', [
    { crew_id: hills!.id, user_id: ids.kofi, invited_by: null, status: 'member', joined_at: recently(60 * 24 * 20) },
    { crew_id: hills!.id, user_id: ids.sam, invited_by: ids.kofi, status: 'invited', joined_at: null },
  ])
  // and what friends did: a comment, a reaction and kudos on your latest ride (Marta waved already)
  const [latest] = await admin<{ id: string }[]>(`/rest/v1/activities?user_id=eq.${ids.sam}&order=started_at.desc&limit=1&select=id`)
  await insert('comments', { activity_id: latest!.id, user_id: ids.marta, body: 'Those intervals look rude. Nice.', created_at: recently(30) })
  await insert('reactions', { activity_id: latest!.id, user_id: ids.ines, kind: 'fire' })
  await insert('kudos', { activity_id: latest!.id, user_id: ids.tom, created_at: recently(95) })

  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await nav(page, 'Community')
  await page.getByRole('tab', { name: /Inbox/ }).click()
  await expect(page.getByTestId('friend-request')).toContainText('Priya Nair', { timeout: 30_000 })
  await expect(page.getByTestId('duel-invite')).toBeVisible()
  await expect(page.getByTestId('gift')).toBeVisible()
  await expect(page.getByTestId('inbox-line').first()).toBeVisible({ timeout: 30_000 })
  await shot(page, 'community-inbox')
})

/** Each rider's hours, the last twelve weeks, oldest first: Sam, Marta, Kofi, Ines. */
const RACE_HOURS = [
  [5, 6, 5.5, 4, 6, 5, 6.5, 3.5, 7, 5, 6, 2],
  [7, 7.5, 8, 7.5, 8, 9, 8.5, 6, 10.5, 9, 9.5, 3],
  [8, 8.5, 9, 9.5, 10, 7, 10.5, 11, 9.5, 10, 11, 4],
  [4.5, 5, 5.5, 6, 6.5, 4, 7, 7.5, 7, 8, 8.5, 2.5],
]

test('the crew’s race: the poster, the course and everyone in it', async () => {
  test.setTimeout(240_000)
  const page = you!.page
  const [crew] = await admin<{ id: string }[]>(`/rest/v1/crews?owner=eq.${ids.sam}&name=eq.Lakeside%20Wheelers&select=id`)
  const riders = [
    { key: 'sam', ftp: SAM.ftp[1], kg: SAM.weightKg },
    { key: 'marta', ftp: MARTA.ftp[1], kg: MARTA.weightKg },
    { key: 'kofi', ftp: OTHERS[0].ftp, kg: OTHERS[0].weightKg },
    { key: 'ines', ftp: OTHERS[1].ftp, kg: OTHERS[1].weightKg },
  ]
  const api = await Promise.all(riders.map((r) => apiFor(r.key)))
  // a made-up 70.3 by a lake: a rolling 90 km loop, a 21 km run and a 1.9 km swim (a real race's GPX goes here)
  const origin = { lat: 46.36, lon: -94.2 }
  const bikePoints = syntheticPoints({
    origin,
    shape: 'loop',
    spacingM: 20,
    segments: Array.from({ length: 9 }, () => [
      { kind: 'rolling' as const, lengthM: 7_000, amplitudeM: 12, wavelengthM: 1_800 },
      { kind: 'climb' as const, lengthM: 1_500, gradePct: 3 },
      { kind: 'climb' as const, lengthM: 1_500, gradePct: -3 },
    ]).flat(),
  })
  const runPoints = syntheticPoints({ origin, shape: 'loop', spacingM: 20, segments: [{ kind: 'rolling', lengthM: 21_100, amplitudeM: 6, wavelengthM: 2_500 }] })
  const swimPoints = syntheticPoints({ origin: { lat: 46.355, lon: -94.215 }, shape: 'loop', spacingM: 10, segments: [{ kind: 'flat', lengthM: 1_931 }] })
  const bike = shareCourse('Lakeside bike course', bikePoints)
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const raceOn = addDays(today, 83)
  const race = await api[0]!.community.race.setRace(crew!.id, {
    name: 'Lakeside 70.3',
    raceOn,
    // 7 am where the race is, as the setup works it out, whatever the clock the pictures are taken on
    startsAt: zonedStart(raceOn, '07:00', 'America/Chicago'),
    kind: 'tri-70.3',
    bunch: false,
    bikeCourse: bike,
    runCourse: shareCourse('Lakeside run course', runPoints),
    swimCourse: shareCourse('Lakeside swim course', swimPoints),
    info: {
      location: 'Lakeside, Minnesota',
      timeZone: 'America/Chicago',
      startTime: '07:00',
      swim: { distanceM: 1931, venue: 'Lake', wetsuit: 'Legal below 76.1 °F' },
      bike: { distanceM: 90_123, terrain: 'Rolling', aidStationsKm: [24, 45, 68], cutoff: '5 h 30 min after your start' },
      run: { distanceM: 21_082, terrain: 'Rolling', cutoff: '8 h 30 min after your start' },
      weather: { highC: 26.1, lowC: 14.4, waterC: 20.6, wind: 'Often a west wind on the open roads' },
      notes: ['Two transitions: bags go to T1 the day before', 'The swim starts in waves from the beach', 'No drafting: 12 m between bikes'],
      schedule: [
        { on: addDays(raceOn, -2), text: 'Packet pickup, 9 am to 5 pm, Lakeside Pavilion' },
        { on: addDays(raceOn, -2), text: 'Athlete briefing, 2 pm, by the expo' },
        { on: addDays(raceOn, -1), text: 'Bike check-in, 10 am to 4 pm, required' },
        { on: raceOn, text: 'Transition opens 5:15 am, closes 6:45 am' },
        { on: raceOn, text: 'Rolling start from 7:00 am' },
      ],
    },
  })
  // everyone joins and puts a line up, twelve weeks of it, each Monday's move following the week before's hours
  const route = courseRoute(bike, 'shots')
  const coaches = ['Drill sergeant', 'Angry Goose', 'Data nerd', 'Zen master']
  const words = ['Long rides held up all month.', 'Climbing like the goose is chasing her.', 'Steady, big weeks. Dangerous.', 'Back after a quiet November.']
  for (const [i, r] of riders.entries()) {
    const p = predictSplit(route.profile, { ftpW: r.ftp, weightKg: r.kg, bikeKg: 8.5, cda: 0.3 }, { kind: 'tri-70.3', bunch: false, tempC: 26 })!
    const sigma = predictionSpread(p.seconds, { weeksOut: 12, ftpAgeWeeks: 3, kind: 'tri-70.3', bunch: false })
    const hours = RACE_HOURS[i]!
    const moves = hours.map((_, k) => (k === 0 ? 0 : Math.round(-(hours[k - 1]! - 6.5) * 14 + ((k * 37 + i * 11) % 9) - 4)))
    const offsets = moves.map((_, k) => moves.slice(k + 1).reduce((a, m) => a - m, 0))
    let card: RaceCard | null = null
    for (const [k, off] of offsets.entries()) {
      const w = -7 * (offsets.length - 1 - k)
      card = nextRaceCard(card, { seconds: p.seconds + off, sigmaS: sigma }, (['on-track', 'building', 'building', 'behind'] as const)[i]!, { shiftPct: 0, spread: 1, note: words[i]!, coachName: coaches[i]!, coachId: null, at: Date.now() }, { today: addDays(today, w), now: Date.now() + w * DAY, basis: 'shots' })
    }
    await api[i]!.community.race.join(race, true, false)
    await api[i]!.community.race.saveCard(race, card!, true)
  }
  const [sam, marta, kofi, ines] = api as [CloudApi, CloudApi, CloudApi, CloudApi]
  await kofi.community.race.post(crew!.id, { id: crypto.randomUUID(), body: 'Swim recce Saturday, 7 am at the beach. Wetsuits on.', sticker: null, picture: false, mentions: [] })
  await marta.community.race.post(crew!.id, { id: crypto.randomUUID(), body: null, sticker: 'broom-wagon', picture: false, mentions: [] })
  await ines.community.race.post(crew!.id, { id: crypto.randomUUID(), body: '@Sam your line moved again. Do you sleep on the trainer?', sticker: null, picture: false, mentions: [ids.sam!] })
  await sam.community.race.addListItem(race, 'week', addDays(raceOn, -1), 'Crew dinner, 7 pm at the Lakeside Grill')

  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await openCrew(page)
  const poster = page.getByTestId('race-poster')
  await expect(poster).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('race-who-is-in')).toContainText('4', { timeout: 30_000 })
  // the poster on its own: the race's actions under it (the Mac's book among them) and the crew's tabs above stay out
  await poster.scrollIntoViewIfNeeded()
  await clearToasts(page)
  await page.mouse.move(WIDTH - 10, HEIGHT - 10)
  await page.waitForTimeout(2500)
  await poster.screenshot({ path: join(OUT, 'crew-race.png') })
  const posterBox = await poster.boundingBox()
  if (CLIPPING && posterBox) await clip(page, OUT, 'crew-race', CLIPS['crew-race']!, { width: WIDTH, height: HEIGHT }, posterBox)
})

test('watching Marta ride, live, with friends on the clouds', async () => {
  test.setTimeout(240_000)
  const page = you!.page
  // Marta's app, played from here: her room, opened as her ride starts, and her ride sent into it every two seconds
  const marta = await apiFor('marta')
  const heard: WatchHeard[] = []
  const host = new WatchSessions(() => marta.watch, (h) => heard.push(h))
  await host.run({ op: 'room', open: true, fresh: true })
  await admin(`/rest/v1/profiles?user_id=eq.${ids.marta}`, { method: 'PATCH', body: { riding_at: new Date().toISOString() } })
  const FTP = MARTA.ftp[1]
  // Threshold 3×12: warm-up, three twelves at threshold with four minutes between, cool-down
  const plan: [number, number][] = [[600, 0.6], [720, 0.98], [240, 0.55], [720, 0.98], [240, 0.55], [720, 0.98], [480, 0.5]]
  // 45 minutes in, the third twelve: on this seed's road, the mountains from 28,150 m to 31,800 m
  const startedAt = Date.now() - 2_750_000
  const watchers: string[] = []
  const hello = (): WatchHello => ({ v: 1, seed: 0x2f6a91c3, name: 'Threshold 3×12', startedAt, cheers: true, share: { power: true, heartRate: true, workout: true, place: false, ftp: true }, plan, course: null, ftpW: FTP, watchers: [...watchers] })
  let m = 28_600
  const tick = (): WatchTick => {
    const s = (Date.now() - startedAt) / 1000
    let at = 0
    const i = plan.findIndex(([d]) => (at += d) > s)
    const [, f] = plan[i]!
    const w = Math.round(FTP * f)
    return { m, v: 10.4, s, e: s + 20, state: 'riding', p: w + Math.round(Math.sin(s) * 6), c: 93, h: 166, g: 0.8, step: { i, n: plan.length, label: f > 0.9 ? 'Threshold' : 'Easy', left: at - s, w }, prog: s / plan.reduce((a, [d]) => a + d, 0), rest: plan.reduce((a, [d]) => a + d, 0) - s, pos: null }
  }
  const timer = setInterval(() => {
    m += (TICK_MS / 1000) * 10.4
    void host.run({ op: 'signal', signal: { kind: 'tick', tick: tick() } }).catch(() => undefined)
  }, TICK_MS)
  // as her app does, a hello for each watcher as they come
  let read = 0
  const greeter = setInterval(() => {
    for (; read < heard.length; read++) {
      const h = heard[read]!
      if (!('signal' in h) || h.signal.kind !== 'here' || !h.signal.on) continue
      const fresh = !watchers.includes(h.signal.from)
      if (fresh) watchers.push(h.signal.from)
      if (fresh || h.signal.first) void host.run({ op: 'signal', signal: { kind: 'hello', hello: hello() } }).catch(() => undefined)
    }
  }, 200)
  const fans: WatchSessions[] = []
  try {
    // Kofi and Ines are watching already
    for (const key of ['kofi', 'ines']) {
      const a = await apiFor(key)
      const w = new WatchSessions(() => a.watch, () => undefined)
      await w.run({ op: 'join', rider: ids.marta! })
      await w.run({ op: 'here', on: true })
      fans.push(w)
    }
    // and you open her profile and press Watch
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await nav(page, 'Community')
    await page.getByTestId('feed-card').filter({ hasText: 'Marta Lindqvist' }).first().getByTestId('feed-rider').click()
    await page.getByTestId('profile-header').getByTestId('watch-open').click({ timeout: 60_000 })
    await expect(page.getByTestId('watch-page')).toBeVisible()
    await expect(page.getByTestId('watched-road')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('watch-cloud')).toHaveCount(3, { timeout: 60_000 })
    await page.waitForTimeout(4_000)
    await fans[0]!.run({ op: 'cheer', body: 'Hold it, Marta. Two minutes.', emote: null })
    await page.waitForTimeout(1_500)
    await fans[1]!.run({ op: 'cheer', body: null, emote: 'fire' })
    await expect(page.getByTestId('watch-bubble').first()).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(600)
    await shot(page, 'watch-along')
  } finally {
    clearInterval(timer)
    clearInterval(greeter)
    for (const w of fans) await w.closeAll()
    await host.closeAll()
    await admin(`/rest/v1/profiles?user_id=eq.${ids.marta}`, { method: 'PATCH', body: { riding_at: null } })
  }
})

test('CrankHog Wrapped', async () => {
  const page = you!.page
  const d = new Date()
  test.skip(!(d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 14)), 'Wrapped is on Home from December 1 to January 14')
  await nav(page, 'Home')
  await page.getByTestId('wrapped-home-open').click()
  await expect(page).toHaveURL(/community\/wrapped/)
  await shot(page, 'community-wrapped')
})

test('Home, a regular’s week with friends on the track, for crankhog.app', async () => {
  test.skip(!CLIPPING, 'only for the site’s moving pictures (CRANKHOG_CLIPS=1)')
  const page = you!.page
  // the week's Hogbucks: everyone earned some, so the track's tags carry them (written as the earn pass would)
  const monday = new Date()
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const week: Record<string, number> = { sam: 958, marta: 1204, kofi: 640, ines: 812, tom: 377 }
  const since = Math.max(monday.getTime(), Date.now() - 6 * DAY)
  for (const [k, amount] of Object.entries(week)) {
    const user = ids[k]!
    await admin('/rest/v1/hogbucks_wallets', { body: { user_id: user, started_at: new Date(Date.now() - 200 * DAY).toISOString() }, prefer: 'resolution=ignore-duplicates' }).catch(() => undefined)
    const dated = new Date(since + 3_600_000).toISOString()
    await admin('/rest/v1/hogbucks_ledger', { body: { user_id: user, kind: 'earn', amount, earned: true, dated, ref: `site-week-${run}-${k}` } })
    // the meter on their card, which friends need to see it
    const [p] = await admin<{ card: Record<string, unknown> | null }[]>(`/rest/v1/profiles?user_id=eq.${user}&select=card`)
    await admin(`/rest/v1/profiles?user_id=eq.${user}`, { method: 'PATCH', body: { card: { ...(p?.card ?? {}), meter: true } } })
  }
  // faces for the friends who only exist in the database, as their apps would put them up, so none is a pair of initials
  const looks: Record<string, Record<string, unknown>> = {
    kofi: { v: 1, outfit: { helmet: 'helmet.aero', jersey: 'jersey.hoops', eyewear: 'eyewear.classic' }, sex: 'male', skin: 'olive', hair: 'dark-brown' },
    ines: { v: 1, outfit: { helmet: 'helmet.climber', jersey: 'jersey.dots' }, sex: 'male', skin: 'peach', hair: 'brown' },
    tom: { v: 1, outfit: { helmet: 'helmet.road-white', jersey: 'jersey.band', eyewear: 'eyewear.classic' }, sex: 'male', skin: 'fair', hair: 'blonde' },
  }
  // and their head and shoulders as their photo, for the round faces in Riding now
  for (const [k, avatar] of Object.entries(looks)) await admin(`/rest/v1/profiles?user_id=eq.${ids[k]}`, { method: 'PATCH', body: { avatar, photo: avatarPhoto(avatar) } })
  // two of them out on the bike now, under the countdown with the green dot, each letting friends watch (Watch beside them)
  // named for Ray's friends on the site (his ask), first names only; their looks stay made up
  const riding: Record<string, string> = { ines: 'Jackson', kofi: 'Will' }
  for (const [k, name] of Object.entries(riding)) {
    await admin(`/rest/v1/profiles?user_id=eq.${ids[k]}`, { method: 'PATCH', body: { display_name: name, riding_at: new Date().toISOString(), watch_open: true, watch_key: `site-${run}-${k}` } })
  }
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await nav(page, 'Home')
  await expect(page.getByTestId('hero-riding-now')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('hero-riding-now').getByTestId('watch-open')).toHaveCount(2, { timeout: 90_000 })
  await page.waitForTimeout(6_000)
  await clearToasts(page)
  await page.mouse.move(WIDTH - 10, HEIGHT - 10)
  await page.addStyleTag({ content: 'nav[aria-label="Play"]{display:none!important}' })
  await page.screenshot({ path: join(OUT, 'home-friends.png') })
  await clip(page, OUT, 'home-friends', 14, { width: WIDTH, height: HEIGHT })
})

test('Home’s daily report from Garmin, made-up numbers, for crankhog.app', async () => {
  test.skip(!CLIPPING, 'only for the site’s moving pictures (CRANKHOG_CLIPS=1)')
  const page = you!.page
  // connected to Garmin Connect with the Health permission, and three weeks of made-up nights
  await admin('/rest/v1/garmin_links', { body: { user_id: ids.sam, garmin_user_id: `site-${run}`, permissions: ['ACTIVITY_EXPORT', 'HEALTH_EXPORT'] } })
  const days: { user_id: string; day: string; data: Record<string, number> }[] = []
  for (let back = 20; back >= 0; back--) {
    const d = new Date(Date.now() - back * DAY)
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const wobble = (n: number) => Math.round(n * Math.sin(back * 1.7))
    // last night: HRV down on the week, everything else about usual
    const data =
      back === 0
        ? { sleepS: 7 * 3600 + 12 * 60, sleepScore: 78, hrv: 49, restingHr: 49, bbWake: 64, bbSleep: 52 }
        : { sleepS: 7.5 * 3600 + wobble(1200), sleepScore: 82 + wobble(5), hrv: 61 + wobble(3), restingHr: 48 + wobble(1), bbWake: 75 + wobble(8), bbSleep: 60 + wobble(6) }
    days.push({ user_id: ids.sam!, day, data })
  }
  await admin('/rest/v1/garmin_health', { body: days })
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await nav(page, 'Home')
  const card = page.getByTestId('readiness-card')
  await expect(card).toBeVisible({ timeout: 90_000 })
  await page.waitForTimeout(2_000)
  await clearToasts(page)
  await page.mouse.move(WIDTH - 10, HEIGHT - 10)
  // drawn twice as large, so the card wraps as it would in a narrower window and stays sharp on the site
  await page.evaluate(() => (document.documentElement.style.zoom = '2'))
  await page.waitForTimeout(1_000)
  await card.scrollIntoViewIfNeeded()
  await card.screenshot({ path: join(OUT, 'garmin-report-card.png') })
  await page.screenshot({ path: join(OUT, 'garmin-report-home.png') })
  await page.evaluate(() => (document.documentElement.style.zoom = ''))
})
