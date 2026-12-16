import { describe, expect, it } from 'vitest'
import { handle, type Db } from './handler'
import { b64url, encryptPayload, fromB64url, sendApns, type Apns, type Vapid } from './push'

const enc = new TextEncoder()
const SECRET = 'a-very-long-texts-secret-0123456789'
const RIDER = '11111111-2222-4333-8444-555555555555'

async function hmac(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}
const cat = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of p) {
    out.set(x, i)
    i += x.length
  }
  return out
}

/** A browser's side of RFC 8291: its keys, and reading what was sent to it. */
async function browser() {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const read = async (body: Uint8Array) => {
    const salt = body.slice(0, 16)
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096)
    const idLen = body[20]!
    const asPublic = body.slice(21, 21 + idLen)
    const sealed = body.slice(21 + idLen)
    const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, keys.privateKey, 256))
    const ikm = await hmac(await hmac(auth, shared), cat(enc.encode('WebPush: info\0'), pub, asPublic, new Uint8Array([1])))
    const prk = await hmac(salt, ikm)
    const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
    const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
    const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, sealed))
    expect(plain[plain.length - 1]).toBe(2)
    return JSON.parse(new TextDecoder().decode(plain.slice(0, -1))) as unknown
  }
  return { p256dh: b64url(pub), auth: b64url(auth), read }
}

async function vapidKeys(): Promise<Vapid> {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', k.privateKey)
  return { publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), privateKey: jwk.d!, subject: 'mailto:test@crankhog.test' }
}

async function apnsKey(): Promise<Apns> {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey))
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`
  return { keyId: 'KEY123', teamId: 'TEAM456', key: pem, topic: 'io.github.raytfitzgerald.freegaz' }
}

function fakeDb(answers: Record<string, unknown>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const db: Db = {
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      return (answers[fn] ?? null) as T
    },
    async user() {
      return null
    },
  }
  return { db, calls }
}

describe('Web Push', () => {
  it('encrypts a payload only its browser can read', async () => {
    const b = await browser()
    const body = await encryptPayload(enc.encode(JSON.stringify({ hello: 'Jo' })), b.p256dh, b.auth)
    expect(await b.read(body)).toEqual({ hello: 'Jo' })
  })

  it('reads base64url both ways', () => {
    const bytes = new Uint8Array([0, 255, 62, 63, 1])
    expect(fromB64url(b64url(bytes))).toEqual(bytes)
  })
})

describe('notifying friends', () => {
  it('sends each device its note, signed, and forgets one that’s gone', async () => {
    const vapid = await vapidKeys()
    const b = await browser()
    const due = [
      { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', kind: 'web', p256dh: b.p256dh, auth: b.auth, sandbox: false, rider_name: 'Jo Bloggs' },
      { endpoint: 'https://web.push.apple.com/gone', kind: 'web', p256dh: b.p256dh, auth: b.auth, sandbox: false, rider_name: 'Jo Bloggs' },
    ]
    const { db, calls } = fakeDb({ ride_push_due: due })
    const seen: { url: string; init: RequestInit }[] = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, init })
      return new Response(null, { status: url.endsWith('/gone') ? 410 : 201 })
    }) as unknown as typeof fetch
    const res = await handle(new Request(`https://fn.test/texts/ride/${SECRET}`, { method: 'POST', body: JSON.stringify({ rider: RIDER }) }), { db, twilio: null, vapid, secret: SECRET, fetch: fetchImpl })
    expect(res.status).toBe(202)
    expect(calls.map((c) => c.fn)).toEqual(['ride_push_due', 'push_gone'])
    expect(calls[1]!.args).toEqual({ p_endpoint: 'https://web.push.apple.com/gone' })
    const first = seen.find((s) => s.url.includes('fcm'))!
    const h = first.init.headers as Record<string, string>
    expect(h['content-encoding']).toBe('aes128gcm')
    expect(h.authorization).toMatch(new RegExp(`^vapid t=[^.]+\\.[^.]+\\.[^.]+, k=${vapid.publicKey}$`))
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(h.authorization!.split(' ')[1]!.slice(2).split('.')[1]!.replace(/,$/, ''))))
    expect(claims.aud).toBe('https://fcm.googleapis.com')
    expect(await b.read(first.init.body as Uint8Array)).toEqual({
      title: 'Jo just started riding',
      body: 'Open CrankHog to ride along or watch.',
      path: `/community/rider/${RIDER}`,
      tag: `riding-${RIDER}`,
    })
  })

  it('tries a development build’s APNs token in the sandbox once, and remembers it', async () => {
    const apns = await apnsKey()
    const token = 'ab'.repeat(32)
    const { db, calls } = fakeDb({ ride_push_due: [{ endpoint: token, kind: 'apns', p256dh: null, auth: null, sandbox: false, rider_name: 'Sam' }] })
    const hosts: string[] = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      hosts.push(new URL(url).host)
      const h = init.headers as Record<string, string>
      expect(h['apns-topic']).toBe('io.github.raytfitzgerald.freegaz')
      expect(h.authorization).toMatch(/^bearer [^.]+\.[^.]+\.[^.]+$/)
      expect(JSON.parse(String(init.body)).aps.alert.title).toBe('Sam just started riding')
      return url.includes('sandbox') ? new Response(null, { status: 200 }) : new Response(JSON.stringify({ reason: 'BadDeviceToken' }), { status: 400 })
    }) as unknown as typeof fetch
    await handle(new Request(`https://fn.test/texts/ride/${SECRET}`, { method: 'POST', body: JSON.stringify({ rider: RIDER }) }), { db, twilio: null, apns, secret: SECRET, fetch: fetchImpl })
    expect(hosts).toEqual(['api.push.apple.com', 'api.sandbox.push.apple.com'])
    expect(calls.map((c) => c.fn)).toEqual(['ride_push_due', 'push_sandbox'])
  })

  it('reads Apple’s word for a token that’s gone', async () => {
    const apns = await apnsKey()
    const f = (async () => new Response(JSON.stringify({ reason: 'Unregistered' }), { status: 410 })) as unknown as typeof fetch
    expect(await sendApns('cd'.repeat(32), false, { title: 't', body: 'b', path: '/', tag: 'x' }, apns, f)).toBe('gone')
  })

  it('says which kinds of push are set up', async () => {
    const vapid = await vapidKeys()
    const { db } = fakeDb({})
    const res = await handle(new Request('https://fn.test/texts', { method: 'POST', body: JSON.stringify({ op: 'status' }) }), { db, twilio: null, vapid, apns: await apnsKey(), secret: SECRET })
    expect(await res.json()).toEqual({ available: false, push: { web: vapid.publicKey, apns: true } })
  })
})
