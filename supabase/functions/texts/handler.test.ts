import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { codeHash, handle, MORNING_TEXT, morningNote, rideWords, sameText, type Db, type Deps } from './handler'

const SECRET = 'a-very-long-texts-secret-0123456789'
const twilio = { accountSid: 'AC123', authToken: 'tok', from: '+18005550100' }
const RIDER = '11111111-2222-4333-8444-555555555555'

function fakeDb(answers: Record<string, unknown> = {}, users: Record<string, string> = { 'jwt-ray': 'user-ray' }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers[fn]
      return (typeof a === 'function' ? (a as (x: Record<string, unknown>) => unknown)(args) : (a ?? null)) as T
    },
    async user(jwt: string) {
      return users[jwt] ?? null
    },
  }
  return { db, calls }
}

function fakeTwilio(reply: (form: URLSearchParams) => Response = () => new Response('{}', { status: 201 })) {
  const sent: { url: string; form: URLSearchParams; auth: string }[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const form = new URLSearchParams(String(init.body))
    sent.push({ url, form, auth: String((init.headers as Record<string, string>).authorization) })
    return reply(form)
  }) as unknown as typeof fetch
  return { sent, fetchImpl }
}

const post = (body: unknown, jwt: string | null = 'jwt-ray', path = '/texts') =>
  new Request(`https://fn.test${path}`, { method: 'POST', body: JSON.stringify(body), headers: jwt ? { authorization: `Bearer ${jwt}` } : {} })

const deps = (db: Db | null, fetchImpl: typeof fetch, more: Partial<Deps> = {}): Deps => ({ db, twilio, secret: SECRET, fetch: fetchImpl, code: () => '042137', ...more })

