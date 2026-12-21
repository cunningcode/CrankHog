// Push notifications for the texts function, with nothing but WebCrypto:
// Web Push (RFC 8291's aes128gcm payload, RFC 8292's VAPID) for the web app,
// and Apple's APNs (a JWT from a .p8 key, over HTTP/2) for the iPhone app.

export interface Vapid {
  /** The application server key, base64url of the 65-byte uncompressed P-256 point (the app subscribes with it). */
  publicKey: string
  /** Its private scalar, base64url of 32 bytes. */
  privateKey: string
  /** mailto: or https: contact for the push services. */
  subject: string
}

export interface Apns {
  keyId: string
  teamId: string
  /** The .p8 key's PEM. */
  key: string
  /** The app's bundle id. */
  topic: string
}

export interface PushNote {
  title: string
  body: string
  /** Where tapping it goes, as an app route ('/community/rider/…'). */
  path: string
  /** One note per tag: a newer one replaces it. */
  tag: string
}

/** What a push service said: sent, the device is gone (delete it), or something else went wrong. */
export type PushResult = 'ok' | 'gone' | 'failed' | 'wrong-environment'

const enc = new TextEncoder()

export function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromB64url(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

async function hmac(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

/** An ES256 JWT, signed with `key` (WebCrypto's signature is already JOSE's r||s). */
async function jwt(header: Record<string, unknown>, claims: Record<string, unknown>, key: CryptoKey): Promise<string> {
  const body = `${b64url(enc.encode(JSON.stringify(header)))}.${b64url(enc.encode(JSON.stringify(claims)))}`
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(body)))
  return `${body}.${b64url(sig)}`
}

// Web Push ----------------------------------------------------------------------------------------------

/** The payload encrypted for one subscription (RFC 8291, aes128gcm), one record. */
export async function encryptPayload(
  payload: Uint8Array<ArrayBuffer>,
  p256dh: string,
  authSecret: string,
  rand: { salt?: Uint8Array<ArrayBuffer>; keys?: CryptoKeyPair } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = fromB64url(p256dh)
  const auth = fromB64url(authSecret)
  const salt = rand.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const keys = rand.keys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, keys.privateKey, 256))
  // IKM = HKDF(auth, shared, "WebPush: info" || 0 || ua_public || as_public, 32)
  const prkKey = await hmac(auth, shared)
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // the last (and only) record ends with the 0x02 delimiter
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(payload, new Uint8Array([2]))))
  const header = new Uint8Array(21)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = asPublic.length
  return concat(header, asPublic, sealed)
}

async function vapidKey(v: Vapid): Promise<CryptoKey> {
  const pub = fromB64url(v.publicKey)
  return crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), d: v.privateKey, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
}

export async function sendWebPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  note: PushNote,
  v: Vapid,
  f: typeof fetch,
  nowS = Math.floor(Date.now() / 1000),
): Promise<PushResult> {
  try {
    const aud = new URL(sub.endpoint).origin
    const token = await jwt({ typ: 'JWT', alg: 'ES256' }, { aud, exp: nowS + 12 * 3600, sub: v.subject }, await vapidKey(v))
    const body = await encryptPayload(enc.encode(JSON.stringify(note)), sub.p256dh, sub.auth)
    const res = await f(sub.endpoint, {
      method: 'POST',
      headers: {
        authorization: `vapid t=${token}, k=${v.publicKey}`,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: '1800',
        urgency: 'high',
        topic: note.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) return 'ok'
    if (res.status === 404 || res.status === 410) return 'gone'
    console.error('web push refused:', res.status)
    return 'failed'
  } catch {
    return 'failed'
  }
}

// APNs --------------------------------------------------------------------------------------------------

let apnsToken: { key: string; token: string; at: number } | null = null

async function apnsJwt(a: Apns, nowS: number): Promise<string> {
  // Apple wants a token reused for at least 20 minutes and no longer than an hour
  if (apnsToken && apnsToken.key === a.keyId && nowS - apnsToken.at < 45 * 60) return apnsToken.token
  const pem = a.key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const key = await crypto.subtle.importKey('pkcs8', fromB64url(pem.replace(/\+/g, '-').replace(/\//g, '_')), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const token = await jwt({ alg: 'ES256', kid: a.keyId }, { iss: a.teamId, iat: nowS }, key)
  apnsToken = { key: a.keyId, token, at: nowS }
  return token
}

export async function sendApns(token: string, sandbox: boolean, note: PushNote, a: Apns, f: typeof fetch, nowS = Math.floor(Date.now() / 1000)): Promise<PushResult> {
  try {
    const host = sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'
    const res = await f(`${host}/3/device/${token}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${await apnsJwt(a, nowS)}`,
        'apns-topic': a.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(nowS + 1800),
        'apns-collapse-id': note.tag.slice(0, 64),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ aps: { alert: { title: note.title, body: note.body }, sound: 'default', 'thread-id': note.tag === 'morning' ? 'morning' : 'friends-riding' }, path: note.path }),
      signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) return 'ok'
    const reason = ((await res.json().catch(() => null)) as { reason?: unknown } | null)?.reason
    if (res.status === 410 || reason === 'Unregistered') return 'gone'
    // a development build's token sent to production, or the other way round
    if (reason === 'BadDeviceToken') return 'wrong-environment'
    console.error('apns refused:', res.status, typeof reason === 'string' ? reason : '')
    return 'failed'
  } catch {
    return 'failed'
  }
}
