import { base64, encoder, get, random, type Env } from './auth'
import { media, publicLibrary, publishedFile } from './drive'

const ttl = 15 * 60
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
}
function deny(status = 403) {
  const headers = new Headers(privateHeaders)
  if (status === 429) headers.set('Retry-After', '60')
  return new Response(null, { status, headers })
}

function sameSite(req: Request, url: URL) {
  const origin = req.headers.get('Origin')
  return (!origin || origin === url.origin) && req.headers.get('Sec-Fetch-Site') === 'same-origin'
}

async function sign(key: CryptoKey, message: string) {
  return base64(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}
async function valid(key: CryptoKey, message: string, signature: string) {
  if (!/^[\w-]{43}$/.test(signature)) return false
  const bytes = Uint8Array.from(atob(signature.replaceAll('-', '+').replaceAll('_', '/') + '='), (c) =>
    c.charCodeAt(0),
  )
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(message))
}

export async function stream(req: Request, env: Env) {
  const url = new URL(req.url)
  const catalog = url.pathname === '/api/public/library' || url.pathname === '/api/player'
  const match = /^\/api\/public\/(art|start|audio)\/([a-f0-9]{32})$/.exec(url.pathname)
  if (req.method !== 'GET' || (!catalog && !match)) return deny(404)
  if (!sameSite(req, url)) return deny()
  const [, op, id] = match ?? []
  if (catalog) {
    if (req.headers.get('X-TTPD') !== '1') return deny()
  } else if (req.headers.get('Sec-Fetch-Dest') !== (op === 'art' ? 'image' : 'audio')) return deny()
  if (!env.STREAM_KEY || !env.VISITOR_LIMIT || !env.NETWORK_LIMIT) return deny(503)
  const network = req.headers.get('CF-Connecting-IP') || 'unknown'
  if (!(await env.NETWORK_LIMIT.limit({ key: network })).success) return deny(429)

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.STREAM_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const cookie = get(req, 'listener') || ''
  const [sid, mac = ''] = cookie.split('.')
  const session = /^[\w-]{43}$/.test(sid) && (await valid(key, 'session:' + url.origin + ':' + sid, mac))
  if (catalog) {
    if (!(await env.VISITOR_LIMIT.limit({ key: 'catalog:' + network })).success) return deny(429)
    const headers = new Headers(privateHeaders)
    if (!session) {
      const fresh = random()
      const proof = await sign(key, 'session:' + url.origin + ':' + fresh)
      headers.set(
        'Set-Cookie',
        '__Host-listener=' + fresh + '.' + proof + '; Path=/; Secure; HttpOnly; SameSite=Strict',
      )
    }
    return Response.json(await publicLibrary(env), { headers })
  }
  if (!session) return deny()
  if (!(await env.VISITOR_LIMIT.limit({ key: op + ':' + sid })).success) return deny(429)
  if (op === 'art') {
    const file = await publishedFile(env, id)
    return file ? media(env, file, req, true) : deny(404)
  }

  // Only an audio subrequest in the player can start a new signed stream.
  const now = Math.floor(Date.now() / 1000)
  const grant = (expires: number) => JSON.stringify(['audio', url.origin, sid, id, expires])
  if (op === 'start') {
    const expires = now + ttl
    const signature = await sign(key, grant(expires))
    const location = '/api/public/audio/' + id + '?expires=' + expires + '&sig=' + signature
    return new Response(null, { status: 302, headers: { ...privateHeaders, Location: location } })
  }
  const expires = Number(url.searchParams.get('expires'))
  if (
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > now + ttl ||
    !(await valid(key, grant(expires), url.searchParams.get('sig') || ''))
  )
    return deny()
  if (!req.headers.has('Range')) return deny(416)
  const file = await publishedFile(env, id)
  return file ? media(env, file, req, false, true) : deny(404)
}
