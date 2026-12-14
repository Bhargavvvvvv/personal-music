import { base64, cookie, encoder, get, random, type Env } from './auth'

// The single random generation lives in D1. A separate Worker secret keeps
// the URL out of database dumps. A cookie never doubles as an invitation.
async function generation(env: Env) {
  return (await env.DB.prepare('SELECT nonce FROM listening WHERE slot=1').first<{ nonce: string }>())
    ?.nonce
}
async function keyFor(env: Env) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(env.LISTENING_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}
async function sign(env: Env, message: string) {
  return base64(await crypto.subtle.sign('HMAC', await keyFor(env), encoder.encode(message)))
}
async function valid(env: Env, message: string, value: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return false
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='), (c) =>
    c.charCodeAt(0),
  )
  return (
    base64(bytes.buffer) === value &&
    crypto.subtle.verify('HMAC', await keyFor(env), bytes, encoder.encode(message))
  )
}
const noStore = { 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin' }
export async function manage(env: Env, action: 'status' | 'enable' | 'revoke') {
  if (!env.LISTENING_KEY)
    return Response.json(
      { error: 'Listening links are not configured.' },
      { status: 503, headers: noStore },
    )
  if (action === 'enable')
    await env.DB.prepare('INSERT OR IGNORE INTO listening(slot,nonce) VALUES(1,?)').bind(random()).run()
  if (action === 'revoke') await env.DB.prepare('DELETE FROM listening WHERE slot=1').run()
  const nonce = await generation(env)
  return Response.json({ link: nonce ? await sign(env, 'invite:' + nonce) : null }, { headers: noStore })
}
export async function join(req: Request, env: Env) {
  const token = req.headers.get('X-Listening-Link')
  const nonce = token && env.LISTENING_KEY && (await generation(env))
  if (!nonce || !(await valid(env, 'invite:' + nonce, token!)))
    return Response.json(
      { error: 'This listening link is invalid or has been turned off.' },
      { status: 403, headers: noStore },
    )
  const ttl = 24 * 3600
  const until = Math.floor(Date.now() / 1000) + ttl
  const pass = await sign(env, 'guest:' + nonce + ':' + until)
  return new Response(null, {
    status: 204,
    headers: { ...noStore, 'Set-Cookie': cookie('guest', until + '.' + pass, ttl) },
  })
}
export async function listener(req: Request, env: Env) {
  const value = get(req, 'guest') || ''
  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(value)
  if (!match || !env.LISTENING_KEY || Number(match[1]) * 1000 <= Date.now()) return false
  const nonce = await generation(env)
  return !!nonce && valid(env, 'guest:' + nonce + ':' + match[1], match[2])
}