describe('the texts function', () => {
  it('says whether texts are set up, with no sign-in', async () => {
    const { db } = fakeDb()
    const { fetchImpl } = fakeTwilio()
    expect(await (await handle(post({ op: 'status' }, null), deps(db, fetchImpl))).json()).toEqual({ available: true, push: { web: null, apns: false } })
    expect(await (await handle(post({ op: 'status' }, null), deps(db, fetchImpl, { twilio: null }))).json()).toEqual({ available: false, push: { web: null, apns: false } })
  })

  it('texts a code, keeping only its hash', async () => {
    const { db, calls } = fakeDb({ ride_texts_code_begin: null })
    const { sent, fetchImpl } = fakeTwilio()
    const res = await handle(post({ op: 'code', phone: '+15552345678' }), deps(db, fetchImpl))
    expect(res.status).toBe(200)
    expect(calls[0]).toEqual({ fn: 'ride_texts_code_begin', args: { p_user: 'user-ray', p_phone: '+15552345678', p_hash: await codeHash('user-ray', '042137') } })
    expect(JSON.stringify(calls)).not.toContain('042137')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json')
    expect(sent[0]!.form.get('To')).toBe('+15552345678')
    expect(sent[0]!.form.get('From')).toBe('+18005550100')
    expect(sent[0]!.form.get('Body')).toContain('042137')
    expect(sent[0]!.auth).toBe(`Basic ${btoa('AC123:tok')}`)
  })

  it('sends from a Messaging Service when given one', async () => {
    const { db } = fakeDb()
    const { sent, fetchImpl } = fakeTwilio()
    await handle(post({ op: 'code', phone: '+15552345678' }), deps(db, fetchImpl, { twilio: { ...twilio, from: 'MG999' } }))
    expect(sent[0]!.form.get('MessagingServiceSid')).toBe('MG999')
    expect(sent[0]!.form.has('From')).toBe(false)
  })

  it('needs a session and a US or Canadian number written in full', async () => {
    const { db } = fakeDb()
    const { sent, fetchImpl } = fakeTwilio()
    expect((await handle(post({ op: 'code', phone: '+15552345678' }, 'jwt-nobody'), deps(db, fetchImpl))).status).toBe(401)
    expect((await handle(post({ op: 'code', phone: '5551234567' }), deps(db, fetchImpl))).status).toBe(400)
    // US and Canadian numbers only: nothing abroad to pump
    expect((await handle(post({ op: 'code', phone: '+447700900123' }), deps(db, fetchImpl))).status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('passes on the database’s limits and sends nothing', async () => {
    const { db } = fakeDb({ ride_texts_code_begin: 'That’s five codes today. Try again tomorrow.' })
    const { sent, fetchImpl } = fakeTwilio()
    const res = await handle(post({ op: 'code', phone: '+15552345678' }), deps(db, fetchImpl))
    expect(res.status).toBe(429)
    expect((await res.json()).message).toMatch(/five codes/)
    expect(sent).toHaveLength(0)
  })

  it('lets the next code go when Twilio refuses one', async () => {
    const { db, calls } = fakeDb()
    const { fetchImpl } = fakeTwilio(() => new Response(JSON.stringify({ code: 21614 }), { status: 400 }))
    const res = await handle(post({ op: 'code', phone: '+15552345678' }), deps(db, fetchImpl))
    expect(res.status).toBe(400)
    expect(calls.map((c) => c.fn)).toEqual(['ride_texts_code_begin', 'ride_texts_code_failed'])
  })

  it('checks a code by its hash', async () => {
    const { db, calls } = fakeDb({ ride_texts_code_check: 'ok' })
    const { fetchImpl } = fakeTwilio()
    const res = await handle(post({ op: 'verify', code: ' 042137 ', zone: 'America/Denver' }), deps(db, fetchImpl))
    expect(res.status).toBe(200)
    expect(calls[0]!.args).toEqual({ p_user: 'user-ray', p_hash: await codeHash('user-ray', '042137'), p_zone: 'America/Denver' })
    const { db: wrong } = fakeDb({ ride_texts_code_check: 'That isn’t the code. Check the text and try again.' })
    expect((await handle(post({ op: 'verify', code: '000000' }), deps(wrong, fetchImpl))).status).toBe(400)
  })

  it('texts each friend due when a rider starts, only on the secret path', async () => {
    const due = [
      { to_user: 'a', phone: '+15550000001', rider_name: 'Jo Bloggs' },
      { to_user: 'b', phone: '+15550000002', rider_name: 'Jo Bloggs' },
    ]
    const { db, calls } = fakeDb({ ride_texts_due: due })
    const { sent, fetchImpl } = fakeTwilio((f) => (f.get('To') === '+15550000002' ? new Response(JSON.stringify({ code: 21610 }), { status: 400 }) : new Response('{}', { status: 201 })))
    expect((await handle(post({ rider: RIDER }, null, '/texts/ride/wrong'), deps(db, fetchImpl))).status).toBe(404)
    expect(calls).toHaveLength(0)
    const res = await handle(post({ rider: RIDER }, null, `/texts/ride/${SECRET}`), deps(db, fetchImpl))
    expect(res.status).toBe(202)
    expect(sent.map((s) => s.form.get('To'))).toEqual(['+15550000001', '+15550000002'])
    expect(sent[0]!.form.get('Body')).toBe('CrankHog: Jo just started riding. Open CrankHog to ride along or watch. Reply STOP to stop these texts.')
    // the one who replied STOP is switched off here too
    expect(calls.map((c) => c.fn)).toEqual(['ride_texts_due', 'ride_texts_stopped'])
    expect(calls[1]!.args).toEqual({ p_phone: '+15550000002' })
  })

  it('names nobody it shouldn’t', () => {
    expect(rideWords('Rider')).toMatch(/^CrankHog: A friend just/)
    expect(rideWords('  ')).toMatch(/^CrankHog: A friend just/)
    expect(rideWords(`${String.fromCharCode(115, 104, 112, 120).replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))} face`)).toMatch(/^CrankHog: A friend just/)
    expect(rideWords('Sam')).toMatch(/^CrankHog: Sam just/)
  })

  it('compares the secret whole', () => {
    expect(sameText(SECRET, SECRET)).toBe(true)
    expect(sameText(SECRET, `${SECRET}x`)).toBe(false)
    expect(sameText('', SECRET)).toBe(false)
  })

  it('keeps its word filter the same as the app’s', () => {
    const here = readFileSync(new URL('./filter.ts', import.meta.url), 'utf8')
    const app = readFileSync(new URL('../../../src/core/community/filter.ts', import.meta.url), 'utf8')
    expect(here).toBe(app)
  })

  describe('the morning check-in', () => {
    const ask = (d: Deps, key = SECRET) => handle(post({ rider: RIDER }, null, `/texts/morning/${key}`), d)

    it('texts the rider’s own number, only on the secret path, saying nothing about their health', async () => {
      const { db, calls } = fakeDb({ whoop_morning_due: [{ recovery: 28, notify: false, phone: '+15550000001' }] })
      const { sent, fetchImpl } = fakeTwilio()
      expect((await ask(deps(db, fetchImpl), 'wrong')).status).toBe(404)
      expect(calls).toHaveLength(0)
      expect((await ask(deps(db, fetchImpl))).status).toBe(202)
      expect(sent.map((s) => [s.form.get('To'), s.form.get('Body')])).toEqual([['+15550000001', MORNING_TEXT]])
      expect(MORNING_TEXT).not.toMatch(/28|red|%/)
      // no notification asked for: their devices aren't even looked up
      expect(calls.map((c) => c.fn)).toEqual(['whoop_morning_due'])
    })

    it('sends nothing when none is due, and switches off a number that replied STOP', async () => {
      const none = fakeDb({ whoop_morning_due: [] })
      const quiet = fakeTwilio()
      await ask(deps(none.db, quiet.fetchImpl))
      expect(quiet.sent).toHaveLength(0)
      const stopped = fakeDb({ whoop_morning_due: [{ recovery: 50, notify: false, phone: '+15550000001' }] })
      await ask(deps(stopped.db, fakeTwilio(() => new Response(JSON.stringify({ code: 21610 }), { status: 400 })).fetchImpl))
      expect(stopped.calls.at(-1)).toEqual({ fn: 'ride_texts_stopped', args: { p_phone: '+15550000001' } })
    })

    it('looks up only the rider’s own devices for the notification', async () => {
      const { db, calls } = fakeDb({ whoop_morning_due: [{ recovery: 70, notify: true, phone: null }], morning_devices: [] })
      await ask(deps(db, fakeTwilio().fetchImpl, { twilio: null, apns: { keyId: 'k', teamId: 't', key: '', topic: 'x' } }))
      expect(calls.at(-1)).toEqual({ fn: 'morning_devices', args: { p_user: RIDER } })
    })

    it('says what the score means by WHOOP’s bands, and opens Home', () => {
      expect(morningNote(33)).toMatchObject({ title: 'Recovery 33 %', path: '/' })
      expect(morningNote(33).body).toMatch(/^In the red/)
      expect(morningNote(34).body).toMatch(/^In the yellow/)
      expect(morningNote(67).body).toMatch(/^In the green/)
    })
  })
})
