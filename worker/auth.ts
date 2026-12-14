import type { D1Database } from '@cloudflare/workers-types'

export type Env = {
  DB: D1Database
  LISTENING_KEY: string
  OWNER_EMAIL: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  DRIVE_FOLDER_ID: string
  DRIVE_SERVICE_ACCOUNT: string
}
export const tokenEndpoint = 'https://oauth2.googleapis.com/token'
export const encoder = new TextEncoder()
export const base64 = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
const hash = async (value: string) =>
  base64(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
export const random = () => base64(crypto.getRandomValues(new Uint8Array(32)).buffer)
export const get = (r: Request, k: string) =>
  r.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((c) => c.startsWith('__Host-' + k + '='))
    ?.split('=')[1]
export const cookie = (key: string, value: string, ttl: number) =>
  '__Host-' + key + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + ttl
const redirect = (location: string, key: string, value = '', ttl = 0) =>
  new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'Set-Cookie': cookie(key, value, ttl),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
const deny = () => redirect('/?denied', 'flow')
export async function auth(request: Request, env: Env) {
  const url = new URL(request.url)
  const redirect_uri = url.origin + '/auth/callback'
  if (url.pathname === '/auth/login') {
    const verifier = random(),
      state = random()
    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri,
      response_type: 'code',
      scope: 'openid email',
      state,
      code_challenge: await hash(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })
    return redirect(
      'https://accounts.google.com/o/oauth2/v2/auth?' + params,
      'flow',
      state + '.' + verifier,
      600,
    )
  }
  if (url.pathname !== '/auth/callback') return new Response(null, { status: 404 })
  const [state, verifier] = (get(request, 'flow') || '').split('.')
  const code = url.searchParams.get('code')
  if (!code || !state || !verifier || state !== url.searchParams.get('state')) return deny()
  const token = await fetch(tokenEndpoint, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri,
    }),
  })
  if (!token.ok) return deny()
  const { access_token } = (await token.json()) as { access_token?: string }
  if (!access_token) return deny()
  const profile = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + access_token },
  })
  if (!profile.ok) return deny()
  const user = (await profile.json()) as { email?: string; email_verified?: boolean }
  if (
    user.email_verified !== true ||
    !user.email ||
    user.email.toLowerCase() !== env.OWNER_EMAIL.trim().toLowerCase()
  )
    return deny()
  const id = random(),
    seconds = 14 * 86400
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires<=?').bind(Date.now()),
    env.DB.prepare('INSERT INTO sessions(hash,expires) VALUES(?,?)').bind(
      await hash(id),
      Date.now() + seconds * 1000,
    ),
  ])
  const res = redirect('/', 'session', id, seconds)
  res.headers.append('Set-Cookie', cookie('flow', '', 0))
  res.headers.append('Set-Cookie', cookie('guest', '', 0))
  return res
}
export async function session(request: Request, env: Env) {
  const id = get(request, 'session')
  if (!id || !/^[a-zA-Z0-9_-]{43}$/.test(id)) return null
  const key = await hash(id)
  return (await env.DB.prepare('SELECT hash FROM sessions WHERE hash=? AND expires>?')
    .bind(key, Date.now())
    .first())
    ? key
    : null
}
export async function logout(key: string | null, env: Env) {
  if (key) await env.DB.prepare('DELETE FROM sessions WHERE hash=?').bind(key).run()
  const res = Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  res.headers.append('Set-Cookie', cookie('session', '', 0))
  res.headers.append('Set-Cookie', cookie('guest', '', 0))
  return res
}
